/**
 * Cross-Source Event Correlation Engine
 *
 * Detects when multiple OSINT feeds report on the same underlying real-world
 * event and links them into an "event cluster". For example:
 *   - USGS earthquake → NOAA tsunami warning → UNHCR displacement
 *   - ACLED conflict → ReliefWeb humanitarian crisis → UNHCR refugees
 *   - CISA KEV vulnerability → OTX threat pulse → power grid outage
 *
 * Correlation factors:
 *   1. Temporal proximity (signals within configurable time window)
 *   2. Geographic proximity (signals near same location)
 *   3. Category chain rules (known causal relationships)
 *   4. Keyword overlap (shared entity/topic references)
 *
 * When signals are correlated:
 *   - They are grouped into an event_cluster with a shared cluster_id
 *   - The highest-severity signal becomes the "primary" signal
 *   - Reports of the same story from independent outlets gain reliability
 *     (each new outlet closes part of the gap to 0.98, see RELIABILITY_CEILING)
 *   - A correlated_signals array is stored in Redis for fast retrieval
 *
 * @module pipeline/correlate
 */

import { db, pgPool } from '../lib/postgres'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'
import { sourceKey, hostOf } from './signal-columns'
import { findGazetteerPlace, oneArea, splitPlaces } from './geo'
import { cjkPlaces } from './cjk-places'
import { isEventTemplateTitle } from './event-titles'
import { countIndependentOutlets, isCopyOf } from './independence'
import { joinStory, ensureStoryIdColumn } from './stories'
import { liftedSeverity, readLoweredSql, type SeverityRow } from './severity-lift'
import { crossCheckLater } from './crosscheck'
import { reindexLater } from './reindex'
import { crossLanguage, inEnglishWords } from './cross-language'
import { createHash } from 'crypto'

// ─── TYPES ────────────────────────────────────────────────────────────────────

export interface CorrelationCandidate {
  id: string
  title: string
  category: string
  severity: string
  source_id: string
  location_name: string | null
  lat: number | null
  lng: number | null
  published_at: string | Date
  reliability_score: number
  tags: string[]
  /** The signal's first article URL, when known (shared with same-story matches) */
  url?: string | null
  /** The report's language, a two-letter code (Dec 5, 2026: the translated look, cross-language.ts) */
  language?: string | null
}

export interface EventCluster {
  cluster_id: string
  primary_signal_id: string
  signal_ids: string[]
  categories: string[]
  sources: string[]
  severity: string
  correlation_type: CorrelationType
  correlation_score: number
  created_at: string
}

export type CorrelationType =
  | 'geo_temporal'       // Same place + same time
  | 'causal_chain'       // Known cause-effect relationship
  | 'keyword_overlap'    // Shared entities or topics
  | 'multi_factor'       // Multiple correlation factors

// ─── CONFIGURATION ────────────────────────────────────────────────────────────

/** Maximum time window (hours) for temporal correlation */
const TEMPORAL_WINDOW_HOURS = Number(process.env.CORRELATION_WINDOW_HOURS ?? 24)

/** Maximum distance (km) for geographic correlation */
const GEO_RADIUS_KM = Number(process.env.CORRELATION_GEO_RADIUS_KM ?? 200)

/** Minimum correlation score to form a cluster (0-1) */
const MIN_CORRELATION_SCORE = 0.45

/**
 * Reliability as independent outlets confirm a story (Oct 11, 2026). Each new
 * outlet closes part of the gap to a ceiling below certainty: from n to m
 * outlets, r' = C − (C − r) × K^(m − n), so the score is the same whatever
 * order the outlets come in, each outlet adds less than the one before, and
 * no story shows 100%. It used to add 0.07 per outlet (more for high and
 * critical stories) up to 1.0: 252 of 574 verified stories showed a flat 100%.
 */
export const RELIABILITY_CEILING = 0.98
const OUTLET_GAP_KEPT = 0.6

/** A score after `added` more independent outlets (never lowered: one already at the ceiling stays) */
export function corroboratedReliability(score: number, added: number): number {
  if (added <= 0 || score >= RELIABILITY_CEILING) return score
  return RELIABILITY_CEILING - (RELIABILITY_CEILING - score) * OUTLET_GAP_KEPT ** added
}

/** corroboratedReliability as an update of reliability_score; `added` is SQL for the outlets added */
export function corroboratedReliabilitySql(added: string, bindings: unknown[] = []) {
  return db.raw(
    `CASE WHEN reliability_score >= ? THEN reliability_score
          ELSE ? - (? - reliability_score) * POWER(?, GREATEST(${added}, 0)) END`,
    [RELIABILITY_CEILING, RELIABILITY_CEILING, RELIABILITY_CEILING, OUTLET_GAP_KEPT, ...bindings],
  )
}

/** Redis TTL for correlation data */
const CORRELATION_TTL = 7 * 24 * 60 * 60 // 7 days

/** Maximum cluster size to prevent runaway merges */
const MAX_CLUSTER_SIZE = 12

/**
 * "Same story" test used for corroboration (the only thing that verifies a
 * signal). Clusters above group *related* signals (same place, same hour,
 * linked categories); that is fine for "related signals" but it is not
 * evidence. On Oct 10, 2026 the loose cluster rule verified unrelated
 * single-source stories within minutes of going live, so verification now
 * needs two different outlets whose headlines describe the same thing.
 */
const SAME_STORY_MIN_WORDS = 4      // headlines need enough content words to compare (a place counts once, as its country)
const SAME_STORY_MIN_SHARED = 3     // content words both headlines use
const SAME_STORY_MIN_JACCARD = 0.4  // shared words / all words of both headlines
export const SAME_STORY_RADIUS_KM = 300    // reports of an event tied to a spot must be near each other (see farApartEvents)

/** The mark of a figure's whole part in the unit of the word that multiplies it (figureWords): "#100000*" for "1.84 lakh" */
const FIGURE_TWIN = '*'

/**
 * A second look for a report that matched nothing the usual way (Nov 5, 2026, plan Q10: 24 places had
 * no verified story in the week to Oct 31). In small places one outlet's story is rarely told again
 * within the day in most of the same words: "Dubrovnik Airport faces €22 million EU repayment over
 * procurement irregularities" and "Dubrovnik Airport Scandal – Wrong Pipes Used, €22 Million Must be
 * Returned" (Croatia Week and Total Croatia News, 9 hours apart) share 31% of their words; Dominica's two
 * outlets carried the prime minister's Independence Day address 37 hours apart; weeklies print days
 * apart. The second look (secondLook) takes fewer words in common, but at least two that single the story
 * out and are not the day's busy words (BUSY_WORD_OUTLETS: on Nov 5, 2026 "Trump", "midterm", "Peña" and
 * "juicio político" were in hundreds of headlines about other angles of one big story); and up to
 * SLOW_WINDOW_HOURS apart only for two reports from the outlets of one thinly covered place (setThinPlaces).
 * Tried on a day of reports (17,525, Nov 5) and the 24 places' week before it is turned on: see
 * departments/data/q10-no-verified-story-2026-11-05.md.
 */
const SLOW_WINDOW_HOURS = Math.max(TEMPORAL_WINDOW_HOURS, Number(process.env.CORRELATION_SLOW_WINDOW_HOURS || 48))
const SECOND_LOOK_MIN_SHARED = 4
const SECOND_LOOK_MIN_JACCARD = 0.3
const SECOND_LOOK_MIN_STRONG = 2
/** A word this many outlets among a report's candidates use is the day's topic, not what singles a story out */
const BUSY_WORD_OUTLETS = 5

/** Places whose own feeds are few (set when the news reader starts: news-rss.ts thinPlaces), upper-case codes */
let thinPlaces: ReadonlySet<string> = new Set()
export function setThinPlaces(codes: Iterable<string>): void {
  thinPlaces = new Set([...codes].map(c => c.toUpperCase()))
}

/** The thinly covered places, upper-case codes (second-outlet.ts: the quiet places' everyday stories, Nov 10, 2026) */
export function thinPlaceCodes(): string[] {
  return [...thinPlaces].sort()
}

/** The thinly covered place whose outlet filed a report (its feed's country tag), or null */
export function thinHome(c: Pick<CorrelationCandidate, 'tags'>): string | null {
  const home = outletHome(c)
  return home && thinPlaces.has(home) ? home : null
}

/** The country of the outlet that filed a report: its feed's country tag (news feeds tag each item with it), or null */
export function outletHome(c: Pick<CorrelationCandidate, 'tags'>): string | null {
  const tag = (c.tags ?? []).find(t => /^[a-z]{2}$/.test(t))
  return tag ? tag.toUpperCase() : null
}

/**
 * Routine price posts (Dec 24, 2026; from Dot's AI-answer checks, Devon, 12:31 PM ET: "Yes"): a market's gold, currency
 * or fuel prices, posted every day in the same words ("سعر الدولار مقابل الجنيه اليوم الخميس 24 ديسمبر 2026", "Gold
 * prices rise by Rs900 per tola in Pakistan", "सुनको भाउ घट्यो"). Each day's post read like the day before's within the
 * day, so the posts chained into stories that ran for weeks across markets and goods: f700f1d2, 282 reports from Dec 9 to
 * Dec 24 (Egypt's gold, then its dollar and silver, a Sudanese pound post, Kuwait's gold), 3f9939c8, 134 from Dec 18
 * (Egypt's and Yemen's gold), and e8b8470c, 115 from Dec 19 (Pakistan's, Nepal's and Egypt's gold), among the world's top
 * 20 stories with 42 outlets in 6 countries. Two such posts are one story only for one good in one market on one price
 * day (isSameStory), and a story of such posts keeps only those of its first report's (story-split.ts).
 *
 * A routine price post names the price of a good or a currency (PRICE_OF_GOOD), on a day or with its figure (PRICE_ON_DAY:
 * "today", a date or a weekday, a price with its unit, a move up or down), and isn't news about prices (PRICE_NEWS: a
 * protest, a strike, a government's decision: "مدبولي ينفي زيادة أسعار الوقود في يناير" stays a story like any other).
 */
const PRICE_OF_GOOD = new RegExp([
  // Arabic: "سعر الذهب", "أسعار الدولار", "سعر جرام الذهب", "سعر صرف الدولار", "الدولار أمام الجنيه", "عيار 21"
  '(?:سعر|أسعار|اسعار|متوسط\\s+أسعار)\\s+(?:صرف\\s+)?(?:جرام\\s+|الجرام\\s+|غرام\\s+|الغرام\\s+|أوقية\\s+|اوقية\\s+)?(?:ال)?(?:ذهب|فضة|دولار|جنيه|ريال|درهم|دينار|يورو|إسترليني|استرليني|عملات|بنزين|سولار|وقود|بيض|دواجن|فراخ|لحوم|خضروات|خضراوات|خضار|فاكهة|طماطم|بيتكوين|سبائك|يوان|روبل|ليرة|زيت|سكر|أرز|ارز|سلع|حديد|أسمنت|اسمنت)',
  '(?:سعر|أسعار)\\s+(?:\\S+\\s+){0,2}?(?:عيار\\s+)?(?:ال)?ذهب', 'عيار\\s+ذهب',
  // Dec 25, 2026 (Dot's check of the split chains): "أقل سعر للدولار", "سعر الـ100 ين ياباني", "سعر الين الياباني"
  '(?:سعر|أسعار)\\s+لل?(?:دولار|يورو|ذهب|جنيه|ريال|درهم|دينار)', '(?:سعر|أسعار)\\s+(?:الـ?\\s*\\d+\\s+)?(?:ال)?ين(?!\\p{L})',
  // "الذهب في مصر يفقد 55 جنيهًا", "الدولار يتراجع أمام الجنيه"
  '(?:الذهب|الفضة|الدولار)\\s+(?:في\\s+\\S+\\s+)?(?:يرتفع|يتراجع|ينخفض|يستقر|يفقد|يربح|يقفز|يواصل|يسجل|يحافظ)',
  '(?:الذهب|الفضة|الدولار|الجنيه|الريال|الدرهم|الدينار|اليورو)\\s+(?:اليوم|مقابل|أمام|امام)',
  'عيار\\s*(?:18|21|22|24)',
  // English
  '\\b(?:gold|silver|platinum|petrol|diesel|fuel|bitcoin)\\s+(?:prices?|rates?)\\b',
  '\\bprices?\\s+of\\s+(?:gold|silver|petrol|diesel|fuel)\\b',
  '\\bgold\\s+(?:rises?|falls?|drops?|stable|steady|surges?|jumps?|slips?|dips?|futures)\\b',
  '\\bper\\s+tola\\b',
  '\\b(?:dollar|euro|pound|rupee|taka|naira|cedi|shilling|riyal|dirham|yuan|lira|rand|kwacha)\\s+(?:exchange\\s+)?rates?\\b',
  '\\b(?:open|interbank|black|parallel)[- ]market\\s+rates?\\b',
  '\\b(?:exchange|forex|currency)\\s+rates?\\b',
  // Urdu, Hindi, Nepali, Marathi, Bengali, Persian
  '(?:سونا|سونے|سو\\s?نے|چاندی|ڈالر|پٹرول|پیٹرول)[^.؟?!،]{0,40}?(?:قیمت|قیمتوں|ریٹ|نرخ|مہنگا|سستا)',
  'فی\\s+تولہ',
  '(?:सोने|सोना|चांदी|चाँदी|सुन|सुनको|पेट्रोल|डीजल)\\s*(?:का|की|के|को)?\\s*(?:भाव|भाउ|कीमत|दाम|मूल्य|दर)',
  // Nepali gold by the tola, or with its move: "सुन तोलामा ३ हजार रुपैयाँ घट्यो", "एकैदिन तीन हजारले घट्यो सुन"
  '(?:सुन|सुनको|चाँदी|चाँदीको)\\s[^।?!]{0,40}?(?:तोला|रुपैयाँ|घट्यो|बढ्यो|घट्दा|बढ्दा|सस्तियो|महँगियो)', '(?:घट्यो|बढ्यो)\\s+(?:सुन|चाँदी)',
  '(?:সোনা|সোনার|রুপা|রুপার|ডলার|ডলারের|জ্বালানি|জ্বালানির)\\s*(?:দাম|দর|মূল্য)',
  'قیمت\\s+(?:طلا|دلار|سکه|یورو)',
  // Turkish, Indonesian and Malay, Vietnamese
  '\\b(?:altın|gram altın|çeyrek altın|gümüş|dolar|euro|sterlin|benzin|motorin|akaryakıt)\\s+(?:fiyatları|fiyatı|kuru|kaç tl|ne kadar)',
  '\\bharga\\s+(?:emas|perak|bbm|pertalite|minyak)\\b',
  '\\bkurs\\s+(?:rupiah|dolar|dollar|ringgit)\\b',
  '(?:^|\\s)giá\\s+(?:vàng|bạc|xăng|usd|đô)',
  '(?:^|\\s)tỷ\\s+giá',
  // Spanish, Portuguese, French, Italian, German
  '\\b(?:precio|cotización|cotizacion)\\s+del\\s+(?:dólar|dolar|oro|euro)',
  '\\bdólar\\s+(?:hoy|blue|oficial)',
  '\\b(?:preço|preco|cotação|cotacao)\\s+do\\s+(?:dólar|dolar|ouro|euro)',
  "\\b(?:prix|cours)\\s+de\\s+l['’]or\\b",
  '\\btaux\\s+de\\s+change\\b',
  "\\bprezzo\\s+dell['’]oro\\b",
  '\\b(?:Goldpreis|Silberpreis|Dollarkurs|Wechselkurs|Benzinpreis|Spritpreis|Dieselpreis)',
].join('|'), 'iu')
const PRICE_ON_DAY = new RegExp([
  // the day's words
  'اليوم', 'الآن', 'مساء', 'صباح', 'بمستهل', 'التعاملات', 'تعاملات', '\\btoday\\b', '\\btonight\\b',
  'آج', 'आज', 'আজ', 'امروز', '\\bbugün', '\\bhari\\s+ini\\b', 'hôm\\s+nay', '\\bhoy\\b', '\\bhoje\\b', "aujourd['’]hui", '\\boggi\\b',
  '\\bheute\\b', 'сегодня',
  // a date or a weekday
  '\\d{1,2}\\s*(?:يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر)',
  '\\b\\d{1,2}\\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\b', '\\b(?:jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s+\\d{1,2}\\b',
  '\\b\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b',
  'السبت|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة', '\\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b',
  // a price with its unit, or its move
  '\\bper\\s+(?:tola|gram|ounce|litre|liter|kg)\\b', '\\btola\\b', '\\brs\\.?\\s?\\d', '₹\\s?\\d', '\\$\\s?\\d', 'عيار', 'جنيه', 'قروش', 'دينار', 'ريال', 'درهم',
  'तोला', 'তোলা', 'ভরি', '\\bgram\\b', 'جرام', 'غرام',
  'تولہ', 'روپے', 'مہنگا', 'سستا', 'اضافہ', 'کمی', 'بڑھ',
  'قفزة', 'زيادة', 'هبوط', 'صعود', 'تحديث', '\\b(?:increase[ds]?|decrease[ds]?|higher|lower)\\b',
  'ارتفاع', 'تراجع', 'انخفاض', 'استقرار', 'يرتفع', 'يتراجع', 'ينخفض', 'يستقر', 'يسجل', 'يحقق',
  // Dec 25, 2026: "انتعاش أسعار الذهب في الإمارات", "Gold, silver prices decline", "सुनको मूल्य घट्दा चाँदी महँगियो"
  'انتعاش', 'ينتعش', 'يقفز', 'قفز', 'صعد', 'يصعد', 'هبط', 'يهبط', 'يخسر', 'خسر', 'يفقد', 'يربح', 'بكام', 'كم سجل', 'المستوى',
  '\\b(?:declin(?:e|es|ed|ing)|tumbl(?:e|es|ed|ing)|plung(?:e|es|ed|ing)|plummet\\w*|soar\\w*|climb\\w*|slump\\w*|gains?|gained|eas(?:e|es|ed)|rebound\\w*)\\b',
  'घट्दा|बढ्दा|सस्तियो|महँगियो|गिरावट|घटेको|बढेको',
  '\\b(?:rises?|rose|falls?|fell|drops?|dropped|surges?|surged|jumps?|jumped|dips?|slips?|steady|stable|unchanged|up\\s+by|down\\s+by)\\b',
  'घट्यो|बढ्यो|घटा|बढ़ा|বেড়েছে|কমেছে|düştü|yükseldi|\\bnaik\\b|\\bturun\\b|tăng|giảm',
].join('|'), 'iu')
const PRICE_NEWS = new RegExp([
  '\\b(?:protests?|strikes?|riots?|demonstrat\\w*|subsid\\w*|taxe?s?|budget|bans?|court|minister|ministry|president|parliament|government|union|boycott|smuggl\\w*|arrest\\w*|police|IMF|denies|deny|plans?|announce\\w*)\\b',
  '\\brules?\\s+out\\b',
  // in Arabic as whole words, with "ال" ("استقرار", stability, holds "قرار", a decision)
  '(?<!\\p{L})(?:ال)?(?:احتجاج|احتجاجات|إضراب|اضراب|حكومة|وزير|وزارة|برلمان|قرار|دعم)(?!\\p{L})', 'رئيس الوزراء', 'مدبولي', 'ينفي', 'تنفي',
].join('|'), 'iu')

/** Whether a headline is a routine price post (see PRICE_OF_GOOD) */
export function isRoutinePrice(title: string | null | undefined): boolean {
  const t = title ?? ''
  return PRICE_OF_GOOD.test(t) && PRICE_ON_DAY.test(t) && !PRICE_NEWS.test(t)
}

/**
 * The good a price post prices: gold, silver, fuel, food, building materials, else a currency, by the currency it names
 * (Dec 25, 2026, from Dot's check of the split chains: Egypt's euro, sterling and dollar posts of one day were one
 * story, 178714ec; now "currency:usd", "currency:eur"..., "currency:basket" for a post naming two or more, "currency"
 * for one naming none but the market's own). A gold price given in pounds is gold's.
 */
const PRICE_GOODS: ReadonlyArray<readonly [string, RegExp]> = [
  ['gold', /ذهب|عيار|\bgold\b|tola|altın|\bemas\b|vàng|सुन|सोन|সোনা|طلا|\bouro\b|\boro\b|\bl['’]or\b|goldpreis|تولہ|سونے/iu],
  ['silver', /فضة|\bsilver\b|चांदी|चाँदी|রুপা|gümüş|perak|bạc|\bprata\b|\bplata\b|silberpreis|چاندی/iu],
  ['fuel', /بنزين|سولار|وقود|\bpetrol\b|\bdiesel\b|\bfuel\b|benzin|motorin|akaryakıt|\bbbm\b|pertalite|xăng|पेट्रोल|डीजल|জ্বালানি|spritpreis|dieselpreis|پٹرول|پیٹرول/iu],
  ['food', /بيض|دواجن|فراخ|لحوم|خضروات|خضار|فاكهة|طماطم|(?<!\p{L})(?:ال)?(?:زيت|سكر|أرز|ارز|سلع|سلعة|ذرة|دقيق)(?!\p{L})/iu],
  ['building', /(?<!\p{L})(?:ال)?(?:حديد|أسمنت|اسمنت)(?!\p{L})|\bsteel\b|\bcement\b|सरिया|सीमेंट/iu],
]
const PRICE_CURRENCIES: ReadonlyArray<readonly [string, RegExp]> = [
  ['usd', /دولار|\bdollars?\b|\busd\b|डलर|डॉलर|ডলার|ڈالر|dólar|\bdolar\b/iu],
  ['eur', /يورو|\beuros?\b|यूरो/iu],
  ['gbp', /إسترليني|استرليني|\bsterling\b|\bgbp\b/iu],
  ['jpy', /(?<!\p{L})(?:ال)?ين(?!\p{L})|\byen\b/iu],
  ['cny', /يوان|\byuan\b|\brenminbi\b/iu],
  ['sar', /(?:ال)?ريال\s+(?:ال)?سعودي|\bsaudi\s+riyals?\b/iu],
  ['aed', /(?:ال)?درهم\s+(?:ال)?إماراتي|(?:ال)?درهم\s+(?:ال)?اماراتي|\b(?:uae|emirati)\s+dirhams?\b/iu],
  ['kwd', /(?:ال)?دينار\s+(?:ال)?كويتي|\bkuwaiti\s+dinars?\b/iu],
  ['jod', /(?:ال)?دينار\s+(?:ال)?أردني|(?:ال)?دينار\s+(?:ال)?اردني|\bjordanian\s+dinars?\b/iu],
  ['rub', /روبل|\brubles?\b|\broubles?\b/iu],
  ['try', /(?:ال)?ليرة\s+(?:ال)?تركية|\bturkish\s+lira\b/iu],
  ['btc', /بيتكوين|\bbitcoin\b/iu],
]
export function priceGood(title: string | null | undefined): string {
  const t = title ?? ''
  for (const [good, re] of PRICE_GOODS) if (re.test(t)) return good
  const named = PRICE_CURRENCIES.filter(([, re]) => re.test(t)).map(([code]) => code)
  return named.length === 1 ? `currency:${named[0]}` : named.length > 1 ? 'currency:basket' : 'currency'
}

/** A headline about a price, routine or not: a routine price post, or one that prices a good or names a price (PRICE_WORD) */
const PRICE_WORD = /سعر|أسعار|اسعار|\bprices?\b|\brates?\b|भाउ|मूल्य|दाम|कीमत|भाव|দাম|দর|قیمت|قیمتوں|ریٹ|نرخ|\bfiyat\w*|\bharga\b|\bgiá\b|\bprecios?\b|\bpreços?\b|\bprix\b|\bprezz[oi]\b/iu
export function isPriceHeadline(title: string | null | undefined): boolean {
  const t = title ?? ''
  return PRICE_OF_GOOD.test(t) || PRICE_WORD.test(t)
}

/**
 * The market a price post is about: the one country its headline names ("الجنيه السوداني", "in Pakistan"), the United
 * States left out when a dollar is the unit, else its outlet's country; null when neither is known
 */
export function priceMarket(c: Pick<CorrelationCandidate, 'title' | 'tags'>): string | null {
  const title = c.title ?? ''
  let named = [...storyWords(title)].filter(w => w.startsWith('@')).map(w => w.slice(1))
  if (named.length > 1 && /dollar|dólar|dolar|دولار|ڈالر|ডলার|डॉलर/iu.test(title)) named = named.filter(cc => cc !== 'US')
  return named.length === 1 ? named[0]! : outletHome(c)
}

/**
 * The market's own time zone, for its price day (Dec 25, 2026: a Cairo post at 23:32 on Dec 23, "the end of today's
 * trading", is Dec 23's, which the old day of UTC+4 made Dec 24's)
 */
const PRICE_ZONES: Readonly<Record<string, string>> = {
  EG: 'Africa/Cairo', SD: 'Africa/Khartoum', LY: 'Africa/Tripoli', TN: 'Africa/Tunis', DZ: 'Africa/Algiers', MA: 'Africa/Casablanca',
  JO: 'Asia/Amman', PS: 'Asia/Gaza', LB: 'Asia/Beirut', SY: 'Asia/Damascus', IQ: 'Asia/Baghdad', SA: 'Asia/Riyadh', KW: 'Asia/Kuwait',
  QA: 'Asia/Qatar', BH: 'Asia/Bahrain', AE: 'Asia/Dubai', OM: 'Asia/Muscat', YE: 'Asia/Aden', IR: 'Asia/Tehran', TR: 'Europe/Istanbul',
  PK: 'Asia/Karachi', AF: 'Asia/Kabul', IN: 'Asia/Kolkata', NP: 'Asia/Kathmandu', BD: 'Asia/Dhaka', LK: 'Asia/Colombo',
  MM: 'Asia/Yangon', TH: 'Asia/Bangkok', VN: 'Asia/Ho_Chi_Minh', KH: 'Asia/Phnom_Penh', MY: 'Asia/Kuala_Lumpur', SG: 'Asia/Singapore',
  ID: 'Asia/Jakarta', PH: 'Asia/Manila', CN: 'Asia/Shanghai', NG: 'Africa/Lagos', GH: 'Africa/Accra', KE: 'Africa/Nairobi',
  ET: 'Africa/Addis_Ababa', ZA: 'Africa/Johannesburg',
}
const zoneDays = new Map<string, Intl.DateTimeFormat>()

/**
 * The price day: the date in the market's own time zone (PRICE_ZONES), else the UTC date four hours on (a day ends at
 * 20:00 UTC, night where most such posts are written)
 */
export function priceDay(at: string | Date, market?: string | null): string {
  const ms = new Date(at).getTime()
  if (!Number.isFinite(ms)) return ''
  const zone = market ? PRICE_ZONES[market] : undefined
  if (zone) {
    let f = zoneDays.get(zone)
    if (!f) {
      try { f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }) } catch { f = undefined }
      if (f) zoneDays.set(zone, f)
    }
    if (f) return f.format(new Date(ms))
  }
  return new Date(ms + 4 * 3_600_000).toISOString().slice(0, 10)
}

/** Whether two price posts are of one good, one market (when both are known) and one price day (in that market's zone) */
export function samePricePost(
  a: Pick<CorrelationCandidate, 'title' | 'tags' | 'published_at'>,
  b: Pick<CorrelationCandidate, 'title' | 'tags' | 'published_at'>,
): boolean {
  if (priceGood(a.title) !== priceGood(b.title)) return false
  const ma = priceMarket(a)
  const mb = priceMarket(b)
  if (ma && mb && ma !== mb) return false
  const market = ma ?? mb
  return priceDay(a.published_at, market) === priceDay(b.published_at, market)
}

/** The words that BUSY_WORD_OUTLETS or more different outlets among these candidates use (not countries, counts or dates) */
export function busyWords(candidates: Iterable<CorrelationCandidate>): Set<string> {
  const outlets = new Map<string, Set<string>>()
  for (const c of candidates) {
    if (!c.source_id) continue
    for (const w of storyWords(c.title ?? '')) {
      if (/^[@#~%]/.test(w)) continue
      let set = outlets.get(w)
      if (!set) outlets.set(w, set = new Set())
      set.add(c.source_id)
    }
  }
  return new Set([...outlets].filter(([, set]) => set.size >= BUSY_WORD_OUTLETS).map(([w]) => w))
}

/**
 * isSameStory's options: the second look, with the words busy among the report's candidates, and the rare-words look,
 * with the outlets that used each word in the last 12 hours (correlateSignal only)
 */
export interface SameStoryOptions {
  secondLook?: { busy: ReadonlySet<string> }
  rareWords?: RecentWordOutlets
  /** set to the look that found a match (matchLooks) */
  look?: { name?: keyof typeof matchLooks }
}

/**
 * Chinese, Japanese and Thai headlines are read in overlapping pieces (cjkWords), about one a character, so a
 * 25-character headline is some 24 words and two outlets' wordings of one story share 6 to 12 of 40: a fifth, not the
 * first look's 40% (Nov 20, 2026; Devon, 10:18 AM: "still needs help on matching multiple sources in a
 * verification"). That morning 5% of Chinese, 3% of Japanese and 5% of Thai reports were confirmed by a second outlet,
 * against 17% of all; of 40 such pairs the first look turned down, read by hand, 35 were one story ("追加預算三讀　
 * 卓榮泰：感謝兩院良性互動回應民意" and "追加預算6076億全數通過 卓榮泰：感謝立院朝野"), and of those sharing 6 pieces or
 * more, 33 of 34. Headlines mostly in pieces (half their words or more) are one story from 6 words in common and a
 * fifth of all, within the day. (A place named only in Chinese characters isn't read as a place yet: two vote-buying
 * cases, in Hualien and in Taitung, shared 6 pieces and passed.)
 */
const PIECE_WORD = /^[\p{sc=Han}\p{sc=Katakana}ー\p{sc=Thai}]+$/u
const SAME_STORY_MIN_PIECES = 6
const SAME_STORY_MIN_PIECE_JACCARD = 0.2
function mostlyPieces(words: ReadonlySet<string>): boolean {
  let n = 0
  let pieces = 0
  for (const w of words) {
    if (/^[@#~%]/.test(w)) continue
    n++
    if (PIECE_WORD.test(w)) pieces++
  }
  return n > 0 && pieces * 2 >= n
}

/**
 * The rare-words look (Nov 20, 2026): two headlines of one story that word it differently share few of their words,
 * but the ones they share few outlets used that day. Of the 30,319 reports of the 13 hours to 10 AM, 1,605 pairs of
 * still-unconfirmed reports from two outlets shared 3 words or more and a fifth of all and were turned down; read by
 * hand, 57% were one story ("Two people killed ... in enemy attack on Sknyliv station in Lviv" and "Russians attack
 * railway station in Lviv: two killed"; "Beyoğlu'nda halıya sarılı ceset soruşturması. Katil zanlısı İzmir'de
 * Yunanistan'a kaçarken yakalandı" and "Beyoğlu cinayetinde kaçış planı yarım kaldı: Şüpheli Yunanistan'a kaçarken
 * yakalandı"). Those with 3 shared words that at most 5 outlets used in the 12 hours were one story 21 times of 22;
 * a word more outlets use is the day's topic ("Trump", "attack", "gold price"). Within 6 hours, the countries named
 * agreeing and sums of 10 or more agreeing, as in the second look; then isSameStory's other checks. Replayed on those
 * 13 hours it matched 885 more pairs, 44 of 50 read by hand one story; 3 of the 6 others were Vietnamese, whose words
 * are syllables ("đặc biệt", "kết quả"), so not for Vietnamese headlines. Two places named only in Ukrainian or Kazakh
 * aren't told apart yet (Ivano-Frankivsk and Kyiv in one night's strikes).
 */
/** Letters only Vietnamese writes (Latin with its own marks) */
const VIETNAMESE_LETTERS = /[ăắằẳẵặâấầẩẫậđêếềểễệôốồổỗộơớờởỡợưứừửữựạảẹẻẽỉịọỏụủỳỵỷỹ]/i
const RARE_WINDOW_MS = 12 * 60 * 60 * 1000
const RARE_MAX_OUTLETS = 5
const RARE_LOOK_HOURS = 6
const RARE_LOOK_MIN_RARE = 3
const RARE_LOOK_MIN_SHARED = 3
const RARE_LOOK_MIN_JACCARD = 0.2

/**
 * Which outlets used each story word in the last 12 hours (countries, counts, dates and ordinals left out): per word
 * the outlets and when each last used it, up to one more than RARE_MAX_OUTLETS (a word that many outlets use is not
 * rare, and how many more doesn't matter). Fed by correlateSignal with every new report, and at start from the last
 * 12 hours' reports (warmRecentWords); until then the rare-words look is off. About 100,000 words a day, most used
 * by one or two outlets.
 */
export class RecentWordOutlets {
  private readonly outletIds = new Map<string, number>()
  /** word -> [outlet id, last used (ms), outlet id, last used, ...] */
  private readonly words = new Map<string, number[]>()
  private added = 0
  ready = false

  add(words: Iterable<string>, outlet: string, at: number): void {
    if (!outlet) return
    let id = this.outletIds.get(outlet)
    if (id === undefined) this.outletIds.set(outlet, id = this.outletIds.size)
    for (const w of words) {
      if (/^[@#~%]/.test(w)) continue
      const list = this.words.get(w)
      if (!list) { this.words.set(w, [id, at]); continue }
      let k = 0
      for (; k < list.length; k += 2) if (list[k] === id) break
      if (k < list.length) { if (at > list[k + 1]!) list[k + 1] = at; continue }
      if (list.length < 2 * (RARE_MAX_OUTLETS + 1)) { list.push(id, at); continue }
      // full: the outlet that used it longest ago gives way
      let oldest = 1
      for (let j = 3; j < list.length; j += 2) if (list[j]! < list[oldest]!) oldest = j
      if (at > list[oldest]!) { list[oldest - 1] = id; list[oldest] = at }
    }
    if (++this.added % 2000 === 0) this.prune(Date.now())
  }

  /** How many outlets used the word in the 12 hours to `now` (up to RARE_MAX_OUTLETS + 1) */
  outlets(word: string, now = Date.now()): number {
    const list = this.words.get(word)
    if (!list) return 0
    let n = 0
    for (let k = 1; k < list.length; k += 2) if (now - list[k]! <= RARE_WINDOW_MS) n++
    return n
  }

  /** Drop the words no outlet used in the window */
  prune(now: number): void {
    for (const [w, list] of this.words) {
      let fresh = false
      for (let k = 1; k < list.length; k += 2) if (now - list[k]! <= RARE_WINDOW_MS) { fresh = true; break }
      if (!fresh) this.words.delete(w)
    }
  }

  get size(): number { return this.words.size }
}

/** The news reader's word counts (correlateSignal) */
export const recentWords = new RecentWordOutlets()

/**
 * The same-story search for headlines in Chinese, Japanese and Thai (Nov 20, 2026, afternoon). The headline-word
 * search (fetchSameStoryCandidates) asks the database's word index, which keeps a run of characters written without
 * spaces as one word ("追加預算三讀"), so it finds another outlet's report only when a run starts alike: replayed on
 * the 30,323 reports of the 13 hours to 3:20 PM, it and the newest 200 brought up 35 of 119 pairs read by hand as one
 * story. So the reader keeps the day's pieces (cjkWords) in memory with the reports that used each, looks up the
 * rarest 8 of a new headline's that other reports used (60 at most: "政府" or "台灣" single out nothing) and adds the 50
 * reports sharing the most. Replayed, it brought up 76 of the 80 matches the other two found and 145 more (106 reports
 * confirmed that weren't; of 40 read by hand, 37 one story), in 0.03 ms a headline. Filled at start from the warm-up's
 * 12 hours (warmRecentWords), then with each new report; about 30,000 pieces.
 */
const PIECE_SEARCH_MIN = 3
const PIECE_SEARCH_PICK = 8
const PIECE_SEARCH_MAX_REPORTS = 60
const PIECE_SEARCH_LIMIT = 50

/** A headline's pieces of Chinese, Japanese and Thai (its storyWords) */
export function pieceWords(words: ReadonlySet<string>): string[] {
  return [...words].filter(w => PIECE_WORD.test(w))
}

export class RecentPieces {
  /** piece -> the reports that used it, oldest first, as [id, when (ms)] */
  private readonly lists = new Map<string, Array<[string, number]>>()
  private added = 0
  constructor(private readonly windowMs = TEMPORAL_WINDOW_HOURS * 60 * 60 * 1000) {}

  add(id: string, pieces: Iterable<string>, at: number): void {
    if (!id) return
    for (const p of new Set(pieces)) {
      const list = this.lists.get(p)
      if (!list) { this.lists.set(p, [[id, at]]); continue }
      if (list.some(e => e[0] === id)) continue
      list.push([id, at])
      // a piece more reports use than the search reads keeps only its newest
      if (list.length > PIECE_SEARCH_MAX_REPORTS + 4) list.shift()
    }
    if (++this.added % 2000 === 0) this.prune(Date.now())
  }

  /** The reports of the window sharing most of the rarest pieces others used, the most first (then the newest) */
  search(pieces: Iterable<string>, now = Date.now(), exclude = ''): string[] {
    const chosen: Array<Array<[string, number]>> = []
    for (const p of new Set(pieces)) {
      const fresh = (this.lists.get(p) ?? []).filter(e => now - e[1] <= this.windowMs && e[0] !== exclude)
      if (fresh.length >= 1 && fresh.length <= PIECE_SEARCH_MAX_REPORTS) chosen.push(fresh)
    }
    chosen.sort((a, b) => a.length - b.length)
    const hits = new Map<string, { n: number; at: number }>()
    for (const list of chosen.slice(0, PIECE_SEARCH_PICK)) {
      for (const [id, at] of list) {
        const h = hits.get(id)
        if (h) h.n++
        else hits.set(id, { n: 1, at })
      }
    }
    return [...hits].sort((a, b) => b[1].n - a[1].n || b[1].at - a[1].at).slice(0, PIECE_SEARCH_LIMIT).map(([id]) => id)
  }

  /** Drop the reports older than the window */
  prune(now: number): void {
    for (const [p, list] of this.lists) {
      const fresh = list.filter(e => now - e[1] <= this.windowMs)
      if (fresh.length === 0) this.lists.delete(p)
      else if (fresh.length < list.length) this.lists.set(p, fresh)
    }
  }

  get size(): number { return this.lists.size }
}

/** The news reader's pieces (correlateSignal) */
export const recentPieces = new RecentPieces()

/**
 * The headline-word search, in memory (Nov 20, 2026, evening). fetchSameStoryCandidates asks the database's word
 * index for the day's reports whose headline words start with a new headline's search words (searchWords, each as a
 * prefix), the 50 matching the most; on the busy server that took 0.6 to 2 s of a report's 1.1 to 3.5 s of matching
 * (title_search_ms on /ops-status.json), most of the time a feed takes to read. The reader now keeps the day's
 * headlines' words in memory as that index splits them (lower case, letters and digits), each report under its
 * words' first 3 letters (2 in Korean and the scripts of India, whose search words start at 2), and looks the same
 * search words up as prefixes, ranked as the database ranks them. Replayed on the 30,323 reports of the 13 hours to
 * 3:20 PM, both with the newest 200 and the pieces search: 5,355 reports confirmed against the database search's
 * 5,362, in 0.7 ms a headline. Filled at start from the day's reports, an hour of them a query (warmRecentTitles);
 * until it's filled, and if that fails, the database search as before.
 */
const TITLE_LIST_MAX = 1000
const TITLE_SEARCH_LIMIT = 50
const TITLE_SHORT_KEY = /^[\p{sc=Hangul}\p{sc=Devanagari}\p{sc=Bengali}\p{sc=Gurmukhi}\p{sc=Gujarati}\p{sc=Oriya}\p{sc=Tamil}\p{sc=Telugu}\p{sc=Kannada}\p{sc=Malayalam}\p{sc=Sinhala}]/u

/** A headline's words as the database's word index splits them, lower case */
export function titleTokens(title: string): string[] {
  return [...new Set(title.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])]
}
const titleKey = (word: string) => word.slice(0, TITLE_SHORT_KEY.test(word) ? 2 : 3)

export class RecentTitles {
  /** a word's first letters -> the reports with a word starting so, as two lists (ids, when) */
  private readonly lists = new Map<string, { ids: string[]; ats: number[] }>()
  /** report id -> its words, each after a space (" kyiv drone attack"), and when it came */
  private readonly words = new Map<string, { text: string; at: number }>()
  private added = 0
  ready = false
  constructor(private readonly windowMs = TEMPORAL_WINDOW_HOURS * 60 * 60 * 1000, private readonly maxPerKey = TITLE_LIST_MAX) {}

  add(id: string, title: string, at: number): void {
    if (!id || this.words.has(id)) return
    const tokens = titleTokens(title)
    if (tokens.length === 0) return
    this.words.set(id, { text: ' ' + tokens.join(' '), at })
    for (const key of new Set(tokens.map(titleKey))) {
      let list = this.lists.get(key)
      if (!list) this.lists.set(key, list = { ids: [], ats: [] })
      list.ids.push(id)
      list.ats.push(at)
      if (list.ids.length > this.maxPerKey) {
        // the oldest gives way (the warm-up's reports come in after some new ones)
        let oldest = 0
        for (let k = 1; k < list.ats.length; k++) if (list.ats[k]! < list.ats[oldest]!) oldest = k
        list.ids.splice(oldest, 1)
        list.ats.splice(oldest, 1)
      }
    }
    if (++this.added % 5000 === 0) this.prune(Date.now())
  }

  /** The window's reports with words starting with the most of the search words, then the newest (as the database ranks them) */
  search(terms: string[], now = Date.now(), exclude = '', limit = TITLE_SEARCH_LIMIT): string[] {
    const hits = new Map<string, { n: number; at: number }>()
    for (const term of new Set(terms.map(t => t.toLowerCase()).filter(t => t.length > 0))) {
      const list = this.lists.get(titleKey(term))
      if (!list) continue
      const start = ' ' + term
      for (let k = 0; k < list.ids.length; k++) {
        const at = list.ats[k]!
        const id = list.ids[k]!
        if (now - at > this.windowMs || id === exclude) continue
        if (!this.words.get(id)?.text.includes(start)) continue
        const h = hits.get(id)
        if (h) h.n++
        else hits.set(id, { n: 1, at })
      }
    }
    return [...hits].sort((a, b) => b[1].n - a[1].n || b[1].at - a[1].at).slice(0, limit).map(([id]) => id)
  }

  /** Drop the reports older than the window */
  prune(now: number): void {
    for (const [id, w] of this.words) if (now - w.at > this.windowMs) this.words.delete(id)
    for (const [key, list] of this.lists) {
      let kept = 0
      for (let k = 0; k < list.ids.length; k++) {
        if (now - list.ats[k]! > this.windowMs) continue
        list.ids[kept] = list.ids[k]!
        list.ats[kept] = list.ats[k]!
        kept++
      }
      if (kept === 0) this.lists.delete(key)
      else { list.ids.length = kept; list.ats.length = kept }
    }
  }

  /** How many reports it holds */
  get size(): number { return this.words.size }
}

/** The news reader's headlines (correlateSignal) */
export const recentTitles = new RecentTitles()

/**
 * The headlines in Spanish, French, Portuguese, Italian and German, by their words of the news in English
 * (cross-language.ts; Dec 5, 2026): a headline in another language finds them by its own words put in English, and
 * English headlines are found in recentTitles by the same words (fetchTitleMatches)
 */
export const recentTranslatedTitles = new RecentTitles()

/** Keep a report's headline in the headline searches (recentTitles, and recentTranslatedTitles for the other languages) */
export function addRecentTitle(id: string, title: string, language: string | null | undefined, at: number,
  titles: RecentTitles = recentTitles, translatedTitles: RecentTitles = recentTranslatedTitles): void {
  titles.add(id, title, at)
  const lang = crossLanguage(language)
  if (lang && lang !== 'en') translatedTitles.add(id, inEnglishWords(title, lang), at)
}

/**
 * Fill recentTitles with the day's reports when the scraper starts: an hour of them a query, oldest first, so no
 * query runs long on a busy database (a failed hour is tried once more). The same-story search asks the database
 * until it's done; when an hour can't be read, it goes on asking the database.
 */
export async function warmRecentTitles(titles: RecentTitles = recentTitles, retryMs = 30_000,
  translatedTitles: RecentTitles = recentTranslatedTitles): Promise<number> {
  const now = Date.now()
  const HOUR_MS = 60 * 60 * 1000
  let rows = 0
  for (let h = TEMPORAL_WINDOW_HOURS; h > 0; h--) {
    const read = () => db('signals').select('id', 'title', 'created_at', db.raw('trim(language) as language'))
      .where('created_at', '>=', new Date(now - h * HOUR_MS).toISOString())
      .where('created_at', '<', new Date(now - (h - 1) * HOUR_MS).toISOString()) as Promise<Array<Record<string, unknown>>>
    const hour = await read().then(found => found, async () => {
      await new Promise(resolve => setTimeout(resolve, retryMs))
      return read()
    })
    for (let i = 0; i < hour.length; i++) {
      const r = hour[i]!
      addRecentTitle(String(r.id ?? ''), String(r.title ?? ''), typeof r.language === 'string' ? r.language : null,
        new Date(r.created_at as string).getTime() || now, titles, translatedTitles)
      if (i % 500 === 499) await new Promise(resolve => setImmediate(resolve))
    }
    rows += hour.length
  }
  titles.ready = true
  return rows
}

/**
 * Fill recentWords from the last 12 hours' reports when the scraper starts, a few hundred at a time so the reader
 * isn't held up; the rare-words look waits for it. One query of about 20,000 titles. (And recentPieces, from the
 * same rows.)
 */
export async function warmRecentWords(words: RecentWordOutlets = recentWords, pieces: RecentPieces = recentPieces): Promise<number> {
  const rows = await db('signals')
    .select('id', 'title', db.raw('source_ids[1]::text as source_id'), db.raw('original_urls[1] as first_url'),
      db.raw('COALESCE(event_time, created_at) as published_at'), 'created_at')
    .where('created_at', '>=', new Date(Date.now() - RARE_WINDOW_MS).toISOString()) as Array<Record<string, unknown>>
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!
    const at = Math.min(Date.now(), new Date(r.published_at as string).getTime() || Date.now())
    const story = storyWords(String(r.title ?? ''))
    words.add(story, sourceKey(r.source_id, r.first_url), at)
    const own = pieceWords(story)
    if (own.length > 0 && r.id) pieces.add(String(r.id), own, new Date(r.created_at as string).getTime() || at)
    if (i % 500 === 499) await new Promise(resolve => setImmediate(resolve))
  }
  words.ready = true
  return rows.length
}

/**
 * How many separate words a headline's shared rare words are (Nov 20, 2026): in Chinese, Japanese and Thai a word of
 * three characters or more is two or more overlapping pieces ("意見交換" is "意見", "見交" and "交換"), and one shared
 * word passed the rare-words look as three. "大学生と盛岡市議会議員が意見交換 ... 岩手県" and "クマ対策 ... 秋田県、都内で
 * 地元国会議員と意見交換" (Iwate and Akita) and the emergency landings at Kochi's and Ishigaki's airports ("緊急着陸")
 * were matched that way when the pieces search brought them up. Pieces that follow on from each other in the
 * headline ("意見" then "見交", where it reads "意見交") count once.
 */
export function separateWords(title: string, words: string[]): number {
  const pieces = words.filter(w => PIECE_WORD.test(w))
  if (pieces.length === 0) return words.length
  const text = foldAccents(title)
  const group = pieces.map((_, i) => i)
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i]!)))
  for (let i = 0; i < pieces.length; i++) {
    for (let j = 0; j < pieces.length; j++) {
      const a = pieces[i]!
      const b = pieces[j]!
      if (i === j || a.length !== b.length || a.length < 2) continue
      if (a.slice(1) === b.slice(0, -1) && text.includes(a + b.slice(-1))) group[root(i)] = root(j)
    }
  }
  return words.length - pieces.length + pieces.filter((_, i) => root(i) === i).length
}

/** The rare-words look (see RARE_MAX_OUTLETS) */
function rareLook(titleA: string, wordsA: Set<string>, wordsB: Set<string>, shared: number, jaccard: number, rare: RecentWordOutlets): boolean {
  if (!rare.ready || shared < RARE_LOOK_MIN_SHARED || jaccard < RARE_LOOK_MIN_JACCARD) return false
  const now = Date.now()
  const few: string[] = []
  for (const w of wordsA) if (wordsB.has(w) && !/^[@#~%]/.test(w) && rare.outlets(w, now) <= RARE_MAX_OUTLETS) few.push(w)
  if (few.length < RARE_LOOK_MIN_RARE || separateWords(titleA, few) < RARE_LOOK_MIN_RARE) return false
  const countries = (words: Set<string>) => [...words].filter(w => w.startsWith('@')).sort().join(' ')
  const countriesA = countries(wordsA)
  const countriesB = countries(wordsB)
  if (countriesA && countriesB && countriesA !== countriesB) return false
  const sums = (words: Set<string>) => [...words].filter(w => w.startsWith('#') && strongWord(w))
  const sumsA = sums(wordsA)
  const sumsB = sums(wordsB)
  if (sumsA.length > 0 && sumsB.length > 0 && !sumsA.some(w => wordsB.has(w))) return false
  return true
}

/**
 * Kinds of story whose map point is where the event happened (an earthquake,
 * a storm, a crash), so two reports far apart are two events. For other
 * stories a report's point is a place it mentions, or its outlet's home city.
 */
export const PLACE_BOUND_CATEGORIES: ReadonlySet<string> = new Set(['disaster', 'weather', 'climate'])

// ─── CAUSAL CHAIN RULES ──────────────────────────────────────────────────────
// Maps category pairs that have known causal relationships.
// { trigger → [possible effects] }
/**
 * Causal chain rules using ACTUAL DB category enum values:
 *   breaking, conflict, geopolitics, climate, health, economy,
 *   technology, science, elections, culture, disaster, security,
 *   sports, space, other
 *
 * Maps { trigger_category → [effect_categories] }.
 * When signal A's category is a trigger and signal B's category is
 * one of the effects (or vice-versa), the causal score = 1.0.
 */
const CAUSAL_CHAINS: Record<string, string[]> = {
  // Natural disaster cascades
  disaster:    ['health', 'climate', 'economy', 'security', 'breaking'],
  climate:     ['disaster', 'health', 'economy'],
  science:     ['disaster', 'climate', 'health', 'space'],

  // Conflict / geopolitical cascades
  conflict:    ['security', 'geopolitics', 'economy', 'disaster', 'breaking'],
  geopolitics: ['conflict', 'security', 'economy', 'elections'],
  security:    ['conflict', 'geopolitics', 'technology', 'economy'],

  // Cyber / technology cascades
  technology:  ['security', 'economy'],

  // Health cascades
  health:      ['disaster', 'economy', 'science'],

  // Economic cascades
  economy:     ['geopolitics', 'elections', 'security'],

  // Elections → political instability
  elections:   ['geopolitics', 'conflict', 'security'],

  // Space → science, security (satellite jamming, re-entry hazards)
  space:       ['science', 'security', 'technology'],
}

// ─── SEVERITY ORDERING ───────────────────────────────────────────────────────
const SEVERITY_ORDER: Record<string, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
}

// ─── MAIN CORRELATION FUNCTION ───────────────────────────────────────────────

/**
 * Where story-matching's time goes (Nov 20, 2026): it took 4.3 s a new report that morning (1.35 s on Nov 19), most of
 * a feed's 17 s of processing, and the reader then covered 5.6 feeds a minute. The steps of correlateSignal, totals
 * since the scraper started: the newest 200 reports (recent), the headline-word search over the window (titleSearch,
 * with the rows it returned), comparing them and the second look (compare, with the day before's search for a thinly
 * covered place, olderSearch), and raising a verified story (boost). The
 * news reader publishes them with its timing (readerTimingSummary in news-rss.ts).
 */
export const matchTimings = {
  signals: 0, recentMs: 0, titleSearches: 0, titleSearchMs: 0, titleRows: 0, compareMs: 0, olderSearches: 0,
  olderSearchMs: 0, boosts: 0, boostMs: 0,
  // the pieces search (RecentPieces): the headlines it looked up, its time, the reports it added
  pieceSearches: 0, pieceSearchMs: 0, pieceRows: 0,
  // the headline-word search in memory (RecentTitles), in place of titleSearch once it's filled
  memorySearches: 0, memorySearchMs: 0, memoryRows: 0,
}

/**
 * Which look found each same-story match since the scraper started (Nov 20, 2026, afternoon: the confirmed share of
 * the hours after the pieces and the rare-words look went live, 17% to 18%, didn't show the 20% the replay promised,
 * and nothing said which looks were matching): most words in common, Chinese, Japanese and Thai pieces, the
 * rare-words look, the second look, and the translated look (Dec 5, 2026: two languages, cross-language.ts)
 */
export const matchLooks = { words: 0, pieces: 0, rare: 0, second: 0, translated: 0 }


/**
 * Correlate a newly ingested signal against recent signals.
 *
 * Called after a signal is inserted into the DB. Looks for nearby signals
 * in the temporal/geographic/category space and forms or extends clusters.
 */
export async function correlateSignal(signal: CorrelationCandidate): Promise<EventCluster | null> {
  const span = { start: Date.now() }

  try {
    // 0. Its words in the day's count of who used which (the rare-words look, see RARE_MAX_OUTLETS), and its
    //    headline and pieces in the in-memory searches (RecentTitles, RecentPieces). Added before anything waits, so
    //    two outlets' reports read at once find each other, as they do in the database
    recentWords.add(storyWords(signal.title ?? ''), signal.source_id,
      Math.min(Date.now(), new Date(signal.published_at).getTime() || Date.now()))
    const pieces = pieceWords(storyWords(signal.title ?? ''))
    if (pieces.length > 0) recentPieces.add(signal.id, pieces, Date.now())
    addRecentTitle(signal.id, signal.title ?? '', signal.language, Date.now())

    // 1. Fetch recent signals in the temporal window
    let t = Date.now()
    const candidates = await fetchRecentSignals(signal)
    matchTimings.recentMs += Date.now() - t

    // 2. Independent reports of the same story: the only corroboration that
    //    raises reliability or verifies anything (see isSameStory). Looked for
    //    among the newest signals and, by headline words, the whole window:
    //    in memory once the day's headlines are in (RecentTitles), else in the database
    t = Date.now()
    const inMemory = recentTitles.ready
    const wider = await (inMemory ? fetchTitleMatches(signal) : fetchSameStoryCandidates(signal)).catch(err => {
      logger.warn({ err, signal_id: signal.id }, 'Same-story search failed (non-fatal)')
      return [] as CorrelationCandidate[]
    })
    if (inMemory) {
      matchTimings.memorySearchMs += Date.now() - t; matchTimings.memorySearches++; matchTimings.memoryRows += wider.length
    } else {
      matchTimings.titleSearchMs += Date.now() - t; matchTimings.titleSearches++; matchTimings.titleRows += wider.length
    }
    const pool = new Map<string, CorrelationCandidate>()
    for (const c of [...candidates, ...wider]) pool.set(c.id, c)
    // ...and, for a headline in Chinese, Japanese or Thai, the reports sharing its rarest pieces (RecentPieces)
    if (pieces.length >= PIECE_SEARCH_MIN) {
      t = Date.now()
      const ids = recentPieces.search(pieces, t, signal.id).filter(id => !pool.has(id))
      const found = ids.length > 0 ? await fetchCandidatesById(ids).catch(() => [] as CorrelationCandidate[]) : []
      for (const c of found) pool.set(c.id, c)
      matchTimings.pieceSearchMs += Date.now() - t; matchTimings.pieceSearches++; matchTimings.pieceRows += found.length
    }
    t = Date.now()
    // each match counted by the look that found it (matchLooks)
    const matched = (options: SameStoryOptions) => [...pool.values()].filter(c => {
      const look: { name?: keyof typeof matchLooks } = {}
      if (!isSameStory(signal, c, { ...options, look })) return false
      if (look.name) matchLooks[look.name]++
      return true
    })
    let sameStory = matched({ rareWords: recentWords })
    if (sameStory.length === 0) {
      // Nothing the usual way: the second look (see SLOW_WINDOW_HOURS), also at the day before for a
      // thinly covered place's own outlets
      if (thinHome(signal)) {
        const t0 = Date.now()
        const older = await fetchSameStoryCandidates(signal, true).catch(() => [] as CorrelationCandidate[])
        matchTimings.olderSearchMs += Date.now() - t0; matchTimings.olderSearches++
        for (const c of older) pool.set(c.id, c)
      }
      const busy = busyWords(pool.values())
      sameStory = matched({ secondLook: { busy }, rareWords: recentWords })
    }
    matchTimings.compareMs += Date.now() - t
    if (sameStory.length > 0) {
      // ...kept to one story: a report that matches two stories doesn't join them (oneStory)
      t = Date.now()
      const stories = await storiesOf(sameStory.map(c => c.id)).catch(() => new Map<string, string>())
      await applyCorroborationBoost(signal, oneStory(sameStory, stories))
      matchTimings.boostMs += Date.now() - t; matchTimings.boosts++
    }
    matchTimings.signals++

    if (candidates.length === 0) return null

    // 3. Score each candidate for correlation (related signals, for display)
    const scored = candidates.map(candidate => ({
      candidate,
      score: computeCorrelationScore(signal, candidate),
      type: determineCorrelationType(signal, candidate),
    })).filter(s => s.score >= MIN_CORRELATION_SCORE)

    if (scored.length === 0) return null

    // 3. Sort by score descending, take strongest correlations
    scored.sort((a, b) => b.score - a.score)
    const topCorrelations = scored.slice(0, MAX_CLUSTER_SIZE - 1)

    // 4. Check if any candidate already belongs to a cluster
    const existingClusterId = await findExistingCluster(
      topCorrelations.map(s => s.candidate.id)
    )

    // 5. Form or extend cluster (related signals; this never changes reliability
    //    or status, which only same-story corroboration does, in step 2)
    let cluster: EventCluster
    if (existingClusterId) {
      cluster = await extendCluster(existingClusterId, signal, topCorrelations)
    } else {
      cluster = await createCluster(signal, topCorrelations)
    }

    const durationMs = Date.now() - span.start
    logger.info({
      cluster_id: cluster.cluster_id,
      signal_count: cluster.signal_ids.length,
      categories: cluster.categories,
      correlation_type: cluster.correlation_type,
      correlation_score: cluster.correlation_score,
      duration_ms: durationMs,
    }, 'Event cluster formed/extended')

    return cluster
  } catch (err) {
    logger.error({ err, signal_id: signal.id }, 'Correlation engine error')
    return null
  }
}

// ─── CANDIDATE FETCHING ──────────────────────────────────────────────────────

async function fetchRecentSignals(signal: CorrelationCandidate): Promise<CorrelationCandidate[]> {
  const since = new Date(Date.now() - TEMPORAL_WINDOW_HOURS * 60 * 60 * 1000)

  // Window on created_at (always set, indexed). Until Oct 2026 this filtered on
  // published_at, which no new row had, so no signal ever found a match and
  // nothing was corroborated or promoted to verified.
  const query = db('signals')
    .select(
      'id', 'title', 'category', 'severity',
      db.raw('source_ids[1]::text as source_id'),
      db.raw('original_urls[1] as first_url'),
      'location_name', 'reliability_score', 'tags',
      db.raw('COALESCE(event_time, created_at) as published_at'),
      // Extract lat/lng from PostGIS geometry so geo scoring actually works
      db.raw('ST_Y(location::geometry) as lat'),
      db.raw('ST_X(location::geometry) as lng'),
      db.raw('trim(language) as language'),
    )
    .where('created_at', '>=', since.toISOString())
    .whereNot('id', signal.id)
    .orderBy('created_at', 'desc')
    .limit(200)

  const rows = await query
  return rows.map(toCandidate)
}

/**
 * Signals from the whole window whose headlines share words with this one,
 * best matches first. fetchRecentSignals only returns the 200 newest signals
 * (about 45 minutes of intake), so most reports of the same story were never
 * compared. Only used for same-story corroboration, not for clusters. With
 * `older`, the day before the window (the second look, for thinly covered places).
 */
/** The title search's index (see ensureTitleSearchIndex) */
export const TITLE_SEARCH_INDEX = 'idx_signals_title_simple'
export const TITLE_SEARCH_INDEX_SQL =
  `CREATE INDEX CONCURRENTLY IF NOT EXISTS ${TITLE_SEARCH_INDEX} ON signals USING gin (to_tsvector('simple', title))`

/**
 * An index for the same-story search's title words (Nov 19, 2026; Devon, 3:39 PM: "Yes"). The search below asks
 * to_tsvector('simple', title) of every signal of the last 24 to 48 hours, and no index matched it (the text index
 * is 'english', on title and summary), so the database read all their titles for each new item: 9.3 s of the news
 * reader's 9.9 s per item that afternoon (its timing on /ops-status.json), and a pass of 1,004 feeds took hours.
 * Built CONCURRENTLY, so inserts go on while it builds (a few minutes); a build that failed leaves an invalid index,
 * which is dropped and built again. Production doesn't run knex migrations on deploy, so the scraper makes it at
 * start, like signals.story_id's (stories.ts). Removing it: DROP INDEX CONCURRENTLY idx_signals_title_simple.
 */
export async function ensureTitleSearchIndex(): Promise<'ready' | 'built' | 'failed'> {
  try {
    const found = await db.raw(
      `SELECT i.indisvalid FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid WHERE c.relname = ?`, [TITLE_SEARCH_INDEX])
    const row = ((found as { rows?: Array<{ indisvalid: boolean }> }).rows ?? [])[0]
    if (row?.indisvalid) return 'ready'
    // On its own connection, with room to finish: the scraper's statements stop at 2 minutes, and a build cut off
    // there would leave an invalid index to build again at every start
    const client = await pgPool.connect()
    try {
      await client.query(`SET statement_timeout = '30min'`)
      if (row && !row.indisvalid) await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${TITLE_SEARCH_INDEX}`)
      await client.query(TITLE_SEARCH_INDEX_SQL)
    } finally {
      client.release()
    }
    return 'built'
  } catch (err) {
    logger.warn({ err }, 'Could not build the title search index (the same-story search stays slow)')
    return 'failed'
  }
}

async function fetchSameStoryCandidates(signal: CorrelationCandidate, older = false): Promise<CorrelationCandidate[]> {
  // Each word by its stem, as a prefix ("attack:*" finds "attacks" and "attacked"; isSameStory compares stems).
  // Not its date: "october:*" and "2026:*" would find every daily feature
  const words = searchWords(signal.title ?? '')
  if (words.length < SAME_STORY_MIN_SHARED) return []
  const tsquery = words.map(w => `${w}:*`).join(' | ')
  // The day before by default; the second look's day before that (SLOW_WINDOW_HOURS) when asked
  const since = new Date(Date.now() - (older ? SLOW_WINDOW_HOURS : TEMPORAL_WINDOW_HOURS) * 60 * 60 * 1000)
  const until = older ? new Date(Date.now() - TEMPORAL_WINDOW_HOURS * 60 * 60 * 1000) : null

  let query = db('signals')
    .select(
      'id', 'title', 'category', 'severity',
      db.raw('source_ids[1]::text as source_id'),
      db.raw('original_urls[1] as first_url'),
      'location_name', 'reliability_score', 'tags',
      db.raw('COALESCE(event_time, created_at) as published_at'),
      db.raw('ST_Y(location::geometry) as lat'),
      db.raw('ST_X(location::geometry) as lng'),
      db.raw('trim(language) as language'),
    )
    .where('created_at', '>=', since.toISOString())
  if (until) query = query.where('created_at', '<', until.toISOString())
  const rows = await query
    .whereNot('id', signal.id)
    .whereRaw(`to_tsvector('simple', title) @@ to_tsquery('simple', ?)`, [tsquery])
    .orderByRaw(`ts_rank(to_tsvector('simple', title), to_tsquery('simple', ?)) DESC`, [tsquery])
    .limit(older ? 25 : 50)
  return rows.map(toCandidate)
}

/**
 * The headline-word search in memory (RecentTitles): the same words as fetchSameStoryCandidates, its reports read by
 * id. A headline in one of cross-language.ts's languages also looks its words of the news up in English (Dec 5, 2026),
 * among the other languages' headlines put in English (recentTranslatedTitles), and a headline in another language
 * than English among the English ones, each search its own 50, so a big story in one language doesn't crowd out the
 * other's reports.
 */
export function titleMatchIds(signal: Pick<CorrelationCandidate, 'id' | 'title' | 'language'>, now = Date.now(),
  titles: RecentTitles = recentTitles, translatedTitles: RecentTitles = recentTranslatedTitles): string[] {
  const words = searchWords(signal.title ?? '')
  if (words.length < SAME_STORY_MIN_SHARED) return []
  const ids = new Set(titles.search(words, now, signal.id))
  const lang = crossLanguage(signal.language)
  if (lang) {
    const english = searchWords(inEnglishWords(signal.title ?? '', lang))
    if (english.length >= SAME_STORY_MIN_SHARED) {
      for (const id of translatedTitles.search(english, now, signal.id)) ids.add(id)
      if (lang !== 'en') for (const id of titles.search(english, now, signal.id)) ids.add(id)
    }
  }
  return [...ids]
}

async function fetchTitleMatches(signal: CorrelationCandidate): Promise<CorrelationCandidate[]> {
  const ids = titleMatchIds(signal)
  return ids.length > 0 ? fetchCandidatesById(ids) : []
}

/** The reports the pieces search brought up (RecentPieces), those of the window still there, by their ids */
async function fetchCandidatesById(ids: string[]): Promise<CorrelationCandidate[]> {
  const since = new Date(Date.now() - TEMPORAL_WINDOW_HOURS * 60 * 60 * 1000)
  const rows = await db('signals')
    .select(
      'id', 'title', 'category', 'severity',
      db.raw('source_ids[1]::text as source_id'),
      db.raw('original_urls[1] as first_url'),
      'location_name', 'reliability_score', 'tags',
      db.raw('COALESCE(event_time, created_at) as published_at'),
      db.raw('ST_Y(location::geometry) as lat'),
      db.raw('ST_X(location::geometry) as lng'),
      db.raw('trim(language) as language'),
    )
    .whereIn('id', ids)
    .where('created_at', '>=', since.toISOString())
  return rows.map(toCandidate)
}

/** A report as the same-story rule reads it, from a row of signals (with source_id, first_url, lat, lng, published_at) */
export function toCandidate(r: Record<string, unknown>): CorrelationCandidate {
  return {
    id: r.id as string,
    title: r.title as string,
    category: r.category as string,
    severity: r.severity as string,
    source_id: sourceKey(r.source_id, r.first_url),
    location_name: r.location_name as string | null,
    lat: typeof r.lat === 'number' ? r.lat : null,
    lng: typeof r.lng === 'number' ? r.lng : null,
    published_at: r.published_at as string,
    reliability_score: r.reliability_score as number,
    tags: Array.isArray(r.tags) ? r.tags as string[] : [],
    url: typeof r.first_url === 'string' ? r.first_url : null,
    language: typeof r.language === 'string' ? r.language.trim() : null,
  }
}

// ─── CORRELATION SCORING ─────────────────────────────────────────────────────

/**
 * Compute a 0-1 correlation score between two signals.
 *
 * Weighted factors:
 *   - Temporal proximity:  0.25 weight
 *   - Geographic proximity: 0.30 weight
 *   - Causal chain match:  0.25 weight
 *   - Keyword overlap:     0.20 weight
 */
export function computeCorrelationScore(
  a: CorrelationCandidate,
  b: CorrelationCandidate,
): number {
  const temporal = temporalScore(a, b)
  const geo      = geoScore(a, b)
  const causal   = causalScore(a, b)
  const keyword  = keywordScore(a, b)

  // Same hour and linked categories alone are not a connection: a boat wreck
  // in Djibouti and a climate march in Brussels would pass (0.7). Two signals
  // need a nearby place or a shared particular headline word.
  if (geo === 0 && !sharesSubject(a, b)) return 0

  // If no geographic data, redistribute weight
  if (a.lat == null || b.lat == null) {
    // No geo: temporal 0.35, causal 0.35, keyword 0.30
    return temporal * 0.35 + causal * 0.35 + keyword * 0.30
  }

  return temporal * 0.25 + geo * 0.30 + causal * 0.25 + keyword * 0.20
}

/**
 * Temporal proximity score.
 * 1.0 if signals are within 1 hour, decays linearly to 0 at TEMPORAL_WINDOW_HOURS.
 */
export function temporalScore(a: CorrelationCandidate, b: CorrelationCandidate): number {
  const ta = new Date(a.published_at).getTime()
  const tb = new Date(b.published_at).getTime()
  const diffHours = Math.abs(ta - tb) / (60 * 60 * 1000)

  if (diffHours <= 1) return 1.0
  if (diffHours >= TEMPORAL_WINDOW_HOURS) return 0.0
  return 1.0 - (diffHours - 1) / (TEMPORAL_WINDOW_HOURS - 1)
}

/**
 * Geographic proximity score using Haversine distance.
 * 1.0 if within 10km, decays to 0 at GEO_RADIUS_KM.
 */
export function geoScore(a: CorrelationCandidate, b: CorrelationCandidate): number {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return 0

  const dist = haversineKm(a.lat, a.lng, b.lat, b.lng)
  if (dist <= 10) return 1.0
  if (dist >= GEO_RADIUS_KM) return 0.0
  return 1.0 - (dist - 10) / (GEO_RADIUS_KM - 10)
}

/**
 * Causal chain score.
 * 1.0 if there's a known causal chain between categories, 0.0 otherwise.
 * Partial score (0.5) if categories are in the same domain.
 */
export function causalScore(a: CorrelationCandidate, b: CorrelationCandidate): number {
  // Direct causal chain: A's category triggers B's category (or vice-versa)
  const effectsOfA = CAUSAL_CHAINS[a.category]
  if (effectsOfA && effectsOfA.includes(b.category)) return 1.0

  const effectsOfB = CAUSAL_CHAINS[b.category]
  if (effectsOfB && effectsOfB.includes(a.category)) return 1.0

  // Same category from different sources = strong correlation signal
  if (a.category === b.category && a.source_id !== b.source_id) return 0.7

  // Same domain family = moderate correlation
  const familyA = getCategoryFamily(a.category)
  const familyB = getCategoryFamily(b.category)
  if (familyA && familyA === familyB) return 0.35

  return 0
}

/**
 * Keyword/entity overlap score.
 * Uses tags + title word overlap to detect shared entities.
 */
export function keywordScore(a: CorrelationCandidate, b: CorrelationCandidate): number {
  // Tag overlap
  const tagsA = new Set(a.tags.map(t => t.toLowerCase()))
  const tagsB = new Set(b.tags.map(t => t.toLowerCase()))
  const tagOverlap = intersection(tagsA, tagsB).size
  const tagUnion = union(tagsA, tagsB).size
  const tagJaccard = tagUnion > 0 ? tagOverlap / tagUnion : 0

  // Title significant word overlap (exclude stop words)
  const wordsA = extractSignificantWords(a.title)
  const wordsB = extractSignificantWords(b.title)
  const wordOverlap = intersection(wordsA, wordsB).size
  const wordUnion = union(wordsA, wordsB).size
  const wordJaccard = wordUnion > 0 ? wordOverlap / wordUnion : 0

  // Location name match
  const locMatch = (a.location_name && b.location_name &&
    a.location_name.toLowerCase() === b.location_name.toLowerCase()) ? 0.3 : 0

  return Math.min(1.0, tagJaccard * 0.5 + wordJaccard * 0.3 + locMatch)
}

/** A shared headline word that singles out the story (a name, a thing, a count of 3 or more); tags are too generic ("conflict") */
function sharesSubject(a: CorrelationCandidate, b: CorrelationCandidate): boolean {
  const wordsB = storyWords(b.title)
  for (const w of storyWords(a.title)) {
    if (wordsB.has(w) && isParticular(w)) return true
  }
  return false
}

/** Counts in words: "a dozen killed" and "12 killed" say the same */
const COUNT_WORDS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', dozen: '12', thirteen: '13', fifteen: '15', twenty: '20', thirty: '30', forty: '40',
  fifty: '50', hundred: '100',
}

/**
 * Headline words that say nothing about which story it is: everyday verbs
 * ("Trump gets..."), "Watch:" and "latest", who said it ("..., governor
 * says", "officials say") and prepositions ("against", "among"). Without
 * these, "Russian attack on Ukraine's Zaporizhzhia kills seven, governor
 * says" and "Ukrainian attack on Bryansk Region kills one civilian — governor"
 * passed for one story.
 */
const HEADLINE_FILLER = new Set([
  'get', 'gets', 'got', 'getting', 'make', 'makes', 'made', 'take', 'takes', 'took', 'call', 'calls', 'called',
  'amid', 'latest', 'live', 'news', 'watch', 'video', 'videos', 'photos', 'how', 'why', 'what', 'who', 'where',
  'here', 'now', 'today', 'yesterday', 'week', 'day', 'year', 'years', 'say', 'tell', 'tells', 'told',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'tonight',
  'governor', 'official', 'officials', 'authorities', 'spokesman', 'spokeswoman', 'spokesperson', 'media',
  'source', 'sources', 'report', 'claims', 'claim',
  'against', 'about', 'across', 'around', 'toward', 'towards', 'despite', 'among', 'between', 'within',
  'under', 'off', 'onto', 'upon', 'via', 'per', 'near', 'behind', 'beyond', 'until', 'since',
  // Pronouns and forms of address (Nov 5, 2026): "His Majesty Sultan Haitham accorded official welcome in
  // Brunei" and "His Majesty the Sultan ... witness signing of several documents" shared "his", "majesty"
  // and "sultan", as Times of Oman's and The Arabian Stories' every headline of the visit did
  'his', 'her', 'hers', 'him', 'their', 'theirs', 'them', 'they', 'our', 'ours', 'your', 'yours', 'she',
  'majesty', 'highness', 'excellency', 'honourable', 'honorable',
])

/**
 * The little words of the feeds' other languages (Nov 5, 2026), as foldAccents leaves them: like "the" and
 * "of", they say nothing about which story it is. Without them two Spanish headlines shared "una" and
 * "nueva" as if they were words of the story ("Una nueva caravana de migrantes sale de Honduras..." and
 * "...Familias emprenden una nueva caravana"). Spanish, French, Italian, Portuguese, German, Dutch, Catalan,
 * Romanian, Albanian, the languages of the former Yugoslavia and Danish; words that are also English
 * headline words or names were left out (son, care, Kane, Jane, Das, CES, PAS, MAS, NAS, ALS, NYT).
 */
export const FUNCTION_WORDS = new Set((
  // es
  'los las una unos unas del con por para que sus sobre tras ante entre hasta desde sin este esta estos estas fue hay muy ser ' +
  'tiene tienen pero nueva nuevo nuevas nuevos otra otro otras otros cuando donde segun durante contra hacia tambien cual quien ' +
  'todo toda todos todas sera puede pueden hace dice dicen ' +
  // fr
  'les une des aux avec pour par sur dans qui ses est plus apres avant contre sans sous chez leur leurs cette ont ete etre tout ' +
  'tous toute toutes nouveau nouvelle nouvelles nouveaux selon lors depuis encore mais fait faire avoir comme aussi alors sont ' +
  'elle elles ils nous vous lui dont vers ' +
  // it
  'gli uno dei della delle dello degli dal dalla dalle dai dagli sul sulla sulle sui sugli tra fra che non piu alla alle agli ' +
  'allo nel nella nelle nei negli nello sono dopo anche questo questa quella quello suo sua suoi loro nuovo nuova nuovi nuove ' +
  'essere stato ancora ecco tutto tutti tutta senza oggi ieri cosa perche ' +
  // pt
  'umas uns dos nos pelo pela pelos pelas com seu seus suas mais apos sem sao foi tem onde novos novas isso esse essa ainda ' +
  'depois antes diz dizem ' +
  // de, nl
  'der das den des ein eine einen einem einer und oder auf bei nach von vor zum zur ist sind nicht auch wie wird werden wurde ' +
  'haben sich noch nur mehr gegen neue neuen neuer neues seit schon heute beim vom ins ihre ihr sein ' +
  'het een voor aan uit bij naar niet ook zijn wordt worden werd maar nog dat deze heeft hebben geen meer tegen onder nieuwe ' +
  'tussen sinds omdat wel ' +
  // ca, ro, sq
  'els amb dels pel pels seva aquest aquesta fins durant ' +
  'din pentru sunt dupa cel cea cei cele sau iar fost este dar prin spre catre fara intre despre acest aceasta noul unei unui ' +
  'cand unde ' +
  'dhe ose nje nuk eshte jane ishte kete kjo mbi deri edhe sot ' +
  // bs, hr, me, sr, sl (Latin script)
  'kod nakon zbog koji koja koje kojeg biti vise nije ili sto kao pri preko prema protiv tokom oko bez izmedju nove novi sve ' +
  'svi sta danas juce sutra ter tudi kot kjer zaradi proti brez nad bil bila bilo bodo lahko vec ' +
  // da
  'det til har ikke efter fra som vil skal blev bliver ved mellem nye hendes deres eller ogsa ' +
  // ha (Nov 20, 2026), as foldAccents leaves them; not those that are English words or names ("game", "sun", "take",
  // "Wanda", "Sai", "Amma")
  'daga cikin kuma domin saboda yanzu tare wajen inda yadda cewa wadanda wadda zai zata suka aka masu wani wata wasu yau ' +
  'jiya yayin lokacin bayan kafin yake suke ake ' +
  // Nov 20, 2026: weekdays, months and "today" in the reader's other languages, and Turkish's TV listing words. Two
  // headlines of one day shared them as words of the story ("Dólar blue hoy ... viernes 20 de noviembre" and "Precio
  // del dólar ... hoy, viernes 20 de noviembre"; "F1 Las Vegas GP ne zaman, saat kaçta, hangi kanalda?" and
  // "Galatasaray-Samsunspor maçı ne zaman, saat kaçta ve hangi kanalda?"). A date itself is one word (takeForeignDates).
  // Not those that are names, places or other words too (Marco, Mars, Mayo, Julio, Abril, Janeiro, Maja, Marta, Mart,
  // Kasım, Nisan, Ekim, Aralık, Ocak, Domingo, Segunda, Pazar, Salı, Marti, Marte), nor English's month names.
  // Weekdays: es, pt, fr, it, de, nl, ca, ro, pl, cs, sk, hu, the former Yugoslavia's, sq, tr, uz, id, ms, tl, sw, ha,
  // sv, da, no, fi, et, lv, lt
  'lunes martes miercoles jueves viernes sabado terca quarta quinta sexta feira lundi mardi mercredi jeudi vendredi samedi ' +
  'dimanche lunedi martedi mercoledi giovedi venerdi sabato domenica montag dienstag mittwoch donnerstag freitag samstag ' +
  'sonntag maandag dinsdag woensdag donderdag vrijdag zaterdag zondag dilluns dimarts dimecres dijous divendres dissabte ' +
  'diumenge luni miercuri joi vineri sambata duminica poniedzialek wtorek sroda czwartek piatek sobota niedziela pondeli ' +
  'utery streda ctvrtek patek nedele pondelok utorok stvrtok piatok nedela hetfo kedd szerda csutortok pentek szombat ' +
  'vasarnap ponedjeljak ponedeljak ponedeljek utorak torek srijeda sreda cetvrtak cetrtek petak petek subota nedjelja ' +
  'nedelja hene merkure enjte premte shtune diel pazartesi carsamba persembe cuma cumartesi dushanba seshanba chorshanba ' +
  'payshanba shanba yakshanba senin selasa rabu kamis jumat sabtu minggu isnin khamis jumaat ahad miyerkules huwebes ' +
  'biyernes linggo jumatatu jumanne jumatano alhamisi ijumaa jumamosi jumapili litinin talata laraba alhamis juma asabar ' +
  'lahadi mandag tirsdag tisdag onsdag torsdag fredag lordag sondag maanantai maanantaina tiistai tiistaina keskiviikko ' +
  'keskiviikkona torstai torstaina perjantai perjantaina lauantai lauantaina sunnuntai sunnuntaina esmaspaev teisipaev ' +
  'kolmapaev neljapaev reede laupaev puhapaev pirmdiena otrdiena tresdiena ceturtdiena piektdiena sestdiena svetdiena ' +
  'pirmadienis antradienis treciadienis ketvirtadienis penktadienis sestadienis sekmadienis ' +
  // months
  'enero febrero junio agosto septiembre octubre noviembre diciembre fevereiro maio junho julho setembro outubro novembro ' +
  'dezembro gennaio febbraio aprile maggio giugno luglio settembre ottobre novembre dicembre janvier fevrier avril juin ' +
  'juillet aout septembre octobre decembre gener febrer maig juny juliol agost setembre desembre ianuarie februarie ' +
  'martie aprilie iunie iulie septembrie octombrie noiembrie decembrie januar februar marz dezember januari februari ' +
  'maret agustus desember subat mayis haziran temmuz agustos eylul stycznia lutego marca kwietnia czerwca lipca sierpnia ' +
  'wrzesnia pazdziernika listopada grudnia ledna unora brezna dubna kvetna cervna cervence srpna rijna listopadu prosince ' +
  'januara februara aprila juna jula avgusta septembra oktobra novembra decembra septembar oktobar novembar decembar ' +
  'sijecnja veljace ozujka travnja svibnja lipnja srpnja kolovoza rujna studenoga studenog prosinca shkurt prill qershor ' +
  'korrik gusht shtator tetor nentor dhjetor yanvar fevral aprel iyun iyul avgust avqust sentyabr sentabr oktyabr oktabr ' +
  'noyabr dekabr marcius aprilis majus augusztus szeptember machi aprili julai agosti septemba oktoba novemba desemba ' +
  'janairu fabrairu afrilu yuni yuli satumba nuwamba disamba pebrero marso hunyo hulyo setyembre oktubre nobyembre ' +
  'disyembre augusti marts jaanuar veebruar aprill juuni juuli oktoober detsember ' +
  // today
  'hoy hoje aujourd hui bugun vandaag azi astazi dzis dzisiaj dnes avui idag ngayon hom nay ngay ' +
  // Vietnamese's little words, read a syllable at a time: "của" (of), "những" (the), "với" (with), "một" (a), "nhiều"
  // (many), "khi" (when), "được" (be), "này" (this); two headlines shared them as words of the story
  'cua nhung voi mot nhieu khi duoc ' +
  // Turkish's listings of when a match or a race is on, and on which channel
  'zaman saat kacta hangi kanalda sifresiz canli izle'
).split(' '))

/**
 * Letters that lose their marks but don't come apart in Unicode's decomposition; Hausa's hooked letters too (Nov 20,
 * 2026): "ƙasar" and "kasar", "ɗan" and "dan" are one word each, and storyWords kept only a-z, so "Ƙasar" was "asar"
 */
const LETTER_FOLDS: Record<string, string> = {
  'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'ı': 'i', 'þ': 'th', 'ħ': 'h',
  'ɓ': 'b', 'ɗ': 'd', 'ƙ': 'k', 'ƴ': 'y',
}

/**
 * Lower-case text without its accents (Nov 5, 2026): "Mišo Kovač" and "Miso Kovac", "Sécurité" and
 * "securite" are one word each. Before, the accented letters were dropped and split the words ("mi",
 * "kova"; "d", "l", "gation" for "délégation"), so the same name in two outlets' spellings never matched.
 */
export function foldAccents(text: string): string {
  // (recomposed at the end: a Korean syllable comes apart into its letters in the decomposition, Nov 18, 2026)
  return text.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/[ßæœøđðłıþħɓɗƙƴ]/g, ch => LETTER_FOLDS[ch] ?? ch).normalize('NFC')
}

/**
 * Kinds of events and their usual actors, as stemWord leaves them: two
 * headlines that share only these and a country may be two events of one war.
 * The words of a toll too (Dec 1, 2026): "Dengue death toll rises to 530 this year" shared only "death toll rises"
 * with the tolls of a tractor accident in Bajura, the Jordan church attack, Karachi's building collapse, Myanmar's
 * airstrikes and a clash in Shariatpur, and the six events' reports were one story (Nov 26-30, 2026).
 */
const EVENT_WORDS = new Set([
  'attack', 'kill', 'strik', 'struck', 'protes', 'dead', 'death', 'die', 'died', 'injur', 'wound', 'war', 'clash',
  'fight', 'bomb', 'missil', 'dron', 'shoot', 'shot', 'shell', 'raid', 'explos', 'blast', 'crash', 'fir', 'flood',
  'storm', 'earthq', 'quak', 'arrest', 'detain', 'detent', 'polic', 'milita', 'troop', 'forc', 'soldi', 'civili',
  'lead', 'govern', 'presid', 'minist', 'peopl', 'russia', 'countr', 'nation', 'state',
  // a toll (casualties, fatalities) and how it moves: rises, risen, rose, climbs, reaches, jumps, soars, mounts,
  // surges, raises, increases, surpasses, exceeds
  'toll', 'casual', 'fatali', 'ris', 'risen', 'ros', 'climb', 'reach', 'jump', 'soar', 'mount', 'surg', 'rais',
  'increa', 'surpas', 'exceed',
])

/**
 * Ordinals, marked "%3": "Kenya confirms second Ebola case" and "... third
 * Ebola case" are two occurrences, not one story told twice (Oct 16, 2026).
 */
const ORDINAL_WORDS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
}

/** A shared word that singles out a story: a name, a thing, a count of 3 or more; not a country, a date, an ordinal or a kind of event */
/** The number a count word stands for ("#12": 12; "#3000000*", the whole part of "3.5 ملايين" in millions: 3,000,000) */
function countOf(word: string): number {
  return Number(word.endsWith(FIGURE_TWIN) ? word.slice(1, -1) : word.slice(1))
}

function isParticular(word: string): boolean {
  if (word.startsWith('@') || word.startsWith('~') || word.startsWith('%')) return false
  // (a decimal, "#3.5", is as particular as a big count: a figure, not "two killed"; "#3000000*" counts as its number: FIGURE_TWIN)
  if (word.startsWith('#')) { const n = countOf(word); return n >= 3 || (Number.isFinite(n) && !Number.isInteger(n)) }
  return !EVENT_WORDS.has(word)
}

/**
 * Dates in a headline, each as one word, "~10-15" (month-day, or as written
 * for 10/15/2026). Daily features carry the day's date in their headlines
 * ("Pix of the Day, 15 October, 2026", "Daily Cartoon, October 15, 2026",
 * "Morning Digest: October 15, 2026"), and its day and year counted as two
 * shared counts, which single out a story: photo galleries, cartoons, digests
 * and Wordle hints turned verified together (10 of the 30 "different event"
 * cross-check verdicts read on Oct 15, 2026). A date still counts as one
 * shared word, never as what singles a story out.
 */
const MONTH_NUMBER: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
const MONTH_NAME = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])\\.?'
const YEAR_AFTER = '(?:,?\\s*(?:19|20)\\d{2}(?!\\d))?'
const monthNumber = (name: string) => /^\d+$/.test(name) ? Number(name) : MONTH_NUMBER[name.slice(0, 3).toLowerCase()]
/** Each form of date and the word it becomes (g: the match, then its groups) */
const DATE_FORMS: Array<{ re: RegExp; word: (g: string[]) => string }> = [
  // 15 October, 2026 · 14th October 2026 · 15 Oct
  { re: new RegExp(`(?<![\\d.,/])\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_NAME}${YEAR_AFTER}`, 'gi'), word: g => `~${monthNumber(g[2]!)}-${Number(g[1])}` },
  // October 15, 2026 · October 15th · Sept. 17
  { re: new RegExp(`\\b${MONTH_NAME}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d.,]\\d)\\b${YEAR_AFTER}`, 'gi'), word: g => `~${monthNumber(g[1]!)}-${Number(g[2])}` },
  // October 2026
  { re: new RegExp(`\\b${MONTH_NAME},?\\s+((?:19|20)\\d{2})(?!\\d)`, 'gi'), word: g => `~${monthNumber(g[1]!)}/${g[2]}` },
  // 2026-10-15
  { re: /\b(?:19|20)\d{2}-(\d{1,2})-(\d{1,2})\b/g, word: g => `~${Number(g[1])}-${Number(g[2])}` },
  // 10/15/2026 · 15.10.2026: month first when the order shows (Nov 20, 2026: "15.10.2026" is "15 October"), else as written
  { re: /\b(\d{1,2})[/.](\d{1,2})[/.](?:(?:19|20)\d{2}|\d{2})\b/g, word: g => numericDate(Number(g[1]), Number(g[2])) || `~${Number(g[1])}-${Number(g[2])}` },
]

/**
 * Dates in the reader's other languages (Nov 20, 2026), on a headline as foldAccents leaves it. takeDates reads
 * English month names only, so "viernes 20 de noviembre", "dal 20 al 22 novembre", "Vendredi 20 Novembre 2026",
 * "20 Kasım", "20 نوفمبر 2026", "20 ноября", "20-11-2026", "hôm nay 20/11", "11月20日" and "20 नवंबर" left a day and a
 * year as two shared counts and the month and weekday as two shared words: of the 30 "different event" cross-check
 * verdicts on the morning of Nov 20, a third were two headlines that shared little but the date ("Precio del dólar en
 * República Dominicana hoy, viernes 20 de noviembre" and "Dólar blue hoy: a cuánto opera este viernes 20 de
 * noviembre"). Each now becomes one date word, as an English one does. The month only next to a day: "Marco", "Mars"
 * and "Kasım" are names too. Iran's and Afghanistan's solar months are their own ("~sh8-29": 29 Aban); a day alone,
 * after a weekday ("viernes 20", "nesta sexta-feira (20)") or as Japanese and Chinese write it ("20日"), is "~d20".
 * Not the months that are other words of their scripts once foldAccents has dropped the vowel signs (June in Hindi,
 * Bengali and Kannada is "जन", "জন", "ಜನ": people), nor Lithuanian's month-then-day.
 */
const FOREIGN_MONTHS: Array<[number, string]> = [
  [1, 'enero|janeiro|gennaio|janvier|ianuarie|gener|januar|januari|januara|ocak|stycznia|sijecnja|janar|jaanuar|janvari|ledna|tammikuuta|yanvar|janairu|' +
    'января|січня|јануара|јануар|януари|јануари|қаңтар|يناير|كانون الثاني|ژانویه|جنوری|Ιανουαρίου|जनवरी|जानेवारी|জানুয়ারি|ஜனவரி|జనవరి|ಜನವರಿ|ജനുവരി|જાન્યુઆરી|มกราคม'],
  [2, 'febrero|fevereiro|febbraio|fevrier|februarie|februar|februari|februara|febrer|subat|lutego|veljace|shkurt|veebruar|unora|helmikuuta|fevral|fabrairu|pebrero|' +
    'февраля|лютого|фебруара|фебруар|февруари|ақпан|فبراير|شباط|فوریه|فروری|Φεβρουαρίου|फरवरी|फ़रवरी|फेब्रुवारी|फेब्रुअरी|ফেব্রুয়ারি|பிப்ரவரி|ఫిబ్రవరి|ಫೆಬ್ರವರಿ|ഫെബ്രുവരി|ફેબ્રુઆરી|กุมภาพันธ์'],
  [3, 'marzo|marco|mars|martie|maart|marz|maret|marta|mart|marca|ozujka|marts|marec|brezna|maaliskuuta|machi|maris|marso|marcius|' +
    'марта|березня|март|наурыз|مارس|اذار|آذار|مارچ|Μαρτίου|मार्च|মার্চ|மார்ச்|మార్చి|ಮಾರ್ಚ್|മാർച്ച്|માર્ચ|มีนาคม'],
  [4, 'abril|aprile|avril|aprilie|april|aprila|nisan|kwietnia|travnja|prill|aprill|dubna|huhtikuuta|aprili|afrilu|aprel|aprilis|' +
    'апреля|квітня|априла|април|сәуір|ابريل|أبريل|نيسان|آوریل|اپریل|Απριλίου|अप्रैल|एप्रिल|अप्रिल|এপ্রিল|ஏப்ரல்|ఏప్రిల్|ಏಪ್ರಿಲ್|ഏപ്രിൽ|એપ્રિલ|เมษายน'],
  [5, 'mayo|maio|maggio|mai|mei|maja|maj|mayis|svibnja|maig|kvetna|toukokuuta|mayu|maija|majus|' +
    'мая|травня|маја|мај|май|мамыр|مايو|ايار|أيار|مئی|Μαΐου|मई|พฤษภาคม'],
  [6, 'junio|junho|giugno|juin|iunie|juni|juna|haziran|czerwca|lipnja|qershor|juny|juuni|junija|cervna|kesakuuta|yuni|iyun|hunyo|junius|' +
    'июня|червня|јуна|јун|юни|јуни|маусым|يونيو|حزيران|ژوئن|جون|Ιουνίου|มิถุนายน'],
  [7, 'julio|julho|luglio|juillet|iulie|juli|jula|temmuz|lipca|srpnja|korrik|juliol|juuli|julija|cervence|heinakuuta|yuli|iyul|hulyo|julai|julius|' +
    'июля|липня|јула|јул|юли|јули|шілде|يوليو|تموز|ژوئیه|جولائی|Ιουλίου|जुलाई|জুলাই|ஜூலை|జూలై|ಜುಲೈ|ജൂലൈ|જુલાઈ|กรกฎาคม'],
  [8, 'agosto|aout|august|augustus|agustus|avgusta|augusta|agustos|sierpnia|kolovoza|gusht|augusti|agost|srpna|elokuuta|agusta|avqust|agosti|ogos|augusztus|avgust|' +
    'августа|серпня|августа|август|тамыз|اغسطس|أغسطس|آب|اوت|اگست|Αυγούστου|अगस्त|ऑगस्ट|अगस्ट|আগস্ট|ஆகஸ்ட்|ఆగస్టు|ಆಗಸ್ಟ್|ഓഗസ്റ്റ്|ઓગસ્ટ|สิงหาคม'],
  [9, 'septiembre|setembro|settembre|septembre|septembrie|september|septembra|eylul|wrzesnia|rujna|shtator|zari|syyskuuta|satumba|sentyabr|sentabr|septemba|setyembre|septembri|szeptember|setembre|septembar|' +
    'сентября|вересня|септембра|септембар|септември|қыркүйек|سبتمبر|ايلول|أيلول|سپتامبر|ستمبر|Σεπτεμβρίου|सितंबर|सितम्बर|सप्टेंबर|सेप्टेम्बर|সেপ্টেম্বর|செப்டம்பர்|సెప్టెంబర్|ಸೆಪ್ಟೆಂಬರ್|സെപ്റ്റംബർ|સપ્ટેમ્બર|กันยายน'],
  [10, 'octubre|outubro|ottobre|octobre|octombrie|oktober|oktobra|ekim|pazdziernika|tetor|oktoober|rijna|lokakuuta|oktyabr|oktabr|oktoba|oktubre|oktobri|oktobar|' +
    'октября|жовтня|октобра|октобар|октомври|қазан|اكتوبر|أكتوبر|تشرين الاول|تشرين الأول|اکتبر|اکتوبر|Οκτωβρίου|अक्टूबर|अक्तूबर|ऑक्टोबर|अक्टोबर|অক্টোবর|அக்டோபர்|అక్టోబర్|ಅಕ್ಟೋಬರ್|ഒക്ടോബർ|ઓક્ટોબર|ตุลาคม'],
  [11, 'noviembre|novembro|novembre|noiembrie|november|novembra|kasim|listopada|studenoga|studenog|nentor|listopadu|marraskuuta|nuwamba|noyabr|novemba|nobyembre|novembri|novembar|' +
    'ноября|листопада|новембра|новембар|ноември|қараша|نوفمبر|تشرين الثاني|نوامبر|نومبر|Νοεμβρίου|नवंबर|नवम्बर|नोव्हेंबर|नोभेम्बर|নভেম্বর|நவம்பர்|నవంబర్|ನವೆಂಬರ್|നവംബർ|નવેમ્બર|พฤศจิกายน'],
  [12, 'diciembre|dezembro|dicembre|decembre|decembrie|dezember|december|desember|decembra|aralik|grudnia|prosinca|dhjetor|detsember|prosince|joulukuuta|disamba|dekabr|desemba|disyembre|decembri|decembar|desembre|disember|' +
    'декабря|грудня|децембра|децембар|декември|желтоқсан|ديسمبر|كانون الاول|كانون الأول|دسامبر|دسمبر|Δεκεμβρίου|दिसंबर|दिसम्बर|डिसेंबर|डिसेम्बर|ডিসেম্বর|டிசம்பர்|డిసెంబర్|ಡಿಸೆಂಬರ್|ഡിസംബർ|ડિસેમ્બર|ธันวาคม'],
  // Iran's solar months, then Afghanistan's
  [101, 'فروردین|حمل'], [102, 'اردیبهشت|ثور'], [103, 'خرداد|جوزا'], [104, 'تیر|سرطان'], [105, 'مرداد|اسد'], [106, 'شهریور|سنبله'],
  [107, 'مهر|میزان'], [108, 'آبان|عقرب'], [109, 'آذر|قوس'], [110, 'دی|جدی'], [111, 'بهمن|دلو'], [112, 'اسفند|حوت'],
]
const FOREIGN_MONTH_NUMBER = new Map<string, number>()
const INDIC_LETTER = /[\p{scx=Devanagari}\p{scx=Bengali}\p{scx=Gujarati}\p{scx=Tamil}\p{scx=Telugu}\p{scx=Kannada}\p{scx=Malayalam}]/u
for (const [n, names] of FOREIGN_MONTHS) {
  for (const name of names.split('|')) {
    const folded = foldAccents(name)
    // (not a name of the Indian scripts that is two letters once folded: "ஜூலை", July, is "ஜல", and "జల" is water)
    if (Array.from(folded).length < (INDIC_LETTER.test(folded) && folded !== 'मई' ? 3 : 2)) continue
    if (!FOREIGN_MONTH_NUMBER.has(folded)) FOREIGN_MONTH_NUMBER.set(folded, n)
  }
}
const FOREIGN_MONTH = `(${[...FOREIGN_MONTH_NUMBER.keys()].sort((a, b) => b.length - a.length).map(m => m.replace(/ /g, '\\s+')).join('|')})`
/** The first word of each month's name, to see quickly whether a headline may have one */
const FOREIGN_MONTH_FIRST = new Set([...FOREIGN_MONTH_NUMBER.keys()].map(m => m.split(' ')[0]!))
// (word edges for every script: \b sees no letter in Arabic or Cyrillic)
const FB = '(?<![\\p{L}\\p{N}])'
const FE = '(?![\\p{L}\\p{N}])'
// (the year after a date: ours, Iran's and Afghanistan's 14xx, Thailand's 25xx)
const FOREIGN_YEAR = '(?:,?\\s+(?:de\\s+|del\\s+)?(?:(?:19|20|14|25)\\d{2}))?'
const FOREIGN_DAY_OF = '(?:\\.?\\s+|-)(?:(?:de|di|ga)\\s+|d[\'’]\\s*)?'
const foreignMonth = (name: string) => FOREIGN_MONTH_NUMBER.get(name.replace(/\s+/g, ' ')) ?? 0
/** A month and day's word: "~11-20", or "~sh8-29" for a solar month; none for a day no month has */
const monthDay = (month: number, day: number): string =>
  !month || day < 1 || day > 31 ? '' : month > 100 ? `~sh${month - 100}-${day}` : `~${month}-${day}`
/**
 * The word for a date in numbers: month first when the order shows (one of the two is over 12: "20/11" and "11/20" are
 * both "~11-20"), else as written ("05/06")
 */
export function numericDate(first: number, second: number): string {
  if (first < 1 || second < 1 || first > 31 || second > 31 || (first > 12 && second > 12)) return ''
  return first > 12 ? `~${second}-${first}` : `~${first}-${second}`
}
/** A weekday the day's number follows without its month: "viernes 20", "sexta-feira (20)", "vendredi 20" */
const WEEKDAY_BEFORE_DAY = '(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|lundi|mardi|mercredi|jeudi|vendredi|samedi|' +
  'dimanche|lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica|dilluns|dimarts|dimecres|dijous|divendres|dissabte|' +
  'diumenge|luni|marti|miercuri|joi|vineri|sambata|duminica|(?:segunda|terca|quarta|quinta|sexta)-feira)'
const FOREIGN_DATE_FORMS: Array<{ re: RegExp; word: (g: string[]) => string }> = [
  // "dal 20 al 22 novembre", "del 20 al 22 de noviembre", "20-22 novembre", "vom 20. bis 22. November": the first day
  { re: new RegExp(`${FB}(\\d{1,2})\\.?\\s*(?:al|a|au|bis|-|–|y|e|et|i|ve|do)\\s*\\d{1,2}${FOREIGN_DAY_OF}${FOREIGN_MONTH}${FE}${FOREIGN_YEAR}`, 'gu'), word: g => monthDay(foreignMonth(g[2]!), Number(g[1])) },
  // "20 de noviembre de 2026", "20 novembre 2026", "20. November", "20 Kasım", "20 نوفمبر 2026", "20 ноября", "20-noyabr"
  { re: new RegExp(`${FB}(\\d{1,2})${FOREIGN_DAY_OF}${FOREIGN_MONTH}${FE}${FOREIGN_YEAR}`, 'gu'), word: g => monthDay(foreignMonth(g[2]!), Number(g[1])) },
  // "október 20.", "2026. szeptember 20-án" (Hungarian), "Nobyembre 20, 2026" (Tagalog): the month first, and the day
  // ending a phrase (not "mayo 15 personas", a count)
  { re: new RegExp(`${FB}(?:(?:19|20)\\d{2}\\.?\\s+)?${FOREIGN_MONTH}\\s+(\\d{1,2})\\.?(?:-[a-z]{1,4})?(?:,?\\s+(?:19|20)\\d{2})?${FE}(?=\\s*(?:[,.:;!?)\\]–—|-]|$))`, 'gu'), word: g => monthDay(foreignMonth(g[1]!), Number(g[2])) },
  // "ngày 20 tháng 11" (Vietnamese)
  { re: new RegExp(`${FB}(\\d{1,2})\\s+thang\\s+(\\d{1,2})${FE}(?:\\s+nam\\s+(?:19|20)\\d{2})?`, 'gu'), word: g => monthDay(Number(g[2]), Number(g[1])) },
  // "2026年11月20日", "11月20日" (Chinese, Japanese), "11월 20일" (Korean)
  { re: /(?<!\d)(?:(?:19|20)\d{2}\s*[年년]\s*)?(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일号號]/gu, word: g => (Number(g[1]) <= 12 ? monthDay(Number(g[1]), Number(g[2])) : '') },
  // "20日" (Japanese, Chinese: on the 20th; not "日本", Japan, nor "20日間", 20 days)
  { re: /(?<!\d)(\d{1,2})日(?![本間间])/gu, word: g => (Number(g[1]) >= 1 && Number(g[1]) <= 31 ? `~d${Number(g[1])}` : '') },
  // "nesta sexta-feira (20)", "el próximo viernes 20", "vendredi 20," and Brazil's "nesta sexta (20)": the day in brackets
  // or ending a phrase (not "el martes 3 muertos", a toll)
  { re: new RegExp(`${FB}${WEEKDAY_BEFORE_DAY}(?:,\\s*|\\s+)(?:\\(\\s*(\\d{1,2})\\s*\\)|(\\d{1,2})${FE}(?=\\s*(?:[,.:;!?)\\]–—|-]|$)))`, 'gu'), word: g => { const day = Number(g[1] || g[2]); return day >= 1 && day <= 31 ? `~d${day}` : '' } },
  { re: new RegExp(`${FB}(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)\\s*\\(\\s*(\\d{1,2})\\s*\\)`, 'gu'), word: g => (Number(g[1]) >= 1 && Number(g[1]) <= 31 ? `~d${Number(g[1])}` : '') },
  // "20-11-2026"
  { re: /(?<![\d-])(\d{1,2})-(\d{1,2})-(?:19|20)\d{2}(?![\d-])/g, word: g => numericDate(Number(g[1]), Number(g[2])) },
  // "20/11" without a year (Vietnamese and others write today's date so); not "20.11", a decimal
  { re: /(?<![\d/.,])(\d{1,2})\/(\d{1,2})(?![\d/.,]?\d)/g, word: g => numericDate(Number(g[1]), Number(g[2])) },
]

const WEEKDAY_WORD = new RegExp(`${FB}${WEEKDAY_BEFORE_DAY}${FE}`, 'u')
/** Whether a folded headline may have a date in another language: a digit, and a month's name or a date's marks */
function mayHaveForeignDate(folded: string): boolean {
  if (!/\d/.test(folded)) return false
  if (/\d\s*(?:thang|[月월日])|\d[-/]\d|\d\s*\)/.test(folded) || WEEKDAY_WORD.test(folded)) return true
  for (const token of folded.split(/[^\p{L}]+/u)) if (token && FOREIGN_MONTH_FIRST.has(token)) return true
  return false
}

/** A folded headline without its dates in the other languages, and the dates as words ("~11-20") */
export function takeForeignDates(folded: string): { text: string; dates: string[] } {
  const dates: string[] = []
  if (!mayHaveForeignDate(folded)) return { text: folded, dates }
  let text = folded
  for (const { re, word } of FOREIGN_DATE_FORMS) {
    text = text.replace(re, (...args: unknown[]) => {
      const g = args.slice(0, -2).map(a => String(a ?? ''))
      const date = word(g)
      if (!date) return g[0]!
      dates.push(date)
      return ' '
    })
  }
  return { text, dates }
}

/** A headline without its dates, and the dates as words ("~10-15") */
export function takeDates(title: string): { text: string; dates: string[] } {
  const dates: string[] = []
  let text = title
  for (const { re, word } of DATE_FORMS) {
    text = text.replace(re, (...args: unknown[]) => {
      // (the match and its groups; then the offset and the whole string)
      const g = args.slice(0, -2).map(a => String(a ?? ''))
      // "Protesters march 3 miles", "prices may 2x": in lower case these are verbs, not months
      if (/\b(?:march|may)\b/.test(g[0]!)) return g[0]!
      dates.push(word(g))
      return ' '
    })
  }
  return { text, dates }
}

/** Endings dropped so a word's forms compare equal, tried in order (one per word) */
const ENDINGS = ['ings', 'ing', 'ied', 'ies', 'ers', 'ed', 'es', 'er', 's', 'e', 'y']

/** One form for a word's variants: "attacks"/"attacked" → "attack", "injuries"/"injured" → "injur" */
export function stemWord(word: string): string {
  let w = word
  for (const end of ENDINGS) {
    if (w.endsWith(end) && w.length - end.length >= 3) { w = w.slice(0, -end.length); break }
  }
  // "Arabian"/"Arabia", "Ukrainian"/"Ukraine": the first six letters carry the word
  return w.slice(0, 6)
}

/**
 * Things many unrelated events happen to or in, as stemWord leaves them: like a toll, they single out no story
 * (see isSameStory). Defined after ENDINGS, which stemWord reads.
 */
const COMMON_THINGS = new Set([
  'helicopter', 'chopper', 'plane', 'airplane', 'aircraft', 'jet', 'airliner', 'flight', 'train', 'bus', 'minibus',
  'coach', 'boat', 'ship', 'ferry', 'vessel', 'tanker', 'truck', 'lorry', 'car', 'vehicle', 'motorcycle', 'pilot',
  'crew', 'passenger', 'building', 'bridge', 'mine', 'school', 'hospital', 'market', 'hotel', 'church', 'mosque',
  'temple', 'road', 'highway', 'station', 'airport', 'factory', 'plant', 'warehouse', 'tower', 'dam', 'house',
  'home', 'village',
].map(stemWord))

// ── Headlines in Arabic and Cyrillic letters (Nov 6, 2026; Devon: "proceed") ────────────────────────────────
// Until now storyWords read Latin letters only, so two Arabic or Russian headlines of one story had no words in
// common and an outlet in those scripts could never verify a story (Jordan's, Syria's and Bahrain's Arabic press,
// Kyrgyzstan's and Mongolia's Cyrillic press). Each script gets the same treatment as Latin words: its little words
// left out, one form for a word's variants, its countries marked "@JO", and its kinds of events and common things
// known, so they don't single out a story on their own. Latin headlines read exactly as before.

/** Arabic-Indic digits (٠١٢ and ۰۱۲) as 0-9, so a toll counts in either script */
export function westernDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) & 0xf))
    // and the Indian scripts' (Nov 19, 2026): each block's zero is at ..66 or ..E6, so (code - 6) & 15 is the digit
    .replace(/[\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F]/g,
      d => String((d.charCodeAt(0) - 6) & 0xf))
}

/**
 * One spelling of an Arabic word, after foldAccents (which drops the vowel marks and hamzas): no tatweel, ى as ي, ة as ه;
 * and Urdu's and Persian's own letters as Arabic's (Nov 18, 2026): ی as ي, ک as ك, ہ and ۀ as ه ("ایران" is "إيران")
 */
function arabicLetters(word: string): string {
  return word.replace(/ـ/g, '').replace(/[ىی]/g, 'ي').replace(/ة/g, 'ه').replace(/ک/g, 'ك').replace(/[ہۀ]/g, 'ه')
}

/** The article and the little words joined to it: "والحكومه", "بالعاصمه" and "للرئيس" are "حكومه", "عاصمه" and "رئيس" */
const ARABIC_ARTICLES = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال']
export function arabicBase(word: string): string {
  let w = arabicLetters(word)
  for (const a of ARABIC_ARTICLES) if (w.startsWith(a) && w.length - a.length >= 2) { w = w.slice(a.length); break }
  // and "و" (and) or "ب" (in, by) joined to the word: "وزيارة" and "بحادث" are "زياره" and "حادث" (4 letters left: "وزير" stays)
  if ((w.startsWith('و') || w.startsWith('ب')) && w.length >= 5) w = w.slice(1)
  return w
}

/** One form for an Arabic word's variants: the article, then one plural, dual or feminine ending, leaving 3 letters */
const ARABIC_ENDINGS = ['ات', 'ون', 'ين', 'ان', 'يه', 'ه']
export function arabicStem(word: string): string {
  const w = arabicBase(word)
  for (const end of ARABIC_ENDINGS) if (w.endsWith(end) && w.length - end.length >= 3) return w.slice(0, -end.length)
  return w
}

/**
 * One form for a Russian, Kyrgyz or Mongolian word's variants: one case ending (the longest that leaves 3 letters),
 * then the first six letters, as for Latin words ("президента" and "президент" are "презид", "Москве" and
 * "Москва" "москв"). foldAccents has made й и and ё е.
 */
const CYRILLIC_ENDINGS = ['ями', 'ами', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ах', 'ях', 'ам', 'ям', 'ов', 'ев', 'ом', 'ем',
  'ым', 'ои', 'еи', 'ыи', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ую', 'юю', 'а', 'я', 'ы', 'и', 'у', 'ю', 'е', 'о', 'ь']
export function cyrillicStem(word: string, agglutinative = false): string {
  let w = word
  for (const end of agglutinative ? STEPPE_ENDINGS : CYRILLIC_ENDINGS) {
    if (w.endsWith(end) && w.length - end.length >= 3) { w = w.slice(0, -end.length); break }
  }
  return w.slice(0, 6)
}

/**
 * Kyrgyz and Mongolian add their case and plural endings to the word ("Японд", to Japan; "Улсын", of the state):
 * a headline with ө, ү or ң, letters Russian doesn't use, has its words' endings taken off from these instead,
 * the longest first ("Японд" is "япон", "улсад" "улс", "төрийн" "төр")
 */
const STEPPE_ENDINGS = [
  // mn
  'нүүд', 'нууд', 'чууд', 'үүд', 'ууд', 'аас', 'ээс', 'оос', 'өөс', 'тай', 'тэй', 'той', 'руу', 'рүү', 'аар', 'ээр', 'оор', 'өөр',
  'иин', 'нии', 'ыг', 'иг', 'ын', 'ад', 'эд', 'од', 'өд',
  // ky
  'дын', 'дин', 'дун', 'дүн', 'тын', 'тин', 'тун', 'түн', 'нын', 'нин', 'нун', 'нүн', 'дан', 'ден', 'дон', 'дөн', 'тан', 'тен',
  'тон', 'төн', 'лар', 'лер', 'лор', 'лөр', 'дар', 'дер', 'дор', 'дөр', 'тар', 'тер', 'тор', 'төр', 'га', 'ге', 'го', 'гө', 'ка',
  'ке', 'ко', 'кө', 'да', 'де', 'до', 'дө', 'та', 'те', 'то', 'тө', 'ды', 'ди', 'ду', 'дү', 'ты', 'ти', 'ту', 'тү', 'ны', 'ни',
  'ну', 'нү', 'сы', 'си', 'су', 'сү',
  // kk (Nov 19, 2026): "Астанадағы" (in Astana's), "Қазақстанның" (Kazakhstan's), "Ресеймен" (with Russia)
  'ндағы', 'ндегі', 'дағы', 'дегі', 'тағы', 'тегі', 'ның', 'нің', 'дың', 'дің', 'тың', 'тің', 'нан', 'нен', 'мен', 'бен', 'пен',
  'ға', 'қа', 'на', 'не', 'ні', 'ді', 'ті',
  // mn, one letter
  'д', 'т', 'н', 'г',
].sort((a, b) => b.length - a.length)
// Kazakh's own letters too (Nov 19, 2026): ә ғ қ ұ һ, which Kyrgyz, Mongolian and Russian don't use
const STEPPE_LETTERS = /[өүңәғқұһ]/u

/**
 * Greek and Korean (Nov 18, 2026; Devon: "we need to add more language coverage"). A Greek word, after foldAccents
 * (lower case, no accents), loses one ending, the longest that leaves 3 letters, and keeps its first six letters, as a
 * Russian one does ("κυβέρνησης" and "κυβέρνηση" are "κυβερν"). A Korean word loses the particle joined to it ("정부는",
 * "정부의" and "정부가" are "정부"), leaving 2 syllables.
 */
const GREEK_ENDINGS = ['ουσ', 'εων', 'ων', 'ου', 'οσ', 'εσ', 'ασ', 'ησ', 'οι', 'ει', 'ια', 'α', 'η', 'ο', 'ι', 'ε', 'υ']
export function greekStem(word: string): string {
  let w = word.replace(/ς/g, 'σ')
  for (const end of GREEK_ENDINGS) {
    if (w.endsWith(end) && w.length - end.length >= 3) { w = w.slice(0, -end.length); break }
  }
  return w.slice(0, 6)
}
const HANGUL_PARTICLES = ['에서는', '에서도', '에게서', '으로는', '에서', '에게', '으로', '까지', '부터', '처럼', '보다', '과의', '와의',
  '에선', '에도', '이나', '은', '는', '이', '가', '을', '를', '의', '에', '로', '와', '과', '도', '만']
export function hangulStem(word: string): string {
  for (const end of HANGUL_PARTICLES) if (word.endsWith(end) && word.length - end.length >= 2) return word.slice(0, -end.length)
  return word
}

// (Script_Extensions: the tatweel is a letter of Arabic and of other scripts)
const ARABIC_SCRIPT = /^\p{scx=Arabic}+$/u
const CYRILLIC_SCRIPT = /^\p{scx=Cyrillic}+$/u
const GREEK_SCRIPT = /^\p{scx=Greek}+$/u
const HANGUL_SCRIPT = /^\p{scx=Hangul}+$/u
/**
 * The Indian scripts and Ethiopic (Nov 19, 2026; Devon, 5:33 PM: "more local language coverage"). foldAccents drops
 * their vowel signs, which are marks, so a word is read as its letters without them ("हमला", "हमले", "हमलों" are all
 * "हमल"), and by its first three, as Marathi, Tamil, Telugu, Kannada and Malayalam join their endings to a word
 * ("தாக்குதலில்", in the attack, is "தாக்குதல்", the attack, with one; "भारतात", in India, "भारत"). Bengali's endings
 * are one letter without their signs ("ঢাকায়", "ঢাকার", "ঢাকাকে", "ঢাকাতে": in, of, to, at Dhaka), dropped first;
 * Amharic's little words come before the word ("በአዲስ", in Addis), dropped first, and it keeps four syllables.
 */
const INDIC_SCRIPT = /^[\p{scx=Devanagari}\p{scx=Bengali}\p{scx=Gurmukhi}\p{scx=Gujarati}\p{scx=Oriya}\p{scx=Tamil}\p{scx=Telugu}\p{scx=Kannada}\p{scx=Malayalam}\p{scx=Sinhala}\p{scx=Ethiopic}]+$/u
/** Joiners inside a word of these scripts (Malayalam's and Kannada's older spellings): no break between its letters */
const INDIC_JOINERS = /(?<=[\p{scx=Devanagari}\p{scx=Bengali}\p{scx=Gurmukhi}\p{scx=Gujarati}\p{scx=Oriya}\p{scx=Tamil}\p{scx=Telugu}\p{scx=Kannada}\p{scx=Malayalam}\p{scx=Sinhala}])[\u200c\u200d]/gu
const BENGALI_LETTERS = /^\p{scx=Bengali}+$/u
const ETHIOPIC_LETTERS = /^\p{scx=Ethiopic}+$/u
export function indicStem(word: string): string {
  let letters = Array.from(foldAccents(word))
  if (ETHIOPIC_LETTERS.test(word)) {
    if (letters.length >= 3 && /[በየለከ]/u.test(letters[0]!)) letters = letters.slice(1)
    return letters.slice(0, 4).join('')
  }
  if (BENGALI_LETTERS.test(word) && letters.length >= 3 && /[যরকত]/u.test(letters[letters.length - 1]!)) letters = letters.slice(0, -1)
  return letters.slice(0, 3).join('')
}
/**
 * Armenian (Nov 19, 2026; Devon, 8:37 PM: "cover languages where readers are"): a word, after foldAccents (lower
 * case), loses one ending of its case, plural or article, the longest that leaves 3 letters, and keeps its first six
 * letters, as a Russian one does ("Երևանում", in Yerevan, and "Երևանի", of Yerevan, are "երևան"; "ընտրությունների"
 * and "ընտրություններ" are "ընտրու"). "եւ" is written for "և" too. Not the article "ն", the last letter of many names
 * ("Երևան", "Հայաստան").
 */
const ARMENIAN_SCRIPT = /^\p{scx=Armenian}+$/u
const ARMENIAN_ENDINGS = ['ներից', 'ներով', 'ներին', 'ների', 'ները', 'ներն', 'ներ', 'երից', 'երով', 'երին', 'երի', 'երը', 'երն', 'եր',
  'ում', 'ից', 'ով', 'ին', 'ը', 'ի']
export function armenianStem(word: string): string {
  let w = foldAccents(word).replace(/եւ/g, 'և')
  for (const end of ARMENIAN_ENDINGS) {
    if (w.endsWith(end) && Array.from(w).length - Array.from(end).length >= 3) { w = w.slice(0, -end.length); break }
  }
  return Array.from(w).slice(0, 6).join('')
}
/** Armenian's little words, reporting verbs and headline labels (compared as armenianStem leaves them) */
const ARMENIAN_STOP = new Set(('և որ է են էր էին այս այդ այն մեկ մի համար հետ մասին վրա կողմից նաև իսկ բայց թե ինչ ինչպես ինչու ' +
  'երբ որտեղ այսօր երեկ տեսանյութ լուսանկար լուր լուրեր ասել հայտարարել նշել').split(/\s+/).map(armenianStem))

/**
 * Their little words, reporting verbs and headline labels (as written; compared as indicStem leaves them). Most of
 * their little words are one letter without its vowel sign ("में", "की", "से"), too short to count anyway
 */
const INDIC_STOP = new Set([
  // hi, mr (Devanagari)
  'और एक यह वह इस उस इन उन पर लिए बाद साथ तक कहा गया गई गए किया करने होने नहीं अब जब कब क्या कैसे क्यों बीच दौरान लेकर ' +
  'बताया मामले खबर न्यूज़ लाइव अपडेट वीडियो फोटो आज कल अपने उनके इसके उसके रहे रहा रही होगा होगी सकता सकती दिया दी ' +
  'आणि आहे होते केले केली झाले झाली यांनी त्यांच्या नाही तसेच म्हणजे बातमी व्हिडिओ आता',
  // bn, as
  'এবং করে থেকে জন্য নিয়ে হয়েছে দিয়ে সাথে পর আর কি এই সেই বলেন বললেন জানান খবর আজ এক একটি তার তাদের হবে হয় হলো ভিডিও ছবি',
  // ta
  'மற்றும் இந்த அந்த என்று அவர் ஒரு பற்றி குறித்து என்ன எப்படி ஏன் உள்ள இல்லை வீடியோ செய்தி இன்று நேற்று',
  // te
  'మరియు ఒక కోసం అని చెప్పారు వార్తలు ఈరోజు నేడు వీడియో ఎలా ఎందుకు ఏమి లేదు',
  // kn
  'ಮತ್ತು ಒಂದು ಈ ಆ ಎಂದು ಬಗ್ಗೆ ವಿಡಿಯೋ ಸುದ್ದಿ ಇಂದು ಹೇಗೆ ಏಕೆ ಇಲ್ಲ',
  // ml
  'ഒരു ഈ ആ എന്ന് എന്നും വീഡിയോ വാർത്ത ഇന്ന് എങ്ങനെ എന്തുകൊണ്ട് ഇല്ല',
  // gu, pa, or
  'અને એક આ તે માટે પછી સાથે વીડિયો સમાચાર આજે ਅਤੇ ਇੱਕ ਇਸ ਉਸ ਲਈ ਬਾਅਦ ਨਾਲ ਖ਼ਬਰ ਅੱਜ ଏବଂ ଏକ ଏହି ପାଇଁ ପରେ ସହ ଖବର ଆଜି',
  // am
  'እና ላይ ውስጥ ጋር ስለ ወደ ነው ናቸው ዛሬ ዜና',
].join(' ').split(/\s+/).filter(Boolean).map(indicStem).filter(w => w.length >= 2))
/**
 * Their weekdays and months (Nov 20, 2026), whole, as foldAccents leaves them: their three-letter stems are other
 * words' too ("शुक्रवार", Friday, begins as "शंकर", Shankar, does). Not March, a march too ("कैंडल मार्च"), nor June and
 * Marathi's July, people and water once folded ("जन", "জন", "जल")
 */
const INDIC_WHOLE_STOP = new Set([
  // hi, mr, ne
  'सोमवार मंगलवार मंगळवार बुधवार गुरुवार बृहस्पतिवार शुक्रवार शनिवार रविवार आइतबार सोमबार मंगलबार बुधबार बिहीबार शुक्रबार शनिबार ' +
  'जनवरी फरवरी फ़रवरी अप्रैल मई जुलाई अगस्त सितंबर सितम्बर अक्टूबर अक्तूबर नवंबर नवम्बर दिसंबर दिसम्बर जानेवारी फेब्रुवारी ' +
  'एप्रिल ऑगस्ट सप्टेंबर ऑक्टोबर नोव्हेंबर डिसेंबर फेब्रुअरी अप्रिल अगस्ट सेप्टेम्बर अक्टोबर नोभेम्बर डिसेम्बर',
  // bn
  'সোমবার মঙ্গলবার বুধবার বৃহস্পতিবার শুক্রবার শনিবার রবিবার জানুয়ারি ফেব্রুয়ারি এপ্রিল জুলাই আগস্ট সেপ্টেম্বর অক্টোবর নভেম্বর ডিসেম্বর',
  // gu
  'સોમવાર મંગળવાર બુધવાર ગુરુવાર શુક્રવાર શનિવાર રવિવાર જાન્યુઆરી ફેબ્રુઆરી એપ્રિલ જુલાઈ ઓગસ્ટ સપ્ટેમ્બર ઓક્ટોબર નવેમ્બર ડિસેમ્બર',
  // te
  'సోమవారం మంగళవారం బుధవారం గురువారం శుక్రవారం శనివారం ఆదివారం జనవరి ఫిబ్రవరి ఏప్రిల్ ఆగస్టు సెప్టెంబర్ అక్టోబర్ నవంబర్ డిసెంబర్',
  // kn
  'ಸೋಮವಾರ ಮಂಗಳವಾರ ಬುಧವಾರ ಗುರುವಾರ ಶುಕ್ರವಾರ ಶನಿವಾರ ಭಾನುವಾರ ಜನವರಿ ಫೆಬ್ರವರಿ ಏಪ್ರಿಲ್ ಆಗಸ್ಟ್ ಸೆಪ್ಟೆಂಬರ್ ಅಕ್ಟೋಬರ್ ನವೆಂಬರ್ ಡಿಸೆಂಬರ್',
  // ml
  'തിങ്കളാഴ്ച ചൊവ്വാഴ്ച ബുധനാഴ്ച വ്യാഴാഴ്ച വെള്ളിയാഴ്ച ശനിയാഴ്ച ഞായറാഴ്ച ജനുവരി ഫെബ്രുവരി ഏപ്രിൽ ഓഗസ്റ്റ് സെപ്റ്റംബർ ഒക്ടോബർ നവംബർ ഡിസംബർ',
  // ta (the weekdays whole: "வெள்ளி", Friday, is silver too)
  'திங்கள்கிழமை செவ்வாய்க்கிழமை புதன்கிழமை வியாழக்கிழமை வெள்ளிக்கிழமை சனிக்கிழமை ஞாயிற்றுக்கிழமை ஜனவரி பிப்ரவரி ஏப்ரல் ஆகஸ்ட் ' +
  'செப்டம்பர் அக்டோபர் நவம்பர் டிசம்பர்',
].join(' ').split(/\s+/).filter(Boolean).map(w => foldAccents(w)))
/** A word's form in its script, as storyWords compares them (and the stop lists below are built) */
function otherScriptStem(word: string): string {
  const w = foldAccents(word)
  return ARABIC_SCRIPT.test(w) ? arabicStem(w) : GREEK_SCRIPT.test(w) ? greekStem(w) : HANGUL_SCRIPT.test(w) ? hangulStem(w)
    : cyrillicStem(w, STEPPE_LETTERS.test(w))
}
const stemsOf = (list: string) => new Set(list.split(/\s+/).filter(Boolean).map(otherScriptStem))

/** The little words, reporting verbs and headline labels of Arabic, Russian, Kyrgyz and Mongolian (as written; compared folded) */
const OTHER_SCRIPT_STOP = new Set([
  // ar
  'في من الى إلى على عن مع بعد قبل خلال حول ضد بين تحت فوق منذ حتى او أو ثم قد لم لن لا ما ان أن إن هذا هذه ذلك تلك التي الذي ' +
  'الذين هو هي هم كان كانت يكون كما اي أي كل عند لدى غير اكثر أكثر اول أول جديد جديدة يوم اليوم امس أمس عاجل فيديو صور ' +
  'بالصور بالفيديو شاهد تقرير قال قالت يقول تقول أكد اكد أكدت أعلن اعلن أعلنت مصدر مصادر نحو وسط إثر اثر عبر لدى',
  // ru
  'и в во на с со по для не что из к ко о об от за у до как это а но его ее её их при после над под без между уже также или ' +
  'ли же бы чем то все всё был была были будет быть может могут год года году заявил заявила заявили сообщил сообщила ' +
  'сообщили сегодня вчера новости видео фото срочно стало известно более около против через',
  // ky
  'жана менен үчүн боюнча деп бул ал да дагы анын алар болуп керек тууралуу кийин чейин',
  // mn
  'ба болон нь юм энэ тэр байна гэж гэв хийх тухай дээр үед шинэ өнөөдөр',
  // fa (Nov 18, 2026)
  'از به در با که این آن را و برای تا بر یک هم می شود شد شده است بود خود های ها ای پس پیش روی درباره علیه بین اما یا نیز همه ' +
  'چه چرا ویدیو گزارش گفت گفته کرد کند کرده دارد امروز دیروز جدید شوند کنند دهد',
  // ur
  'کا کی کے میں نے سے کو پر اور ہے ہیں تھا تھی تھے یہ وہ ایک بھی لیے لئے گیا گئی گئے کر کہ ہو ہوں جو کیا کریں کرنے والے والی بعد ' +
  'پہلے ساتھ خلاف تک اب نہیں ویڈیو رپورٹ کہا بتایا آج نیا نئی',
  // el
  'και να το τα η ο οι του της των στο στη στην στον στις στους στα σε με για από που θα δεν μια ένα ενός μιας ως κατά μετά ' +
  'πριν προς χωρίς όταν αλλά ή είναι ήταν έχει έχουν νέο νέα νέος βίντεο φωτογραφίες σήμερα χθες λέει είπε δήλωσε τι πώς ' +
  'γιατί όλα πιο τον την τη τις τους αυτό αυτή μέσα πάνω κάτω',
  // ko
  '대해 관련 위해 따라 통해 대한 및 또 더 수 것 중 전 후 오늘 어제 속보 단독 종합 영상 사진 포토 기자 밝혀 말했다 했다 한다 ' +
  '했다고 한다고 있다 없다 된다 됐다 위한 이번 올해 내년 지난',
  // ko (Nov 20, 2026): weekdays, and tomorrow
  '월요일 화요일 수요일 목요일 금요일 토요일 일요일 내일',
].join(' ').split(/\s+/).filter(Boolean).flatMap(w => [foldAccents(w), otherScriptStem(w)]))

/**
 * Weekdays and months (Nov 20, 2026; a date is one word: takeForeignDates) of Arabic, Persian, Urdu, Russian, Ukrainian,
 * Serbian, Bulgarian, Macedonian, Kazakh and Greek, and Arabic's market words ("أكبر انخفاض أسبوعي منذ مارس", the
 * biggest weekly drop since March, of shares and of gold), whole as foldAccents leaves them: their stems are other words'
 * too ("الجمعة", Friday, is "جمع" as "جمعية", an association, is; "четверг", Thursday, begins as "четвертьфинал"). Not
 * "الاثنين", Monday, which is also "two"; Urdu's "پیر", Monday, a saint's title, and "مارچ", a march too ("آزادی مارچ");
 * "среда", Wednesday, also the environment; Kazakh's "қазан", "наурыз" and "маусым", also Kazan, the Nauryz holiday and a
 * season
 */
const OTHER_SCRIPT_WHOLE_STOP = new Set([
  // ar
  'السبت الاحد الأحد الثلاثاء الاربعاء الأربعاء الخميس الجمعة يناير فبراير مارس ابريل أبريل مايو يونيو يوليو اغسطس أغسطس ' +
  'سبتمبر اكتوبر أكتوبر نوفمبر ديسمبر اكبر أكبر اسبوعي أسبوعي',
  // fa, ur
  'شنبه یکشنبه دوشنبه چهارشنبه پنجشنبه جمعه فروردین اردیبهشت خرداد مرداد شهریور آبان بهمن اسفند ژانویه فوریه آوریل ژوئن ' +
  'ژوئیه سپتامبر اکتبر نوامبر دسامبر منگل جمعرات جمعہ ہفتہ اتوار جنوری فروری اپریل جولائی ستمبر نومبر دسمبر',
  // ru (and "в пятницу", on Friday; "в ноябре", in November)
  'понедельник вторник четверг пятница пятницу суббота субботу воскресенье января февраля марта апреля июня июля августа ' +
  'сентября октября ноября декабря январе феврале марте апреле мае июне июле августе сентябре октябре ноябре декабре',
  // uk
  'понеділок вівторок середа середу четвер пʼятниця пʼятницю ятниця ятницю субота суботу неділя неділю січня лютого ' +
  'березня квітня травня червня липня серпня вересня жовтня листопада грудня січні лютому березні квітні травні червні ' +
  'липні серпні вересні жовтні листопаді грудні',
  // sr, bg, mk
  'понедељак уторак четвртак петак субота суботу недеља недељу јануара фебруара априла јуна јула септембра октобра новембра ' +
  'децембра понеделник сряда четвъртък петък събота неделя четврток петок сабота недела януари февруари септември октомври ' +
  'ноември декември јануари февруари',
  // kk
  'дүйсенбі сейсенбі сәрсенбі бейсенбі жұма сенбі жексенбі қаңтар ақпан сәуір мамыр шілде тамыз қыркүйек қараша желтоқсан',
  // el
  'Δευτέρα Τρίτη Τετάρτη Πέμπτη Παρασκευή Σάββατο Κυριακή Ιανουαρίου Φεβρουαρίου Μαρτίου Απριλίου Μαΐου Ιουνίου Ιουλίου ' +
  'Αυγούστου Σεπτεμβρίου Οκτωβρίου Νοεμβρίου Δεκεμβρίου Ιανουάριο Φεβρουάριο Μάρτιο Απρίλιο Μάιο Ιούνιο Ιούλιο Αύγουστο ' +
  'Σεπτέμβριο Οκτώβριο Νοέμβριο Δεκέμβριο Ιανουάριος Φεβρουάριος Μάρτιος Απρίλιος Μάιος Ιούνιος Ιούλιος Αύγουστος ' +
  'Σεπτέμβριος Οκτώβριος Νοέμβριος Δεκέμβριος',
].join(' ').split(/\s+/).filter(Boolean).flatMap(w => [foldAccents(w), arabicLetters(foldAccents(w))]))

/** Kinds of events and their usual actors (see EVENT_WORDS) */
for (const stem of stemsOf(
  // ar
  'قتل مقتل قتلى هجوم هجمات قصف غارة غارات انفجار إصابة إصابات جرحى شهيد شهداء حرب اشتباكات اعتقال الشرطة الجيش قوات ' +
  'رئيس الرئيس الحكومة وزير وزارة مجلس الدولة حريق فيضانات زلزال عاصفة حادث وفاة مواطن مواطنين شخص أشخاص ' +
  // ru, ky, mn
  'убит убиты погиб погибли погибших атака атаки удар удары обстрел взрыв ранен ранены раненых война войны бой бои арест ' +
  'задержан полиция армия военные военный президент правительство министр министерство глава власти страна государство ' +
  'пожар наводнение землетрясение авария человек люди граждане өкмөт милиция кырсык өрт ерөнхийлөгч засгийн сайд цагдаа ' +
  'гал осол хүн иргэд улс ' +
  // el, ko (Nov 18, 2026)
  'νεκροί νεκρός νεκρά σκοτώθηκαν τραυματίες τραυματίστηκαν επίθεση επιθέσεις πόλεμος πολέμου σεισμός φωτιά πυρκαγιά ' +
  'αστυνομία στρατός κυβέρνηση πρωθυπουργός πρόεδρος υπουργός υπουργείο έκρηξη σύλληψη συνελήφθη τροχαίο ' +
  '사망 숨져 부상 공격 전쟁 지진 화재 경찰 군 정부 대통령 총리 장관 사고 폭발 체포 시위 국민',
)) EVENT_WORDS.add(stem)

/** Numbers in words, as their stems: "ثلاثة" and "три" are #3, like "three" */
const OTHER_SCRIPT_COUNTS = new Map<string, number>(([
  [1, 'واحد один одна одного'], [2, 'اثنان اثنين اثنتان два две двое двух'], [3, 'ثلاث ثلاثة три трое трех'],
  [4, 'أربع أربعة четыре четырех'], [5, 'خمس خمسة пять пяти'], [6, 'ستة шесть шести'], [7, 'سبع سبعة семь семи'],
  [8, 'ثماني ثمانية восемь восьми'], [9, 'تسع تسعة девять девяти'], [10, 'عشر عشرة десять десяти'],
  [1, 'ένας μία ένα'], [2, 'δύο'], [3, 'τρεις τρία'], [4, 'τέσσερις τέσσερα'], [5, 'πέντε'], [6, 'έξι'], [7, 'επτά εφτά'],
  [8, 'οκτώ οχτώ'], [9, 'εννέα'], [10, 'δέκα'],
] as Array<[number, string]>).flatMap(([n, names]) => names.split(' ').map(w => [otherScriptStem(w), n] as [string, number])))

/** Things many unrelated events happen to or in (see COMMON_THINGS) */
for (const stem of stemsOf(
  'طائرة مروحية قطار حافلة سفينة قارب شاحنة سيارة مستشفى مدرسة سوق مسجد كنيسة جسر مبنى منزل فندق مطار ' +
  'самолет вертолет поезд автобус судно корабль лодка грузовик автомобиль машина больница школа рынок мечеть церковь мост ' +
  'здание дом гостиница отель аэропорт ' +
  'αεροπλάνο ελικόπτερο τρένο λεωφορείο πλοίο σκάφος φορτηγό αυτοκίνητο νοσοκομείο σχολείο αεροδρόμιο ' +
  '비행기 헬기 열차 버스 선박 트럭 차량 병원 학교 공항 건물',
)) COMMON_THINGS.add(stem)

/**
 * Countries named in Arabic, Russian, Kyrgyz or Mongolian (their names, peoples and capitals): an Arabic word by its
 * form without the article (its endings stay: "حلبة", an arena, is not Aleppo, nor "عدنان" Aden), a Cyrillic word by its stem
 */
const OTHER_SCRIPT_COUNTRIES = new Map<string, string>(([
  ['JO', 'الأردن أردني الأردنية الأردنيين الأردنيون إربد العقبة'],
  ['SY', 'سوريا سورية سوري السورية السوريين السوريون دمشق حلب حمص إدلب درعا اللاذقية السويداء الحسكة'],
  ['BH', 'البحرين بحريني البحرينية البحرينيين البحرينيون المنامة المحرق'],
  ['LB', 'لبنان لبناني اللبنانية اللبنانيين اللبنانيون بيروت'],
  ['IQ', 'العراق عراقي العراقية بغداد البصرة الموصل أربيل'], ['EG', 'مصر مصري المصرية القاهرة'],
  ['SA', 'السعودية سعودي الرياض جدة مكة'], ['IR', 'إيران إيراني الإيرانية طهران'],
  ['IL', 'إسرائيل إسرائيلي الإسرائيلية الإسرائيليين الإسرائيليون'],
  ['PS', 'فلسطين فلسطيني الفلسطينية الفلسطينيين الفلسطينيون غزة'], ['AE', 'الإمارات إماراتي الإماراتية دبي أبوظبي'], ['QA', 'قطر قطري القطرية الدوحة'],
  ['KW', 'الكويت كويتي الكويتية'], ['YE', 'اليمن يمني اليمنية صنعاء عدن'], ['LY', 'ليبيا ليبي الليبية'], ['TN', 'تونس تونسي التونسية'],
  ['DZ', 'الجزائر جزائري الجزائرية'], ['MA', 'المغرب مغربي المغربية الرباط'], ['SD', 'السودان سوداني السودانية الخرطوم'],
  ['TR', 'تركيا التركية أنقرة إسطنبول اسطنبول'], ['RU', 'روسيا روسي الروسية موسكو'], ['UA', 'أوكرانيا أوكراني الأوكرانية كييف'],
  ['CN', 'الصين صيني الصينية بكين'], ['US', 'أمريكا أميركا أمريكي أميركي الأمريكية الأميركية واشنطن'],
  ['FR', 'فرنسا فرنسي الفرنسية باريس'], ['GB', 'بريطانيا بريطاني البريطانية لندن'], ['DE', 'ألمانيا ألماني الألمانية برلين'],
  ['IN', 'الهند هندي الهندية'], ['PK', 'باكستان باكستاني'], ['AF', 'أفغانستان أفغاني'], ['JP', 'اليابان ياباني اليابانية'],
  ['RU', 'россия россии российский российская рф москва москве орусия орос оросын'],
  ['KG', 'кыргызстан кыргызстана кыргызстане кыргызский кыргыз киргизия бишкек бишкеке'],
  ['KZ', 'казахстан казахский астана алматы'], ['UZ', 'узбекистан узбекский ташкент'], ['TJ', 'таджикистан таджикский душанбе'],
  ['TM', 'туркменистан'], ['MN', 'монголия монголии монгол монгольский улаанбаатар'],
  ['CN', 'китай китая китайский хятад кытай'], ['US', 'сша америка американский ану акш'],
  ['UA', 'украина украины украинский киев'], ['BY', 'беларусь белоруссия минск'], ['TR', 'турция турции турецкий түркия'],
  ['IR', 'иран ирана иранский'], ['JP', 'япония японии японский япон'], ['DE', 'германия германии'],
  ['FR', 'франция франции'], ['GB', 'великобритания британия'], ['IN', 'индия индии'], ['AF', 'афганистан'], ['PK', 'пакистан'],
  // fa, ur (Nov 18, 2026; their letters folded as Arabic's: "ایران" is already Iran above)
  ['IR', 'ایرانی تهران تہران'], ['PK', 'پاکستان پاکستانی کراچی لاہور'], ['IN', 'بھارت بھارتی هند ہندوستان'],
  ['US', 'آمریکا امریکا امریکہ امریکی آمریکایی'], ['RU', 'روسیه روس روسی'], ['CN', 'چین'], ['TR', 'ترکیه ترکی'],
  ['UA', 'اوکراین یوکرین'], ['GB', 'برطانیہ انگلیس'], ['PS', 'غزه غزہ'], ['SA', 'عربستان'], ['AF', 'افغان کابل'],
  // el
  ['GR', 'ελλάδα ελλάδας ελληνική ελληνικής ελληνικό αθήνα αθήνας θεσσαλονίκη'], ['CY', 'κύπρος κύπρου κύπρο λευκωσία λεμεσός'],
  ['TR', 'τουρκία τουρκίας τουρκικό τουρκική άγκυρα'], ['RU', 'ρωσία ρωσίας ρωσικό ρωσική μόσχα'], ['UA', 'ουκρανία ουκρανίας κίεβο'],
  ['US', 'ηπα αμερική αμερικανικό αμερικανική ουάσιγκτον'], ['CN', 'κίνα κίνας πεκίνο'], ['IL', 'ισραήλ ισραηλινό ισραηλινή'],
  ['IR', 'ιράν ιρανικό'], ['DE', 'γερμανία γερμανίας'], ['FR', 'γαλλία γαλλίας'], ['GB', 'βρετανία βρετανίας'],
  // ko
  ['KR', '한국 대한민국 남한 서울'], ['KP', '북한 평양'], ['US', '미국 워싱턴'], ['CN', '중국 베이징'], ['JP', '일본 도쿄'],
  ['RU', '러시아 모스크바'], ['UA', '우크라이나'], ['IR', '이란'], ['IL', '이스라엘'], ['TW', '대만'], ['DE', '독일'],
  ['FR', '프랑스'], ['GB', '영국'], ['IN', '인도'],
] as Array<[string, string]>).flatMap(([code, names]) => names.split(' ').flatMap(n => {
  const w = foldAccents(n)
  return ARABIC_SCRIPT.test(w) ? [[arabicBase(w), code]]
    : GREEK_SCRIPT.test(w) ? [[greekStem(w), code]] : HANGUL_SCRIPT.test(w) ? [[hangulStem(w), code]]
      : [[cyrillicStem(w), code], [cyrillicStem(w, true), code]]
}) as Array<[string, string]>))

/** Arabic country names of two words, found before the words are split (as foldAccents leaves them); with a city's name */
const ARABIC_COUNTRY_PHRASES: Array<[RegExp, string, string?]> = [
  [/الولايات\s+المتحد[ةه](?:\s+الامريكي[ةه]|\s+الاميركي[ةه])?/g, 'US'], [/المملك[ةه]\s+المتحد[ةه]/g, 'GB'],
  [/المملك[ةه]\s+العربي[ةه]\s+السعودي[ةه]/g, 'SA'], [/سلطن[ةه]\s+عمان/g, 'OM'], [/تل\s+ابيب/g, 'IL', 'تل ابيب'],
  [/الضف[ةه]\s+الغربي[ةه]/g, 'PS'], [/رام\s+الله/g, 'PS', 'رام الله'], [/دير\s+الزور/g, 'SY', 'دير الزور'],
  [/ابو\s+ظبي/g, 'AE', 'ابوظبي'],
]

/**
 * The cities among those names: headlines that each name a city, and none the same, tell of two events, as
 * isSameStory reads the place list's cities ("مقتل 3 أشخاص في قصف على ريف إدلب" is not "... في انفجار في حلب")
 */
const OTHER_SCRIPT_CITIES = new Set(('إربد العقبة دمشق حلب حمص إدلب درعا اللاذقية السويداء الحسكة المنامة المحرق بيروت بغداد البصرة ' +
  'الموصل أربيل القاهرة الرياض جدة مكة طهران دبي أبوظبي الدوحة صنعاء عدن الرباط الخرطوم أنقرة إسطنبول موسكو كييف بكين واشنطن ' +
  'باريس لندن برلين غزة бишкек астана алматы ташкент душанбе улаанбаатар москва киев минск').split(' ').map(n => {
  const w = foldAccents(n)
  return ARABIC_SCRIPT.test(w) ? arabicBase(w) : cyrillicStem(w)
}))
const OTHER_SCRIPT_LETTERS = /[\u0600-\u06FF\u0400-\u04FF]/

/** The cities a headline names in Arabic or Cyrillic letters (see OTHER_SCRIPT_CITIES) */
export function otherScriptCities(title: string): string[] {
  if (!OTHER_SCRIPT_LETTERS.test(title)) return []
  let text = foldAccents(title)
  const out: string[] = []
  for (const [re, , city] of ARABIC_COUNTRY_PHRASES) if (city) text = text.replace(re, () => { out.push(city); return ' ' })
  for (const token of text.split(/[^\p{L}]+/u)) {
    if (!token) continue
    const key = ARABIC_SCRIPT.test(token) ? arabicBase(token) : CYRILLIC_SCRIPT.test(token) ? cyrillicStem(token) : ''
    if (key && OTHER_SCRIPT_CITIES.has(key) && !out.includes(key)) out.push(key)
  }
  return out
}

/**
 * Chinese, Japanese and Thai (Nov 18, 2026; Devon: "Add ... Japanese, Chinese and Thai"). They write no spaces between
 * words, so a headline is read in overlapping pieces: two characters of Chinese characters (kanji), a katakana word
 * whole (Japanese spells foreign names in it: "トランプ", "ウクライナ"), three letters of Thai. Hiragana (Japanese
 * grammar) is skipped. A piece that is a country's name stands for the country; the commonest pieces are not story
 * words. foldAccents has already dropped Japanese voicing marks and Thai vowel marks, alike in every headline.
 */
const CJK_RUNS = /\p{sc=Han}{2,}|[\p{sc=Katakana}ー]{2,}|\p{sc=Thai}{3,}/gu
const CJK_STOP = new Set([
  // zh
  '表示', '宣布', '今天', '今日', '记者', '記者', '报道', '報導', '新闻', '新聞', '可能', '问题', '問題', '进行', '進行', '已经', '已經',
  '我们', '我們', '他们', '他們', '这个', '這個', '一个', '一個', '没有', '沒有', '时间', '時間', '目前', '最新', '视频', '影片', '直播',
  // ja
  '発表', '速報', '動画', '写真', '関連', '記事', '会見', '明らか', '方針', '必要', '可能性', '中継', 'ニュース', 'ライブ',
  // weekdays and days (Nov 20, 2026), as the pieces of "金曜日", "星期五" and "本周" are
  '曜日', '月曜', '火曜', '水曜', '木曜', '金曜', '土曜', '日曜', '星期', '期一', '期二', '期三', '期四', '期五', '期六', '期日', '期天',
  '周一', '周二', '周三', '周四', '周五', '周六', '周日', '週一', '週二', '週三', '週四', '週五', '週六', '週日', '昨天', '昨日', '明天',
  '明日', '本日', '本周', '本週', '上周', '上週', '下周', '下週', '今年', '去年', '明年',
].map(w => foldAccents(w)))
const CJK_COUNTRIES = new Map(([
  ['CN', '中国 中國 北京 上海 中共 習近平 习近平'], ['JP', '日本 東京 东京 政府与党'], ['US', '米国 米軍 米政府 美国 美國 美军 美軍 白宫 白宮 トランプ 特朗普 川普 ワシントン 华盛顿 華盛頓'],
  ['TW', '台湾 台灣 臺灣 台北 臺北'], ['KR', '韓国 韓國 韩国 南韓 ソウル 首尔 首爾'], ['KP', '北朝鮮 朝鲜 朝鮮 北韓 平壌 平壤'],
  ['RU', 'ロシア 俄罗斯 俄羅斯 プーチン 普京 莫斯科 モスクワ'], ['UA', 'ウクライナ 乌克兰 烏克蘭 キーウ 基辅 基輔'], ['IL', 'イスラエル 以色列'],
  ['PS', 'ガザ 加沙 加薩'], ['IR', 'イラン 伊朗'], ['SA', 'サウジ 沙特'], ['GB', '英国 英國 イギリス'], ['FR', 'フランス 法国 法國'],
  ['DE', 'ドイツ 德国 德國'], ['IN', 'インド 印度'], ['PH', 'フィリピン 菲律宾 菲律賓'], ['VN', 'ベトナム 越南'], ['TH', '泰国 泰國 ไทย'],
  ['HK', '香港'], ['KH', 'กัมพูชา 柬埔寨 カンボジア'], ['MM', 'เมียนมา พม่า 缅甸 緬甸 ミャンマー'],
] as Array<[string, string]>).flatMap(([code, names]) => names.split(' ').map(n => [foldAccents(n), code] as [string, string])))
/** The pieces of a headline's Chinese, Japanese and Thai, and the countries they name */
export function cjkWords(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(CJK_RUNS)) {
    const run = m[0]
    const thai = /\p{sc=Thai}/u.test(run)
    const katakana = /[\p{sc=Katakana}]/u.test(run) && !/\p{sc=Han}/u.test(run)
    const size = thai ? 3 : 2
    const pieces = katakana ? [run] : run.length <= size ? [run] : Array.from({ length: run.length - size + 1 }, (_, i) => run.slice(i, i + size))
    // a country's name inside a run ("中国外交部", "ไทยกัมพูชา")
    for (const [name, code] of CJK_COUNTRIES) if (run.includes(name)) out.push(`@${code}`)
    for (const piece of pieces) if (!CJK_STOP.has(piece) && !CJK_COUNTRIES.has(piece)) out.push(piece)
  }
  return [...new Set(out)]
}

/**
 * The words of a headline's Arabic, Cyrillic, Greek, Korean, Chinese, Japanese and Thai parts (and, from Nov 19, 2026,
 * its Indian scripts' and Ethiopic), as storyWords compares them: stems, and the countries named, marked "@JO" (text:
 * the headline after foldAccents)
 */
export function otherScriptWords(text: string): string[] {
  const out: string[] = cjkWords(text)
  let rest = text.replace(CJK_RUNS, ' ').replace(INDIC_JOINERS, '')
    // (Persian's Tuesday and Thursday, "سه‌شنبه" and "پنج‌شنبه", are not three and five: Nov 20, 2026)
    .replace(/(?<![\p{L}])(?:سه|پنج)[\u200c\s]?شنبه(?![\p{L}])/gu, ' ')
  for (const [re, code] of ARABIC_COUNTRY_PHRASES) rest = rest.replace(re, () => { out.push(`@${code}`); return ' ' })
  const steppe = STEPPE_LETTERS.test(rest)
  for (const token of rest.split(/[^\p{L}]+/u)) {
    if (!token) continue
    const arabic = ARABIC_SCRIPT.test(token)
    const greek = !arabic && GREEK_SCRIPT.test(token)
    const hangul = !arabic && !greek && HANGUL_SCRIPT.test(token)
    if (!arabic && !greek && !hangul && INDIC_SCRIPT.test(token)) {
      if (INDIC_WHOLE_STOP.has(token)) continue
      const stem = indicStem(token)
      if (stem.length >= 2 && !INDIC_STOP.has(stem)) out.push(stem)
      continue
    }
    if (!arabic && !greek && !hangul && ARMENIAN_SCRIPT.test(token)) {
      const stem = armenianStem(token)
      if (stem.length >= 3 && !ARMENIAN_STOP.has(stem)) out.push(stem)
      continue
    }
    if (!arabic && !greek && !hangul && !CYRILLIC_SCRIPT.test(token)) continue
    if (OTHER_SCRIPT_STOP.has(token) || OTHER_SCRIPT_WHOLE_STOP.has(token) || OTHER_SCRIPT_WHOLE_STOP.has(arabicLetters(token))) continue
    const stem = arabic ? arabicStem(token) : greek ? greekStem(token) : hangul ? hangulStem(token) : cyrillicStem(token, steppe)
    const code = OTHER_SCRIPT_COUNTRIES.get(arabic ? arabicBase(token) : stem) ?? (steppe ? OTHER_SCRIPT_COUNTRIES.get(cyrillicStem(token)) : undefined)
    if (code) { out.push(`@${code}`); continue }
    const count = OTHER_SCRIPT_COUNTS.get(stem)
    if (count !== undefined) { out.push(`#${count}`); continue }
    if (stem.length < (arabic || hangul ? 2 : 3) || OTHER_SCRIPT_STOP.has(stem)) continue
    out.push(stem)
  }
  return out
}

const storyWordCache = new Map<string, Set<string>>()
const storyPlaceCache = new Map<string, ReturnType<typeof splitPlaces>['places']>()

/** The gazetteer places a headline names, in order of mention (see isSameStory) */
function storyPlaces(title: string): ReturnType<typeof splitPlaces>['places'] {
  const known = storyPlaceCache.get(title)
  if (known) return known
  const { places } = splitPlaces(title)
  if (storyPlaceCache.size >= 5000) storyPlaceCache.clear()
  storyPlaceCache.set(title, places)
  return places
}

/**
 * The words after a figure that multiply it, as the folded headline has them: "3.5 ملايين" is 3,500,000 (and "5 مليون" is not
 * "5" and "million", two words that "5 ملايين طفل" and "3.5 ملايين طفل" both have)
 */
const MAGNITUDES: Record<string, number> = {
  thousand: 1e3, thousands: 1e3, mil: 1e3, mille: 1e3, mila: 1e3, tausend: 1e3, ribu: 1e3, lakh: 1e5, lakhs: 1e5,
  million: 1e6, millions: 1e6, mn: 1e6, millon: 1e6, millones: 1e6, milhao: 1e6, milhoes: 1e6, millionen: 1e6, milione: 1e6,
  milioni: 1e6, milyon: 1e6, juta: 1e6, crore: 1e7, crores: 1e7,
  billion: 1e9, billions: 1e9, bn: 1e9, milliard: 1e9, milliards: 1e9, milliarden: 1e9, miliardo: 1e9, miliardi: 1e9, milyar: 1e9,
  miliar: 1e9, bilhao: 1e9, bilhoes: 1e9, 'mil millones': 1e9, trillion: 1e12, trillions: 1e12,
  'الف': 1e3, 'ألف': 1e3, 'آلاف': 1e3, 'الاف': 1e3, 'ألاف': 1e3, 'الفا': 1e3, 'ألفا': 1e3,
  'مليون': 1e6, 'ملايين': 1e6, 'مليونا': 1e6, 'مليار': 1e9, 'مليارات': 1e9, 'مليارا': 1e9,
}

/**
 * A figure read as one count (storyWords): a number with the word that multiplies it (MAGNITUDES), and a number with one or two
 * digits after its point or comma ("3.5", or "3,5" as much of Europe and the Arab world writes it). Syria's polio campaign for
 * "3.5 ملايين" children (SANA and Zaman al-Wasl, Dec 24, 2026) read as the counts 3 and 5 and the word "millions", and joined
 * Sudan's for "5 ملايين" children "خلال 3 أيام" (Sudan Tribune and Sudanese Net): Dot found the Syrian story on Sudan's list
 * on Dec 25; Devon, 12:06 PM ET: "Yes" to the fix. Three digits after a point ("2.000", two thousand where it is written so),
 * a whole number alone, and a figure spelled in words ("one million") are read as before
 */
const FIGURE = new RegExp(
  '(?<!\\d|\\d[.,\\u066b\\u066c])(\\d+)(?:[.,\\u066b](\\d{1,2}))?(?![.,\\u066b\\u066c]?\\d)'
  + `(?:[\\s)\\-]*(${Object.keys(MAGNITUDES).sort((a, b) => b.length - a.length).join('|')})(?!\\p{L}))?`, 'gu')

/**
 * The story words of a figure, and what is left of it in the headline: its whole part, left to be read as before ("#3"), with
 * its whole part in the unit of the word that multiplies it ("#3000000*", in place of the word, "ملايين") and its decimal as
 * written ("#3.5", in place of its digits after the point, "#5"). "3.5 ملايين" is #3, #3000000* and #3.5. Two headlines giving
 * the same figure share as many words as they did ("1.84 lakh": 1, 84 and lakh were three; #1, #100000* and #1.84 are), two
 * giving close ones too ("8.2 millones" and "8 millones" of one seizure share #8 and #8000000*, as their 8 and millones were),
 * and two giving others only what their whole parts share: no longer the word that multiplies them, nor a digit after a point.
 * A whole number alone is read as before (null)
 */
function figureWords(whole: string, part: string | undefined, magnitude: string | undefined): { words: string[]; rest: string } | null {
  if (magnitude === undefined && part === undefined) return null
  const words: string[] = []
  if (magnitude !== undefined) words.push(`#${Number(whole) * MAGNITUDES[magnitude]!}${FIGURE_TWIN}`)
  if (part !== undefined) words.push(`#${Number(`${whole}.${part}`)}`)
  return { words, rest: ` ${whole} ` }
}

/**
 * What a headline says, for telling whether two are the same story: its
 * content words in one form each, its numbers marked "#12" (in digits or
 * words, years too), its ordinals marked "%3" ("third", "3rd") and the
 * countries it is about, marked "@SA", in
 * place of the place names (a city counts for its country, once).
 * Rewordings of one event then share most of these: "12 killed, 309 injured
 * in Riyadh Airport attack" and "A dozen killed in Saudi Arabian airport
 * attack" share #12, kill, airport, attack and @SA, where their plain words
 * shared 3 of 9. A figure with a decimal or a word that multiplies it is read whole
 * (FIGURE, figureWords): "3.5 ملايين" is #3, #3000000* and #3.5, not #3, #5 and "millions".
 */
export function storyWords(title: string): Set<string> {
  const known = storyWordCache.get(title)
  if (known) return known
  const words = new Set<string>()
  // Places count once each, as their country: "Riyadh" and "Saudi Arabian" both become @SA
  const { countries, rest } = splitPlaces(title)
  // A date is one word ("~10-15"), not a day and a year counted as two numbers
  const { text: undated, dates } = takeDates(rest)
  for (const date of dates) words.add(date)
  // Accents folded (foldAccents): "Kovač" and "Kovac" are one word, not "kova" and "kovac"
  // (and Arabic-Indic digits as digits: a toll counts in either script)
  // ...and the other languages' dates, read on the folded words ("viernes 20 de noviembre": takeForeignDates)
  const foreign = takeForeignDates(foldAccents(westernDigits(undated)).replace(/(\d),(?=\d{3}\b)/g, '$1'))
  for (const date of foreign.dates) words.add(date)
  // A figure read whole (FIGURE, figureWords): "5 ملايين", "3,5 millones", "$2.5bn", "3.5"
  const text = foreign.text.replace(FIGURE, (match: string, whole: string, part?: string, magnitude?: string) => {
    const figure = figureWords(whole, part, magnitude)
    if (!figure) return match
    for (const word of figure.words) words.add(word)
    return figure.rest
  })
  for (const raw of text.replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/)) {
    if (!raw) continue
    if (/^\d+$/.test(raw)) { words.add(`#${Number(raw)}`); continue }
    // Own keys only: "constructor" is not a number
    if (Object.hasOwn(COUNT_WORDS, raw)) { words.add(`#${COUNT_WORDS[raw]}`); continue }
    const nth = /^(\d+)(?:st|nd|rd|th)$/.exec(raw)?.[1] ?? (Object.hasOwn(ORDINAL_WORDS, raw) ? ORDINAL_WORDS[raw] : undefined)
    if (nth !== undefined) { words.add(`%${Number(nth)}`); continue }
    if (raw.length < 3 || STOP_WORDS.has(raw) || HEADLINE_FILLER.has(raw) || FUNCTION_WORDS.has(raw)) continue
    words.add(stemWord(raw))
  }
  // Words in Arabic and Cyrillic letters (Nov 6, 2026), with the countries they name
  for (const word of otherScriptWords(text)) words.add(word)
  for (const code of countries) words.add(`@${code}`)
  if (storyWordCache.size >= 5000) storyWordCache.clear()
  storyWordCache.set(title, words)
  return words
}

/**
 * The words the same-story search looks for (fetchSameStoryCandidates), stems as prefixes, at most 12
 * of the headline's words: each as written, and without its accents when it has them, so "Kovač" finds
 * "Kovač" and "Kovac" (the database's word index keeps accents). A headline in plain letters gets the
 * same words as before Nov 5, 2026.
 */
export function searchWords(title: string): string[] {
  const keep = (w: string) => w.length >= 4 && !STOP_WORDS.has(w) && !HEADLINE_FILLER.has(w) && !FUNCTION_WORDS.has(w)
    && !OTHER_SCRIPT_STOP.has(foldAccents(w)) && !OTHER_SCRIPT_WHOLE_STOP.has(foldAccents(w))
  const out: string[] = []
  let base = 0
  // A word of the Indian scripts (Nov 19, 2026) by its letters up to its first virama or nukta: the database's word
  // index may break a word there ("दिल्ली" as "दिल" and "ली"), and the word's start is found either way
  for (const token of title.split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (base >= 12) break
    if (!token || !INDIC_SCRIPT.test(foldAccents(token))) continue
    const lead = /^\p{Alphabetic}+/u.exec(token)?.[0] ?? ''
    if ((lead.match(/\p{L}/gu)?.length ?? 0) < 2 || INDIC_STOP.has(indicStem(lead)) || INDIC_WHOLE_STOP.has(foldAccents(token)) || out.includes(lead)) continue
    base++
    out.push(lead)
  }
  for (const token of takeDates(title).text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (base >= 12) break
    // As written in plain letters (as before), as written with its accents, and without them
    if (OTHER_SCRIPT_WHOLE_STOP.has(foldAccents(token)) || OTHER_SCRIPT_WHOLE_STOP.has(arabicLetters(foldAccents(token)))) continue
    // (nor a year, Nov 20, 2026: "2026" found every headline of the day that has one, "20 novembre 2026" and "Budget 2026")
    if (/^(?:19|20)\d{2}$/.test(token)) continue
    const forms = [...token.split(/[^a-z0-9]+/), token, foldAccents(token)]
    // An Arabic word also without its article and with it (Nov 6, 2026): "الحكومة" finds "حكومة" and the reverse
    if (ARABIC_SCRIPT.test(foldAccents(token))) {
      const stem = arabicStem(foldAccents(token))
      if (stem.length >= 3 && !OTHER_SCRIPT_STOP.has(stem) && !OTHER_SCRIPT_STOP.has(foldAccents(token))) forms.push(stem, `ال${stem}`)
    }
    // An Armenian word (Nov 19, 2026) by its stem: "Երևանում" finds "Երևանի" and "Երևան"
    if (ARMENIAN_SCRIPT.test(token)) {
      const stem = armenianStem(token)
      if (stem.length >= 3 && !ARMENIAN_STOP.has(stem) && !out.includes(stem)) { base++; out.push(stem) }
      continue
    }
    // A Korean word (Nov 18, 2026) without its particle, from 2 syllables: "정부는" finds "정부" and "정부가"
    if (HANGUL_SCRIPT.test(token)) {
      const stem = hangulStem(token)
      if (stem.length >= 2 && !OTHER_SCRIPT_STOP.has(stem) && !OTHER_SCRIPT_STOP.has(token) && !out.includes(stem)) { base++; out.push(stem) }
      continue
    }
    let counted = false
    for (const form of forms) {
      if (!keep(form) || /[^\p{L}\p{N}]/u.test(form)) continue
      const stem = stemWord(form)
      if (stem.length < 4 || out.includes(stem)) continue
      if (!counted) { base++; counted = true }
      out.push(stem)
    }
  }
  return out
}

/** A shared word that singles a story out more than most: a name or a thing (not one many events share), or a sum of 10 or more that isn't a year */
function strongWord(word: string): boolean {
  if (word.startsWith('#')) {
    const n = countOf(word)
    return n >= 10 && (n < 1900 || n > 2100)
  }
  return isParticular(word) && !COMMON_THINGS.has(word)
}

/**
 * The second look (see SLOW_WINDOW_HOURS): headlines that share at least 4 words and 30% of them, 2
 * of them strongWords that aren't busy among the report's candidates (a city both name counts as one),
 * that name the same countries (or only one names any, and then 3: "Prime Minister Roosevelt Skerrit,
 * 48th Anniversary of Independence Address" and "2026 Independence Day Message from Prime Minister
 * Honourable Roosevelt Skerrit"), and whose sums of 10 or more agree when both give some ("Tonga beat
 * Samoa 20-18" is not "Tonga beat Fiji 30-10").
 */
function secondLook(a: CorrelationCandidate, b: CorrelationCandidate, wordsA: Set<string>, wordsB: Set<string>,
  shared: number, jaccard: number, busy: ReadonlySet<string>): boolean {
  if (shared < SECOND_LOOK_MIN_SHARED || jaccard < SECOND_LOOK_MIN_JACCARD) return false
  const cities = new Set(storyPlaces(a.title ?? '').map(p => p.place)
    .filter(place => storyPlaces(b.title ?? '').some(pb => pb.place === place)))
  for (const city of otherScriptCities(a.title ?? '')) if (otherScriptCities(b.title ?? '').includes(city)) cities.add(city)
  const strong = [...wordsA].filter(w => wordsB.has(w) && strongWord(w) && !busy.has(w)).length + cities.size
  if (strong < SECOND_LOOK_MIN_STRONG) return false
  // The countries: the same, or only one headline names any ("Paraguay President Santiago Peña resigns" /
  // "Santiago Peña promete acudir al juicio político en su contra"). With no country in common, 3 strongWords,
  // unless both outlets are the same thinly covered place's own (Dominica News Online and the prime minister's press room)
  const countries = (words: Set<string>) => [...words].filter(w => w.startsWith('@')).sort().join(' ')
  const countriesA = countries(wordsA)
  const countriesB = countries(wordsB)
  if (countriesA && countriesB && countriesA !== countriesB) return false
  // and 4 when the outlets are of two different countries ("Budget 2027 : le ministère de l'Économie dénonce
  // des manœuvres à l'Assemblée nationale" in Dakar and "Loi de finances 2027 : un budget ... à l'épreuve de
  // l'Assemblée nationale" in Antananarivo)
  const home = thinHome(a)
  const placeInCommon = (countriesA !== '' && countriesA === countriesB) || (home !== null && thinHome(b) === home)
  const homeA = outletHome(a)
  const homeB = outletHome(b)
  const need = placeInCommon ? SECOND_LOOK_MIN_STRONG : homeA && homeB && homeA !== homeB ? SECOND_LOOK_MIN_STRONG + 2 : SECOND_LOOK_MIN_STRONG + 1
  if (strong < need) return false
  const sums = (words: Set<string>) => [...words].filter(w => w.startsWith('#') && strongWord(w))
  const sumsA = sums(wordsA)
  const sumsB = sums(wordsB)
  if (sumsA.length > 0 && sumsB.length > 0 && !sumsA.some(w => wordsB.has(w))) return false
  return true
}

/**
 * The cities of cjkPlaces' list in a province or prefecture of it, which the gazetteer doesn't say of Japan's: a
 * headline naming one and one naming the other ("横浜" and "神奈川") can be one story
 */
const CJK_PLACE_IN: Record<string, string> = {
  Yokohama: 'Kanagawa Prefecture', Nagoya: 'Aichi Prefecture', 'Kōbe': 'Hyōgo Prefecture',
  Wuhan: 'Hubei', Hangzhou: 'Zhejiang', Nanjing: 'Jiangsu', Suzhou: 'Jiangsu', "Xi'an": 'Shaanxi',
  // the provincial capitals and large cities cjk-places.ts reads since Dec 5, 2026 (People's Daily's provincial
  // channels): "济南" and "山东" can be one story, as they could before 济南 was read
  Jinan: 'Shandong', Qingdao: 'Shandong', Shijiazhuang: 'Hebei', Changsha: 'Hunan', Hefei: 'Anhui', Nanning: 'Guangxi',
  Kunming: 'Yunnan', Nanchang: 'Jiangxi', Taiyuan: 'Shanxi', Urumqi: 'Xinjiang', Lhasa: 'Tibet', Guiyang: 'Guizhou',
  Lanzhou: 'Gansu', Hohhot: 'Inner Mongolia', Harbin: 'Heilongjiang', Changchun: 'Jilin', Haikou: 'Hainan',
  Xining: 'Qinghai', Yinchuan: 'Ningxia', Zhengzhou: 'Henan', Shenyang: 'Liaoning', Dalian: 'Liaoning',
  Ningbo: 'Zhejiang', Wenzhou: 'Zhejiang',
}
function cjkOneArea(p: string, q: string): boolean {
  if (p === q || CJK_PLACE_IN[p] === q || CJK_PLACE_IN[q] === p) return true
  return CJK_PLACE_IN[p] !== undefined && CJK_PLACE_IN[p] === CJK_PLACE_IN[q]
}

/**
 * Whether two signals are independent reports of the same story: two different
 * known outlets, within the time window, headlines that share most of their
 * content words and name no different places, and, for an event tied to a
 * spot, near each other on the map (farApartEvents). Short or templated
 * headlines ("Protest in Jaipur, Rajasthan, India") never qualify: they don't
 * carry enough of the story to compare.
 */
export function isSameStory(a: CorrelationCandidate, b: CorrelationCandidate, options: SameStoryOptions = {}): boolean {
  if (!a.source_id || !b.source_id || a.source_id === b.source_id) return false
  // GDELT's "<event label> in <place>" titles name an event type and a place,
  // not a story ("Armed conflict in Washington, District of Columbia, ...")
  if (isEventTemplateTitle(a.title) || isEventTemplateTitle(b.title)) return false
  // Within the day; a day or two apart only in the second look, for two reports from the outlets of one
  // thinly covered place (thinHome). Unreadable dates count as within the day, as before.
  const second = options.secondLook
  const hours = Math.abs(new Date(a.published_at).getTime() - new Date(b.published_at).getTime()) / (60 * 60 * 1000)
  const withinDay = !(hours >= TEMPORAL_WINDOW_HOURS)
  if (!withinDay) {
    const home = second && hours < SLOW_WINDOW_HOURS ? thinHome(a) : null
    if (!home || thinHome(b) !== home) return false
  }
  // A routine price post and another price post: one good, one market, one price day (Dec 24, 2026; see PRICE_OF_GOOD), not a
  // chain of days. From Dec 25, the other may be any headline about a price (isPriceHeadline): "انتعاش أسعار الذهب في
  // الإمارات" and "Gold, silver prices decline" had read as news and joined the day before's posts
  if ((isRoutinePrice(a.title) || isRoutinePrice(b.title)) && isPriceHeadline(a.title) && isPriceHeadline(b.title)
    && !samePricePost(a, b)) return false

  let wordsA = storyWords(a.title ?? '')
  let wordsB = storyWords(b.title ?? '')
  if (wordsA.size < SAME_STORY_MIN_WORDS || wordsB.size < SAME_STORY_MIN_WORDS) return false

  const { shared, jaccard } = sharedWords(wordsA, wordsB)
  const firstLook = withinDay && ((shared >= SAME_STORY_MIN_SHARED && jaccard >= SAME_STORY_MIN_JACCARD)
    // (headlines in Chinese, Japanese or Thai pieces: see PIECE_WORD)
    || (shared >= SAME_STORY_MIN_PIECES && jaccard >= SAME_STORY_MIN_PIECE_JACCARD && mostlyPieces(wordsA) && mostlyPieces(wordsB)))
  // ...or the rare-words look (see RARE_MAX_OUTLETS), within 6 hours, not for Vietnamese
  const rare = !firstLook && withinDay && hours <= RARE_LOOK_HOURS && options.rareWords !== undefined
    && !(VIETNAMESE_LETTERS.test(a.title ?? '') && VIETNAMESE_LETTERS.test(b.title ?? ''))
    && rareLook(a.title ?? '', wordsA, wordsB, shared, jaccard, options.rareWords)
  // ...or the translated look (Dec 5, 2026; cross-language.ts): two headlines in two of the languages it reads, their
  // words of the news put in English, sharing as many as the first look asks, within the day. The rules below then
  // read the English words ("Incendio en un túnel deja 26 muertos en China" and "Highway tunnel fire in China kills
  // 26" share fire, tunnel, killed, 26 and China, two particular: the tunnel and the toll)
  let translated = false
  if (!firstLook && !rare && withinDay) {
    const pair = translatedPair(a, b)
    if (pair) {
      const t = sharedWords(pair[0], pair[1])
      if (t.shared >= SAME_STORY_MIN_SHARED && t.jaccard >= SAME_STORY_MIN_JACCARD) {
        wordsA = pair[0]
        wordsB = pair[1]
        translated = true
      }
    }
  }
  // The second look is never for events tied to a spot (PLACE_BOUND_CATEGORIES), which recur there: an
  // aftershock, the next day's flood, two road accidents on San Marino's Superstrada in one day
  const placeBound = PLACE_BOUND_CATEGORIES.has(a.category) || PLACE_BOUND_CATEGORIES.has(b.category)
  if (!firstLook && !rare && !translated && (!second || placeBound || !secondLook(a, b, wordsA, wordsB, shared, jaccard, second.busy))) return false
  // ...and something particular in common: a name, a thing or a count, not just
  // the kind of event and the country ("Russian attack kills seven in Ukraine's
  // Zaporizhzhia" and "Russian attacks kill 24 across Ukraine" share only that)
  const particular = [...wordsA].filter(w => wordsB.has(w) && isParticular(w))
  if (particular.length === 0) return false
  // A toll is common to many events ("one killed, three injured"): when it is all
  // the two share, the countries they name must agree. "One killed, three injured
  // as gunmen attack NDC candidate's convoy" (Nigeria) and "One Indian killed, 3
  // injured in attacks in Saudi Arabia" passed for one story on Oct 23, 2026, and
  // put the Nigerian attack's headline on the Saudi airport attacks' story
  if (particular.every(w => w.startsWith('#'))) {
    const countriesA = [...wordsA].filter(w => w.startsWith('@'))
    const countriesB = [...wordsB].filter(w => w.startsWith('@'))
    if ((countriesA.length > 0 || countriesB.length > 0) && !countriesA.some(w => wordsB.has(w))) return false
  } else if (particular.every(w => w.startsWith('#') || COMMON_THINGS.has(w))) {
    // So are the things many events happen to (a helicopter, a train, a market): when they and a toll are all
    // the two share, two headlines that both name countries must name one in common. On Oct 30, 2026 an EU
    // helicopter crash in Bosnia, a midair collision in Oregon and a crash in India's Uttarakhand were one
    // story of 36 outlets, placed in Oregon. A headline naming no country is let be: "the EUFOR Helicopter
    // Crash in BiH" and "Drone Strike on Nyala Market" name theirs in words the place list doesn't read
    const countriesA = [...wordsA].filter(w => w.startsWith('@'))
    const countriesB = [...wordsB].filter(w => w.startsWith('@'))
    if (countriesA.length > 0 && countriesB.length > 0 && !countriesA.some(w => wordsB.has(w))) return false
  }
  // Headlines that each name a country the other doesn't tell of two events, though they share one
  // ("Tonga beat Samoa 20-18 to reach the Rugby League World Cup semi-finals" / "Tonga beat Fiji 30-10 to
  // reach ..." share 60% of their words; Nov 5, 2026)
  // (the Vatican counts as Italy here: "Bob Dylan meets Pope Leo at the Vatican" / "Pope Leo hosts Bob Dylan in Rome")
  const named = (words: Set<string>) => new Set([...words].filter(w => w.startsWith('@')).map(w => w === '@VA' ? '@IT' : w))
  const namedA = named(wordsA)
  const namedB = named(wordsB)
  if ([...namedA].some(c => !namedB.has(c)) && [...namedB].some(c => !namedA.has(c))) return false
  // Headlines whose first ordinals differ tell of two occurrences ("Kenya
  // confirms second Ebola case" / "... third Ebola case")
  const nthA = [...wordsA].find(w => w.startsWith('%'))
  const nthB = [...wordsB].find(w => w.startsWith('%'))
  if (nthA && nthB && nthA !== nthB) return false

  // Headlines that name different known places are different events, however
  // alike the rest is ("Explosion hits Kherson" / "Explosion hits Kyiv"). Every place
  // each names counts, and a state and a place in it are one area (geo.ts oneArea):
  // "Tinubu departs Abuja for Umrah at Makkah" and "Tinubu jets to Makkah for Umrah"
  // are one story, "Gunmen kill 12 in Borno" and "... near Maiduguri" too (Oct 30, 2026)
  const placesA = storyPlaces(a.title ?? '')
  const placesB = storyPlaces(b.title ?? '')
  const samePlace = placesA.some(pa => placesB.some(pb => oneArea(pa, pb)))
  if (placesA.length > 0 && placesB.length > 0 && !samePlace) return false
  // ...and the cities named in Arabic or Cyrillic letters (Nov 6, 2026)
  const citiesA = otherScriptCities(a.title ?? '')
  const citiesB = otherScriptCities(b.title ?? '')
  if (citiesA.length > 0 && citiesB.length > 0 && !citiesA.some(c => citiesB.includes(c))) return false
  // ...and the cities, provinces and prefectures named in Chinese, Japanese or Korean (cjkPlaces; Nov 20, 2026): two
  // vote-buying cases, in Pingtung and in Taitung, and two cryptocurrency frauds, in Ehime and in Akita, shared their pieces
  const cjkA = cjkPlaces(a.title ?? '')
  const cjkB = cjkPlaces(b.title ?? '')
  if (cjkA.length > 0 && cjkB.length > 0 && !cjkA.some(p => cjkB.some(q => cjkOneArea(p, q)))) return false
  if (farApartEvents(a, b, samePlace)) return false
  if (options.look) {
    options.look.name = !firstLook ? (rare ? 'rare' : translated ? 'translated' : 'second')
      : shared >= SAME_STORY_MIN_SHARED && jaccard >= SAME_STORY_MIN_JACCARD ? 'words' : 'pieces'
  }
  return true
}

// ── What a story is about: its first reports (the founders guard, Dec 13, 2026) ─────────────────────────────────
// Devon, Dec 13, 1:51 PM: "a count that combines two unrelated events gives people and AI the wrong number to quote.
// I'd use that exact pair as a test: two separate pages, two separate counts, and two separate citations." Story
// f1be31aa began on Dec 4 with militants taking hostages at Barrick's Reko Diq mine in Pakistan; by Dec 12 its 1,024
// reports ran through other attacks to Colombia's drone attack on its president and an army strike on FARC
// dissidents, 103 outlets in 41 countries counted as one story. Each join was one report like the reports it met
// (isSameStory, within the day), and joinStory makes two stories that meet one: over eight days the story drifted
// from its event. These keep a story to what its first reports tell: a report, or a story, that names only countries
// its first reports don't, joins it only with two of their names or things in common (three, for a whole story).

/** The reports that tell what a story is about: its first ten, the ones its page shows first */
export const STORY_FOUNDERS = 10
/**
 * The names and things a report naming only other countries must share with a story's first reports to join it:
 * one ("Australia's Mitchell Marsh quits IPL" joins the Hindi story of his IPL exit by "IPL"; "Lula embarca para
 * reunião do G20" the Florida summit's by "G20")
 */
export const FOUNDER_OVERRIDE_WORDS = 1
/** ...and a whole story another's: two (more headlines, more words in common by chance) */
export const FOUNDER_OVERRIDE_WORDS_STORY = 2

export interface AnchorReport {
  title?: string | null
  language?: string | null
  /** The country the report is placed in (signals.country_code), read when its headline names none */
  country?: string | null
}

/** What a report or a story's first reports name: their countries, and their names and things */
export interface StoryAnchors {
  countries: Set<string>
  words: Set<string>
}

/**
 * Words many events share that aren't kinds of events: the places and people of any news ("camp": the mine's
 * "mining camp raid" and the Colombian army's "airstrike on camp"), its days and media, and the words of any match
 * or fight, in the languages the readers read most ("Dónde ver pelea Dmitry Bivol — Callum Smith" shared only
 * "ver" and "pelea" with the Fury and Joshua fight's first reports). Not the words of names ("World Cup", "Women's",
 * "League"): "USA draw rivals Sweden in Women's World Cup" is the 2027 draw's story, named only by them
 */
const GENERIC_ANCHOR_WORDS = new Set([
  'camp', 'group', 'project', 'base', 'area', 'region', 'city', 'town', 'district', 'province', 'border', 'office',
  'official', 'authority', 'resident', 'worker', 'family', 'child', 'children', 'man', 'men', 'member', 'year', 'day',
  'week', 'month', 'time', 'case', 'report', 'news', 'video', 'photo', 'picture', 'update', 'live', 'local', 'top',
  'big', 'major', 'latest', 'breaking', 'today', 'tonight', 'morning', 'night', 'watch', 'stream', 'channel', 'score',
  'result',
  'ver', 'vivo', 'directo', 'direto', 'hora', 'horario', 'canal', 'transmision', 'transmite', 'donde', 'onde', 'partido',
  'juego', 'jogo', 'partita', 'spiel', 'pelea', 'luta', 'combate', 'semifinales', 'cuartos', 'jornada', 'rodada',
  'ronda', 'temporada', 'saison', 'noticias', 'noticia', 'minuto', 'hoy', 'hoje',
].map(stemWord))

/** A name or a thing of the news: not a kind of event, a count, a date, a country, a thing many events happen to or a word any news uses */
function anchorWord(word: string): boolean {
  return isParticular(word) && !word.startsWith('#') && !COMMON_THINGS.has(word) && !GENERIC_ANCHOR_WORDS.has(word)
}

/**
 * The countries and the names and things of these headlines, as written and in English (cross-language.ts): a
 * headline's own countries, or else the country its report is placed in
 */
export function anchorsOf(reports: readonly AnchorReport[]): StoryAnchors {
  const countries = new Set<string>()
  const words = new Set<string>()
  for (const r of reports) {
    const title = r.title ?? ''
    const named = new Set<string>()
    for (const set of [storyWords(title), translatedStoryWords(title, r.language)]) {
      if (!set) continue
      for (const w of set) {
        if (w.startsWith('@')) named.add(w === '@VA' ? 'IT' : w.slice(1))
        else if (anchorWord(w)) words.add(w)
      }
    }
    // ...and the country it is placed in: a second reading, so one misread name ("Kohli trumps Tendulkar" read as the
    // United States) doesn't put a report in another country
    const placed = String(r.country ?? '').trim().toUpperCase()
    if (/^[A-Z]{2}$/.test(placed)) named.add(placed === 'VA' ? 'IT' : placed)
    for (const c of named) countries.add(c)
  }
  return { countries, words }
}

/**
 * Whether a report (or, with `whole`, a story) may join a story whose first reports name these: yes when either
 * names no country, or they name one in common; else only with a name or a thing in common (FOUNDER_OVERRIDE_WORDS:
 * "Canada's minister condemns the attack on Barrick's Reko Diq workers" may join the Pakistan mine story). "Colombian
 * president says 20 Farc dissidents killed in airstrike on camp" shares only "camp" with the mine's first reports,
 * a word any news uses (GENERIC_ANCHOR_WORDS).
 */
export function fitsStory(story: StoryAnchors, joiner: StoryAnchors, whole = false): boolean {
  if (story.countries.size === 0 || joiner.countries.size === 0) return true
  for (const c of joiner.countries) if (story.countries.has(c)) return true
  const need = whole ? FOUNDER_OVERRIDE_WORDS_STORY : FOUNDER_OVERRIDE_WORDS
  let shared = 0
  for (const w of joiner.words) if (story.words.has(w) && ++shared >= need) return true
  return false
}

/** Whether a report names one of the countries of a story's first reports, or one of their names or things */
export function anchoredIn(story: StoryAnchors, report: StoryAnchors): boolean {
  for (const c of report.countries) if (story.countries.has(c)) return true
  for (const w of report.words) if (story.words.has(w)) return true
  return false
}

/** A story, or a report in none, that a join would put together with others */
export interface JoinGroup {
  /** its story's id, or the report's own when it is in none */
  root: string
  /** one of the reports given to the join, in it */
  id: string
  /** when its first report came in (ms) */
  at: number
  /** a story of two reports or more */
  whole: boolean
  /** what its first reports name */
  anchors: StoryAnchors
}

/**
 * Which of these go together: the oldest first, each joins the first group whose first story it fits (fitsStory,
 * against that story's own first reports, never against what joined it since: that is how f1be31aa drifted), else
 * starts a group of its own, so a report that fits no story here can still join another report in none.
 */
export function planJoin(groups: readonly JoinGroup[]): JoinGroup[][] {
  const sorted = [...groups].sort((a, b) => a.at - b.at || (a.root < b.root ? -1 : a.root > b.root ? 1 : 0))
  const plan: Array<{ anchors: StoryAnchors; groups: JoinGroup[] }> = []
  for (const g of sorted) {
    const into = plan.find(p => fitsStory(p.anchors, g.anchors, g.whole))
    if (into) into.groups.push(g)
    else plan.push({ anchors: g.anchors, groups: [g] })
  }
  return plan.map(p => p.groups)
}

/** A story's first reports (STORY_FOUNDERS), or a report in none */
export interface FounderRow extends AnchorReport {
  id: string
  at: number
}

/** The first reports of these stories (a story's id, or the id of a report in none: the report itself), oldest first */
export async function readFounders(roots: readonly string[]): Promise<Map<string, FounderRow[]>> {
  const ids = [...new Set(roots)].filter(r => /^[0-9a-f-]{36}$/i.test(r))
  const out = new Map<string, FounderRow[]>()
  if (ids.length === 0) return out
  const result = await db.raw(
    `SELECT r.root::text AS story, f.id::text AS id, f.title, trim(f.language) AS language, trim(f.country_code) AS country_code, f.created_at
       FROM unnest(?::uuid[]) AS r(root)
       CROSS JOIN LATERAL (
         SELECT id, title, language, country_code, created_at FROM signals
          WHERE story_id = r.root AND status IN ('verified', 'pending')
          ORDER BY created_at ASC, id ASC LIMIT ?
       ) f
     UNION ALL
     SELECT id::text, id::text, title, trim(language), trim(country_code), created_at FROM signals
      WHERE id = ANY(?::uuid[]) AND story_id IS NULL`,
    [ids, STORY_FOUNDERS, ids],
  )
  const rows = ((result as { rows?: Array<Record<string, unknown>> } | undefined)?.rows ?? [])
  for (const r of rows) {
    const story = String(r.story)
    const list = out.get(story) ?? []
    list.push({ id: String(r.id), title: typeof r.title === 'string' ? r.title : null, language: typeof r.language === 'string' ? r.language : null,
      country: typeof r.country_code === 'string' ? r.country_code : null, at: r.created_at ? new Date(r.created_at as string).getTime() : Number.NaN })
    out.set(story, list)
  }
  for (const list of out.values()) list.sort((a, b) => (a.at || 0) - (b.at || 0) || (a.id < b.id ? -1 : 1))
  return out
}

/** Joins the founders guard kept apart since the scraper started (joinSameEvent) */
export const founderGuard = { joins: 0, apart: 0 }

/**
 * joinStory, kept to each story's event (Dec 13, 2026): the stories of these reports, each with its first reports,
 * go together only as planJoin says; a report that fits none of them stays in no story or joins another such report.
 */
export async function joinSameEvent(ids: readonly string[]): Promise<number> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (unique.length < 2 || !(await ensureStoryIdColumn())) return 0
  const rows = await db('signals').whereIn('id', unique).select('id', 'story_id') as Array<{ id: string; story_id?: string | null }>
  const storyOf = new Map(rows.map(r => [String(r.id), r.story_id ? String(r.story_id) : null] as const))
  // (a report not read back, as a test's database gives it, is one in no story)
  const rootOf = new Map<string, string>()
  for (const id of unique) {
    const root = storyOf.get(id) ?? id
    if (!rootOf.has(root)) rootOf.set(root, id)
  }
  if (rootOf.size < 2) return 0
  const founders = await readFounders([...rootOf.keys()])
  const groups: JoinGroup[] = [...rootOf].map(([root, id]) => {
    const f = founders.get(root) ?? []
    const at = f.length > 0 && Number.isFinite(f[0]!.at) ? f[0]!.at : Number.POSITIVE_INFINITY
    return { root, id, at, whole: f.length >= 2, anchors: anchorsOf(f) }
  })
  founderGuard.joins++
  let changed = 0
  const plan = planJoin(groups)
  if (plan.length > 1) {
    founderGuard.apart++
    logger.info({ reports: unique.slice(0, 10), groups: plan.map(p => p.map(g => g.root)) }, 'Same story: kept apart by what their stories are about')
  }
  for (const together of plan) if (together.length >= 2) changed += await joinStory(together.map(g => g.id))
  return changed
}

/**
 * Two headlines' shared words and their share of all (isSameStory): a count both give is shared evidence; a count
 * only one gives says nothing against (early and later tolls, "Hurricane Simon strengthens" / "... into Category 4")
 */
function sharedWords(wordsA: ReadonlySet<string>, wordsB: ReadonlySet<string>): { shared: number; jaccard: number } {
  let shared = 0
  let all = 0
  for (const w of wordsA) {
    const both = wordsB.has(w)
    if (both) shared++
    if (both || !w.startsWith('#')) all++
  }
  for (const w of wordsB) if (!wordsA.has(w) && !w.startsWith('#')) all++
  return { shared, jaccard: shared / Math.max(1, all) }
}

/**
 * A headline's story words with its words of the news in English (cross-language.ts), for the translated look;
 * null when its language isn't one it reads
 */
export function translatedStoryWords(title: string, language: string | null | undefined): Set<string> | null {
  const lang = crossLanguage(language)
  return lang ? storyWords(inEnglishWords(title, lang)) : null
}

/** Two reports' translated story words, when they are in two different languages that cross-language.ts reads */
function translatedPair(a: CorrelationCandidate, b: CorrelationCandidate): [Set<string>, Set<string>] | null {
  const langA = crossLanguage(a.language)
  const langB = crossLanguage(b.language)
  if (!langA || !langB || langA === langB) return null
  return [storyWords(inEnglishWords(a.title ?? '', langA)), storyWords(inEnglishWords(b.title ?? '', langB))]
}

/**
 * A report's same-story matches, kept to one story (Oct 30, 2026: a report that matched reports of two
 * different stories joined them, and Spain's train crash and the drone strike on Dnipro's train station
 * became one story of 132 outlets, at the top of the day's most-reported). When the matches sit in two or
 * more stories, the one with the most matches leads (the earliest on a tie), and another story's matches
 * stay only when one of them is the same story as one of the leader's. Matches in no story yet stay.
 */
export function oneStory(matches: CorrelationCandidate[], storyOf: ReadonlyMap<string, string>): CorrelationCandidate[] {
  const byStory = new Map<string, CorrelationCandidate[]>()
  for (const m of matches) {
    const story = storyOf.get(m.id)
    if (story) byStory.set(story, [...(byStory.get(story) ?? []), m])
  }
  if (byStory.size <= 1) return matches
  const time = (m: CorrelationCandidate) => new Date(m.published_at).getTime() || 0
  const earliest = (ms: CorrelationCandidate[]) => Math.min(...ms.map(time))
  const [lead, ...others] = [...byStory.values()].sort((a, b) => b.length - a.length || earliest(a) - earliest(b))
  const dropped = new Set<string>()
  for (const other of others) {
    if (!other.some(m => lead!.some(x => isSameStory(m, x)))) for (const m of other) dropped.add(m.id)
  }
  return matches.filter(m => !dropped.has(m.id))
}

/**
 * Stories told in two languages and grouped as two (Dec 5, 2026; Devon: "The China tunnel fire appears twice in the
 * top 5, once in English (56 outlets) and once in Spanish (26 outlets)"): until the translated look, an event whose
 * headlines carry no names was one story in English and another in the other languages, and once each had its
 * reports, no new report needed to bridge them. This joins them: two stories that share two particular words of the
 * news in English (a tunnel and a toll; Nidal Hasan), joined when 2 or more of their reports in different languages
 * are one story by isSameStory. Run when the scraper starts and every few hours; a story already joined is one story,
 * so a run changes nothing twice.
 *
 * The biggest stories first (the ones the story list shows), each against the biggest that share its words; reports
 * in one language aren't compared (the word-for-word look did that as they came in), nor two that share fewer than
 * the 3 words both looks it uses need. Until the evening of Dec 5 the stories came in no order, two in the same
 * languages were skipped and every pair of reports was compared; the first run joined the tunnel fire and left Fort
 * Hood's Portuguese and French reports (18 outlets) a story of their own beside its English one (149).
 * Bounded: a word in more than 40 stories (or a year) doesn't pair stories, at most 100,000 comparisons and 5 million
 * word checks a run, and the reader gets its turn every 2,000.
 */
export interface StoryMember extends CorrelationCandidate {
  story: string
  /** The story's reports in the pass's hours (all of them, not only the members read) */
  size?: number
  /** The country the report is placed in (signals.country_code; join-meaning.ts) */
  country?: string | null
}

/** What a run of the joining pass did (kept in Redis for the status file: JOIN_RECORD_KEY) */
export interface JoinStats {
  stories: number
  members: number
  /** pairs of stories sharing two particular words, looked at */
  candidatePairs: number
  /** reports compared by isSameStory */
  comparisons: number
  /** a limit reached before every pair was looked at */
  capped: boolean
  pairs: number
}

const JOIN_WORD_MAX_STORIES = 40
const JOIN_MAX_COMPARISONS = 100_000
const JOIN_MAX_CHECKS = 5_000_000
/** The stories a run reads, the biggest, and the reports of each: the earliest and the latest in its hours */
const JOIN_MAX_STORIES = 1_500
const JOIN_MEMBERS_EACH_END = 12
export const JOIN_RECORD_KEY = 'scraper:join-languages:last'

/** Whether two word sets have 3 words in common (SAME_STORY_MIN_SHARED) */
function threeInCommon(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  let n = 0
  for (const w of a) if (b.has(w) && ++n >= SAME_STORY_MIN_SHARED) return true
  return false
}

export async function storiesToJoin(members: readonly StoryMember[], minMatches = 2,
  pause: () => Promise<void> = () => new Promise(resolve => setImmediate(resolve)),
  options: { maxComparisons?: number; maxChecks?: number; stats?: JoinStats } = {}): Promise<Array<[string, string]>> {
  const maxComparisons = options.maxComparisons ?? JOIN_MAX_COMPARISONS
  const maxChecks = options.maxChecks ?? JOIN_MAX_CHECKS
  const stats = options.stats ?? { stories: 0, members: 0, candidatePairs: 0, comparisons: 0, capped: false, pairs: 0 }
  // each story's reports in the languages the translated look reads, with their words as written and in English
  interface Read { m: StoryMember; lang: string; raw: Set<string>; english: Set<string> }
  const byStory = new Map<string, Read[]>()
  const size = new Map<string, number>()
  const keys = new Map<string, Set<string>>()
  let work = 0
  for (const m of members) {
    size.set(m.story, Math.max(size.get(m.story) ?? 0, m.size ?? 0))
    const lang = crossLanguage(m.language)
    if (!lang) continue
    const title = m.title ?? ''
    const english = translatedStoryWords(title, lang) ?? new Set<string>()
    const reads = byStory.get(m.story) ?? []
    reads.push({ m, lang, raw: storyWords(title), english })
    byStory.set(m.story, reads)
    const own = keys.get(m.story) ?? new Set<string>()
    for (const w of english) if (isParticular(w) && !/^#(?:19|20)\d{2}$/.test(w)) own.add(w)
    keys.set(m.story, own)
    if (++work % 2_000 === 0) await pause()
  }
  const index = new Map<string, Set<string>>()
  for (const [story, own] of keys) for (const w of own) index.set(w, (index.get(w) ?? new Set<string>()).add(story))
  for (const [story, reads] of byStory) size.set(story, Math.max(size.get(story) ?? 0, reads.length))
  const bigger = (x: string, y: string) => (size.get(y)! - size.get(x)!) || (x < y ? -1 : x > y ? 1 : 0)
  stats.stories = byStory.size
  stats.members = members.length
  const pairs: Array<[string, string]> = []
  const seen = new Set<string>()
  let checks = 0
  for (const story of [...byStory.keys()].sort(bigger)) {
    const common = new Map<string, number>()
    for (const w of keys.get(story) ?? []) {
      const stories = index.get(w)
      if (!stories || stories.size > JOIN_WORD_MAX_STORIES) continue
      for (const other of stories) if (other !== story) common.set(other, (common.get(other) ?? 0) + 1)
    }
    const others = [...common].filter(([, n]) => n >= 2).map(([other]) => other).sort(bigger)
    for (const other of others) {
      const pair = story < other ? `${story} ${other}` : `${other} ${story}`
      if (seen.has(pair)) continue
      seen.add(pair)
      stats.candidatePairs++
      let matches = 0
      compare: for (const a of byStory.get(story)!) {
        for (const b of byStory.get(other)!) {
          // reports in one language were compared word for word as they came in
          if (a.lang === b.lang) continue
          if (++work % 2_000 === 0) await pause()
          checks++
          // the first look and the translated look (the two this pass uses) both need 3 words in common
          if (!threeInCommon(a.english, b.english) && !threeInCommon(a.raw, b.raw)) continue
          stats.comparisons++
          if (isSameStory(a.m, b.m) && ++matches >= minMatches) break compare
        }
      }
      if (matches >= minMatches) pairs.push(story < other ? [story, other] : [other, story])
      if (stats.comparisons >= maxComparisons || checks >= maxChecks) {
        stats.capped = true
        stats.pairs = pairs.length
        return pairs
      }
    }
  }
  stats.pairs = pairs.length
  return pairs
}

/**
 * The reports of the biggest stories of the last `hours` (at most JOIN_MAX_STORIES stories of 3 reports or more),
 * each story's earliest and latest JOIN_MEMBERS_EACH_END: what the joining passes read (joinStoriesAcrossLanguages
 * here, joinStoriesByMeaning in join-meaning.ts). Empty when signals has no story_id column.
 */
export async function readStoryMembers(hours = 36): Promise<StoryMember[]> {
  if (!(await ensureStoryIdColumn())) return []
  const since = new Date(Date.now() - hours * 60 * 60 * 1000)
  const result = await db.raw(
    `WITH big AS (
       SELECT story_id, count(*) AS size FROM signals
        WHERE created_at >= ? AND story_id IS NOT NULL AND status IN ('verified', 'pending')
        GROUP BY story_id HAVING count(*) >= 3
        ORDER BY count(*) DESC, story_id
        LIMIT ?
     ), m AS (
       SELECT s.id, s.story_id::text AS story, b.size, s.title, s.category, s.severity, s.source_ids[1]::text AS source_id,
              s.original_urls[1] AS first_url, s.location_name, s.reliability_score, s.tags,
              COALESCE(s.event_time, s.created_at) AS published_at, trim(s.language) AS language,
              ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lng, trim(s.country_code) AS country_code,
              row_number() OVER (PARTITION BY s.story_id ORDER BY s.created_at ASC, s.id ASC) AS k_first,
              row_number() OVER (PARTITION BY s.story_id ORDER BY s.created_at DESC, s.id DESC) AS k_last
         FROM signals s JOIN big b ON b.story_id = s.story_id
        WHERE s.status IN ('verified', 'pending') AND s.created_at >= ?
     )
     SELECT * FROM m WHERE k_first <= ? OR k_last <= ?`,
    [since, JOIN_MAX_STORIES, since, JOIN_MEMBERS_EACH_END, JOIN_MEMBERS_EACH_END],
  )
  const rows = ((result as { rows?: Array<Record<string, unknown>> } | undefined)?.rows ?? [])
  return rows.map(r => ({ ...toCandidate(r), story: String(r.story), size: Number(r.size) || 0,
    country: typeof r.country_code === 'string' && /^[A-Za-z]{2}$/.test(r.country_code.trim()) ? r.country_code.trim().toUpperCase() : null }))
}

export async function joinStoriesAcrossLanguages(hours = 36, recordKey = JOIN_RECORD_KEY): Promise<number> {
  if (!(await ensureStoryIdColumn())) return 0
  const started = Date.now()
  const members = await readStoryMembers(hours)
  const stats: JoinStats = { stories: 0, members: 0, candidatePairs: 0, comparisons: 0, capped: false, pairs: 0 }
  let joined = 0
  const found = await storiesToJoin(members, 2, undefined, { stats })
  for (const [a, b] of found) {
    const one = members.find(m => m.story === a)
    const two = members.find(m => m.story === b)
    if (one && two) joined += await joinSameEvent([one.id, two.id])
  }
  // what the run did, for the status file (scripts/ops-status.sh, scraper_process: join_languages)
  // ...with the story pairs it found (before joining), for the join-frequency shadow test (join-shadow.ts, Dec 23, 2026)
  const record = { at: new Date().toISOString(), hours, ...stats, joined, ms: Date.now() - started,
    found: found.slice(0, 200) }
  await redis.setex(recordKey, 7 * 24 * 60 * 60, JSON.stringify(record)).catch(() => undefined)
  logger.info(record, 'Stories across languages: joining pass done')
  return joined
}

/** The story each of these signals is in (only those in one) */
async function storiesOf(ids: string[]): Promise<Map<string, string>> {
  if (ids.length < 2 || !(await ensureStoryIdColumn())) return new Map()
  const rows = await db('signals').whereIn('id', ids).whereNotNull('story_id').select('id', 'story_id') as Array<{ id: string; story_id: string }>
  return new Map(rows.map(r => [String(r.id), String(r.story_id)]))
}

/**
 * Whether two reports of an event tied to a spot (PLACE_BOUND_CATEGORIES: an
 * earthquake off Aomori and one off Fukuoka) are too far apart on the map to
 * be one event. Only when both are pinned to more than a country and their
 * headlines don't name the same place: a report's map point is often its
 * outlet's home city (Lagos or Abuja for Nigerian papers, Chennai or New
 * Delhi for Indian ones) or a word read as a place ("French side" as French
 * Guiana, "Knowledge Centre" as Centre-Val de Loire). Until Oct 16, 2026 every
 * pair of reports more than 300 km apart was turned down: in 30 hours of
 * reports that was the only reason 566 pairs from independent outlets were
 * turned down, and of 180 of them read by hand, 166 (92%) were one story told
 * by two outlets. Ledger's cross-check still reads every story this verifies.
 */
export function farApartEvents(a: CorrelationCandidate, b: CorrelationCandidate, sameNamedPlace = false): boolean {
  if (sameNamedPlace) return false
  if (!PLACE_BOUND_CATEGORIES.has(a.category) && !PLACE_BOUND_CATEGORIES.has(b.category)) return false
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return false
  if (countryLevelPlace(a.location_name) || countryLevelPlace(b.location_name)) return false
  return haversineKm(a.lat, a.lng, b.lat, b.lng) > SAME_STORY_RADIUS_KM
}

/**
 * Whether a report's place is only a country ("Spain", "United Kingdom",
 * "DR Congo"), pinned at its capital: such a point says nothing about where
 * in the country the story happened
 */
export function countryLevelPlace(name: string | null | undefined): boolean {
  if (!name || findGazetteerPlace(name)) return false
  const { countries, rest } = splitPlaces(name)
  return countries.length > 0 && !/\p{L}/u.test(rest.replace(/\b(?:and|the|of)\b/gi, ''))
}

/** Words that open a headline with a colon as a label, not a name ("Breaking:", "Watch:") */
const HEADLINE_LABELS = new Set(['breaking', 'watch', 'video', 'videos', 'live', 'update', 'updated', 'opinion', 'analysis',
  'exclusive', 'explainer', 'explained', 'photos', 'pictures', 'gallery', 'editorial', 'report', 'news', 'just', 'listen',
  'podcast', 'interview', 'review', 'factbox', 'timeline', 'revealed', 'confirmed', 'official', 'urgent', 'alert', 'flash',
  'developing', 'latest', 'recap', 'quiz', 'poll', 'comment', 'letters', 'obituary'])

/** A headline as namesDiffer reads it: curly apostrophes straight, dotted acronyms one word ("U.S." is "US") */
function tidyHeadline(t: string): string {
  return t.replace(/[\u2018\u2019]/g, "'").replace(/(?<![\p{L}.])(?:\p{Lu}\.){2,}/gu, m => m.replace(/\./g, ''))
}
const tidy = tidyHeadline

/** Particles inside a name ("Lula da Silva", "Ursula von der Leyen") */
const NAME_PARTICLES = new Set(['da', 'de', 'do', 'dos', 'das', 'del', 'della', 'di', 'van', 'von', 'der', 'den', 'al', 'el', 'bin', 'ibn', 'la', 'le'])

/**
 * The name a headline opens with, when it is one (Nov 10, 2026). The first word's capital tells nothing, so
 * only: a hyphenated name ("Ramos-Horta"), a name of two or more capitalised words in a headline whose other
 * words aren't ("Xanana Gusmão meets …"), one with a capital inside ("McCarthy"), a possessive ("Putin's envoy
 * …") and an acronym ("NATO warns …"). An acronym is its own kind: "UN" and "United Nations" are one body. A
 * one-word name ("Putin meets …") can't be told from a word ("Gunmen kill …") and isn't read.
 */
export function leadName(title: string): { kind: 'name' | 'acronym'; words: string[] } | null {
  const words = tidy(title).split(/\s+/).filter(Boolean)
  const bare = (w: string) => w.replace(/[,;:.!?"”]+$/u, '')
  const parts = (w: string) => w.replace(/'s$/u, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(x => x.toLowerCase())
  const first = bare(words[0] ?? '')
  if (/^\p{Lu}{2,}$/u.test(first)) return { kind: 'acronym', words: [first.toLowerCase()] }
  if (/^\p{Lu}[\p{L}']*-\p{Lu}/u.test(first) || /^\p{Lu}\p{Ll}+\p{Lu}/u.test(first) || /^\p{Lu}\p{L}+'s$/u.test(first)) {
    return { kind: 'name', words: parts(first) }
  }
  const run: string[] = []
  for (const w of words.slice(0, 5)) {
    const b = bare(w)
    if (/^\p{Lu}\p{Ll}/u.test(b)) run.push(b)
    else if (run.length > 0 && NAME_PARTICLES.has(b)) continue
    else break
    if (b !== w) break
  }
  const rest = words.slice(run.length).filter(w => /^\p{L}/u.test(w) && w.length > 3)
  return run.length >= 2 && rest.some(w => /^\p{Ll}/u.test(w)) ? { kind: 'name', words: run.flatMap(parts) } : null
}

/**
 * Whether each headline names someone or somewhere the other doesn't: a
 * capitalised word (not the first word) missing from the other headline.
 * Two stories that share a headline template but differ in that name
 * ("Russia launches drone attack on Kyiv" / "... on Odesa") collide on the
 * scraper's topic hash, so merged articles must pass this too. A first word
 * ending in a colon is a name too ("Benue: Gunmen kill 12 …" / "Delta: …",
 * Nigerian outlets' style, matched as one story in the April–May repair of
 * Oct 22, 2026), unless it is a label ("Breaking:"). Two headlines that open
 * with two names, neither in the other headline, tell of what two people did
 * (leadName, Nov 10, 2026): "Xanana Gusmão meets Prabowo in Jakarta" and
 * "Ramos-Horta meets Prabowo in Jakarta" had passed for one story.
 */
export function namesDiffer(a: string, b: string): boolean {
  const names = (t: string) => {
    const words = tidy(t).split(/\s+/).filter(Boolean)
    const first = words[0] ?? ''
    const lead = /^\p{Lu}[\p{L}\p{N}'-]*:$/u.test(first) && !HEADLINE_LABELS.has(first.slice(0, -1).toLowerCase()) ? [first.slice(0, -1)] : []
    return new Set(
      [...lead, ...words.slice(1)]
        .flatMap(w => w.replace(/'s\b/g, '').split(/[^\p{L}\p{N}]+/u))
        .filter(w => /^\p{Lu}/u.test(w) && w.length > 1)
        .map(w => w.toLowerCase()),
    )
  }
  const words = (t: string) => new Set(tidy(t).toLowerCase().replace(/'s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean))
  const [wa, wb] = [words(a), words(b)]
  const [la, lb] = [leadName(a), leadName(b)]
  if (la && lb && la.kind === lb.kind && !la.words.some(w => wb.has(w)) && !lb.words.some(w => wa.has(w))) return true
  const [na, nb] = [names(a), names(b)]
  const onlyA = [...na].some(n => !wb.has(n))
  const onlyB = [...nb].some(n => !wa.has(n))
  return onlyA && onlyB
}

// ─── CORRELATION TYPE DETERMINATION ──────────────────────────────────────────

function determineCorrelationType(
  a: CorrelationCandidate,
  b: CorrelationCandidate,
): CorrelationType {
  const geo = geoScore(a, b)
  const causal = causalScore(a, b)
  const temporal = temporalScore(a, b)
  const keyword = keywordScore(a, b)

  const factors = [
    geo > 0.5 ? 1 : 0,
    causal > 0.5 ? 1 : 0,
    temporal > 0.5 ? 1 : 0,
    keyword > 0.3 ? 1 : 0,
  ].reduce((sum, v) => sum + v, 0)

  if (factors >= 3) return 'multi_factor'
  if (causal >= 0.8) return 'causal_chain'
  if (geo >= 0.7 && temporal >= 0.5) return 'geo_temporal'
  return 'keyword_overlap'
}

// ─── CLUSTER MANAGEMENT ──────────────────────────────────────────────────────

function generateClusterId(): string {
  const ts = Date.now().toString(36)
  const rand = createHash('md5').update(Math.random().toString()).digest('hex').slice(0, 8)
  return `evt_${ts}_${rand}`
}

async function findExistingCluster(signalIds: string[]): Promise<string | null> {
  for (const id of signalIds) {
    const clusterId = await redis.get(`correlation:signal:${id}`)
    if (clusterId) return clusterId
  }
  return null
}

async function createCluster(
  primary: CorrelationCandidate,
  correlations: Array<{ candidate: CorrelationCandidate; score: number; type: CorrelationType }>,
): Promise<EventCluster> {
  const clusterId = generateClusterId()
  const allSignals = [primary, ...correlations.map(c => c.candidate)]

  // Determine primary signal (highest severity, then highest reliability)
  const sorted = [...allSignals].sort((a, b) => {
    const sevDiff = (SEVERITY_ORDER[b.severity] ?? 0) - (SEVERITY_ORDER[a.severity] ?? 0)
    if (sevDiff !== 0) return sevDiff
    return b.reliability_score - a.reliability_score
  })

  const primarySignal = sorted[0] ?? primary
  const avgScore = correlations.reduce((sum, c) => sum + c.score, 0) / correlations.length

  // Determine overall correlation type
  const typeCounts: Record<string, number> = {}
  for (const c of correlations) {
    typeCounts[c.type] = (typeCounts[c.type] ?? 0) + 1
  }
  const dominantType = Object.entries(typeCounts).sort((a, b) => b[1] - a[1])[0]?.[0] as CorrelationType ?? 'keyword_overlap'

  const cluster: EventCluster = {
    cluster_id: clusterId,
    primary_signal_id: primarySignal.id,
    signal_ids: allSignals.map(s => s.id),
    categories: [...new Set(allSignals.map(s => s.category))],
    // Only real source keys count: an unknown source is not an independent one
    sources: [...new Set(allSignals.map(s => s.source_id).filter(Boolean))],
    severity: primarySignal.severity,
    correlation_type: dominantType,
    correlation_score: avgScore,
    created_at: new Date().toISOString(),
  }

  await persistCluster(cluster)
  return cluster
}

async function extendCluster(
  existingClusterId: string,
  newSignal: CorrelationCandidate,
  correlations: Array<{ candidate: CorrelationCandidate; score: number; type: CorrelationType }>,
): Promise<EventCluster> {
  const raw = await redis.get(`correlation:cluster:${existingClusterId}`)
  if (!raw) {
    // Cluster expired, create new one
    return createCluster(newSignal, correlations)
  }

  const existing = JSON.parse(raw) as EventCluster

  // Don't exceed max cluster size
  if (existing.signal_ids.length >= MAX_CLUSTER_SIZE) {
    return existing
  }

  // Add new signal
  if (!existing.signal_ids.includes(newSignal.id)) {
    existing.signal_ids.push(newSignal.id)
  }

  // Update categories and sources
  existing.categories = [...new Set([...existing.categories, newSignal.category])]
  existing.sources = [...new Set([...existing.sources, newSignal.source_id].filter(Boolean))]

  // Update severity if new signal is higher
  if ((SEVERITY_ORDER[newSignal.severity] ?? 0) > (SEVERITY_ORDER[existing.severity] ?? 0)) {
    existing.severity = newSignal.severity
    existing.primary_signal_id = newSignal.id
  }

  // Update correlation score (rolling average)
  const avgNew = correlations.reduce((sum, c) => sum + c.score, 0) / correlations.length
  existing.correlation_score = (existing.correlation_score + avgNew) / 2

  // Upgrade type to multi_factor if categories > 2
  if (existing.categories.length >= 3) {
    existing.correlation_type = 'multi_factor'
  }

  await persistCluster(existing)
  return existing
}

async function persistCluster(cluster: EventCluster): Promise<void> {
  const pipeline = redis.pipeline()

  // Store cluster data
  pipeline.setex(
    `correlation:cluster:${cluster.cluster_id}`,
    CORRELATION_TTL,
    JSON.stringify(cluster)
  )

  // Map each signal to its cluster
  for (const signalId of cluster.signal_ids) {
    pipeline.setex(`correlation:signal:${signalId}`, CORRELATION_TTL, cluster.cluster_id)
  }

  // Store in sorted set for recent cluster lookups
  pipeline.zadd('correlation:recent', Date.now().toString(), cluster.cluster_id)

  // Trim old entries from recent set (keep last 1000)
  pipeline.zremrangebyrank('correlation:recent', 0, -1001)

  await pipeline.exec()
}

// ─── RELIABILITY BOOST ───────────────────────────────────────────────────────

/**
 * Corroboration: a signal and the other outlets' reports of the same story
 * (see isSameStory) gain reliability and, at 0.65 or above, move from pending
 * to verified. Only that group is touched, never a whole cluster of related
 * signals. A signal is boosted only when the number of independent outlets
 * reporting it grows (tracked in source_count), so repeat matches can't
 * ratchet its reliability up.
 */
async function applyCorroborationBoost(
  signal: CorrelationCandidate,
  sameStory: CorrelationCandidate[],
): Promise<void> {
  const group = [signal, ...sameStory]
  // Copies of one article on sister sites, or a wire headline reprinted word
  // for word, are one outlet (pipeline/independence.ts)
  const uniqueSources = countIndependentOutlets(group)
  if (uniqueSources < 2) return // Need 2+ independent outlets

  const ids = group.map(s => s.id)
  try {
    // Boost only signals whose count of independent outlets just went up
    const boosted = await db('signals')
      .whereIn('id', ids)
      .where(function () {
        this.whereNull('source_count').orWhere('source_count', '<', uniqueSources)
      })
      .update({
        // The outlets it gained: from its stored count (old value) to uniqueSources
        reliability_score:    corroboratedReliabilitySql('? - COALESCE(source_count, 1)', [uniqueSources]),
        source_count:         uniqueSources,
        last_corroborated_at: db.raw('NOW()'),
      })

    // Promote pending → verified when corroboration pushes the score above the
    // threshold: independent outlets reporting the same story is what verifies
    // a signal that started as pending (single source).
    const promoted = await db('signals')
      .whereIn('id', ids)
      .where('status', 'pending')
      .where('source_count', '>=', 2)
      .where('reliability_score', '>=', 0.65) // lower threshold for corroborated signals
      .update({
        status:      'verified',
        verified_at: db.raw('NOW()'),
      })
      .returning('id') as Array<{ id: string }>

    // Ledger's cross-check: Claude reads the reports of a story that just
    // turned verified and records whether they're one event; when they aren't,
    // the ones promoted here go back to pending (pipeline/crosscheck.ts)
    if (promoted.length > 0) crossCheckLater(ids, [], promoted.map(r => r.id))
    // the search index keeps the status a report had when new (reindex.ts)
    if (promoted.length > 0) reindexLater(promoted.map(r => r.id))

    // With the outlets counted, the single-source severity cap lifts: each
    // report gets the severity its own words earn, up to what the count allows
    const rows = await db('signals').whereIn('id', ids)
      .select('id', 'title', 'summary', 'category', 'severity', 'language', db.raw(`${readLoweredSql()} AS read_lowered`)) as SeverityRow[]
    let raised = 0
    for (const row of rows) {
      const severity = liftedSeverity(row, uniqueSources)
      if (!severity) continue
      await db('signals').where('id', row.id).update({ severity })
      raised++
    }

    // Every member gets the group's article links, so each signal page can
    // show all the outlets that reported the story ("Reported by N outlets"),
    // not only its own link
    const urls = [...new Set(group.map(s => s.url).filter((u): u is string => typeof u === 'string' && u.length > 0))]
    if (urls.length >= 2) {
      await db('signals')
        .whereIn('id', ids)
        .update({
          original_urls: db.raw(
            'original_urls || ARRAY(SELECT u FROM unnest(?::text[]) AS u WHERE u <> ALL(original_urls))',
            [urls.slice(0, MAX_CLUSTER_SIZE)],
          ),
        })
    }

    // One story id for the group, so the feed can show it as one story
    const joined = await joinSameEvent(ids).catch(err => {
      logger.warn({ err, signal_id: signal.id }, 'Failed to join signals into one story')
      return 0
    })

    logger.info({
      signal_id:      signal.id,
      matches:        sameStory.map(s => s.id).slice(0, 10),
      unique_sources: uniqueSources,
      boosted_count:  boosted,
      promoted_count: promoted.length,
      severity_raised: raised,
      joined_story:   joined,
    }, 'Same story from %d outlets', uniqueSources)
  } catch (err) {
    logger.warn({ err, signal_id: signal.id }, 'Failed to apply corroboration boost')
  }
}

/**
 * A report that was dropped as a duplicate (near-identical headline within 6
 * hours, see dedup.claimCrossSource) is still evidence when another outlet
 * published it. If it describes the same story (isSameStory) and its outlet
 * hasn't been counted yet, credit the existing signal with it: one more
 * source, a reliability boost, and verified once it qualifies. Returns
 * whether the signal was credited.
 */
export async function corroborateWithDuplicate(
  existingId: string,
  incoming: Pick<CorrelationCandidate, 'title' | 'category' | 'severity' | 'source_id' | 'lat' | 'lng' | 'published_at'> & { url: string | null },
): Promise<boolean> {
  const row = await db('signals').where('id', existingId).first(
    'id', 'title', 'category', 'severity', 'source_ids', 'original_urls',
    db.raw('COALESCE(event_time, created_at) as published_at'),
    db.raw('ST_Y(location::geometry) as lat'),
    db.raw('ST_X(location::geometry) as lng'),
  ) as Record<string, unknown> | undefined
  if (!row) return false

  // Already counted? Compare with every source id and every website stored on the signal
  const storedIds = Array.isArray(row.source_ids) ? row.source_ids.map(String) : []
  const storedUrls = Array.isArray(row.original_urls) ? row.original_urls.map(String) : []
  const counted = new Set([...storedIds, ...storedUrls.map(hostOf)].filter(Boolean))
  const incomingHost = hostOf(incoming.url)
  if (!incoming.source_id || counted.has(incoming.source_id) || (incomingHost && counted.has(incomingHost))) return false
  // A copy of the held report (same article slug, or the same headline word for
  // word) is the same reporting on another website, not independent evidence
  if (isCopyOf({ url: incoming.url, title: incoming.title }, { urls: storedUrls, title: typeof row.title === 'string' ? row.title : null })) return false

  const existing = toCandidate({ ...row, source_id: storedIds[0] ?? null, first_url: storedUrls[0] ?? null, location_name: null, reliability_score: 0, tags: [] })
  if (!isSameStory(existing, { ...existing, ...incoming, id: 'incoming' })) return false

  const update: Record<string, unknown> = {
    source_count:         db.raw('GREATEST(COALESCE(source_count, 1), 1) + 1'),
    reliability_score:    corroboratedReliabilitySql('1'),
    last_corroborated_at: db.raw('NOW()'),
  }
  if (incoming.url) update.original_urls = db.raw('array_append(COALESCE(original_urls, ARRAY[]::text[]), ?)', [incoming.url])
  await db('signals').where('id', existingId).update(update)

  const promoted = await db('signals')
    .where('id', existingId)
    .where('status', 'pending')
    .where('source_count', '>=', 2)
    .where('reliability_score', '>=', 0.65)
    .update({ status: 'verified', verified_at: db.raw('NOW()') })

  if (promoted > 0) crossCheckLater([existingId], [{ title: incoming.title }], [existingId])
  if (promoted > 0) reindexLater([existingId])

  logger.info({
    signal_id: existingId,
    outlet:    incoming.source_id,
    promoted,
  }, 'Duplicate report from another outlet corroborated a signal')
  return true
}

/**
 * A later article from a new outlet joined a story through the scraper's
 * topic hash (processArticleGroup) and was already counted as a source. The
 * topic hash only compares the first five long words, so this checks the
 * article really is the same story (isSameStory, and no name only one of the
 * headlines has) before the story gains reliability and, once it qualifies,
 * verified. Returns whether it confirmed the story.
 */
export async function confirmMergedArticle(
  signalId: string,
  incoming: Pick<CorrelationCandidate, 'title' | 'source_id' | 'published_at'>,
  /** crossCheck false: no Claude cross-check of what this verifies (second-outlet.ts past its daily share) */
  opts: { crossCheck?: boolean } = {},
): Promise<boolean> {
  const row = await db('signals').where('id', signalId).first(
    'id', 'title', 'category', 'severity', 'source_ids', 'original_urls',
    db.raw('COALESCE(event_time, created_at) as published_at'),
    db.raw('ST_Y(location::geometry) as lat'),
    db.raw('ST_X(location::geometry) as lng'),
  ) as Record<string, unknown> | undefined
  if (!row) return false

  const storedIds = Array.isArray(row.source_ids) ? row.source_ids.map(String) : []
  const storedUrls = Array.isArray(row.original_urls) ? row.original_urls.map(String) : []
  const held = toCandidate({ ...row, source_id: storedIds[0] ?? null, first_url: storedUrls[0] ?? null, location_name: null, reliability_score: 0, tags: [] })
  const article: CorrelationCandidate = { ...held, ...incoming, id: 'incoming', lat: null, lng: null }
  if (!isSameStory(held, article) || namesDiffer(held.title, article.title)) return false

  await db('signals').where('id', signalId).update({
    reliability_score:    corroboratedReliabilitySql('1'),
    last_corroborated_at: db.raw('NOW()'),
  })
  const promoted = await db('signals')
    .where('id', signalId)
    .where('status', 'pending')
    .where('source_count', '>=', 2)
    .where('reliability_score', '>=', 0.65)
    .update({ status: 'verified', verified_at: db.raw('NOW()') })

  if (promoted > 0 && opts.crossCheck !== false) crossCheckLater([signalId], [{ title: incoming.title }], [signalId])
  if (promoted > 0) reindexLater([signalId])

  logger.info({ signal_id: signalId, outlet: incoming.source_id, promoted },
    'Merged article from another outlet confirmed a story')
  return true
}

// ─── API: GET CORRELATED SIGNALS ─────────────────────────────────────────────

/**
 * Get the event cluster for a given signal (if any).
 * Used by the API to show "Related signals" on detail pages.
 */
export async function getClusterForSignal(signalId: string): Promise<EventCluster | null> {
  const clusterId = await redis.get(`correlation:signal:${signalId}`)
  if (!clusterId) return null

  const raw = await redis.get(`correlation:cluster:${clusterId}`)
  if (!raw) return null

  return JSON.parse(raw) as EventCluster
}

/**
 * Get recent event clusters, ordered by creation time.
 */
export async function getRecentClusters(limit: number = 20): Promise<EventCluster[]> {
  const clusterIds = await redis.zrevrange('correlation:recent', 0, limit - 1)
  if (clusterIds.length === 0) return []

  const pipeline = redis.pipeline()
  for (const id of clusterIds) {
    pipeline.get(`correlation:cluster:${id}`)
  }
  const results = await pipeline.exec()
  if (!results) return []

  return results
    .map(([err, val]) => (err || !val) ? null : JSON.parse(val as string) as EventCluster)
    .filter((c): c is EventCluster => c !== null)
}

// ─── HELPER FUNCTIONS ────────────────────────────────────────────────────────

/**
 * Haversine distance in kilometers.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371 // Earth radius in km
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

function toRad(deg: number): number {
  return deg * (Math.PI / 180)
}

/** Category family grouping for partial causal matching (uses actual DB enum values) */
function getCategoryFamily(category: string): string | null {
  const families: Record<string, string> = {
    conflict:    'security',
    security:    'security',
    geopolitics: 'security',
    elections:   'political',
    culture:     'political',
    climate:     'environment',
    disaster:    'environment',
    science:     'science_tech',
    technology:  'science_tech',
    space:       'science_tech',
    health:      'health',
    economy:     'economy',
    breaking:    'breaking',  // breaking is its own family — correlates via other factors
    sports:      'sports',
    other:       'other',
  }
  return families[category] ?? null
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'must', 'shall', 'can', 'need', 'dare',
  'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'as',
  'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'and', 'but', 'or', 'nor', 'not', 'so', 'yet', 'both', 'either',
  'neither', 'each', 'every', 'all', 'any', 'few', 'more', 'most',
  'other', 'some', 'such', 'no', 'only', 'own', 'same', 'than',
  'too', 'very', 'just', 'because', 'if', 'when', 'while', 'that',
  'this', 'these', 'those', 'it', 'its', 'new', 'up', 'out', 'over',
  'reports', 'reported', 'says', 'said', 'according', 'update', 'alert',
])

function extractSignificantWords(text: string): Set<string> {
  return new Set(
    text.toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .split(/\s+/)
      .filter(w => w.length >= 3 && !STOP_WORDS.has(w))
  )
}

function intersection<T>(a: Set<T>, b: Set<T>): Set<T> {
  const result = new Set<T>()
  for (const item of a) {
    if (b.has(item)) result.add(item)
  }
  return result
}

function union<T>(a: Set<T>, b: Set<T>): Set<T> {
  const result = new Set(a)
  for (const item of b) result.add(item)
  return result
}
