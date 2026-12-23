/**
 * A bigger town list (Dec 7, 2026; Devon chose "Bigger town list" from the map roadmap that morning). The gazetteer
 * knows about 6,100 towns and provinces (world-gazetteer.ts, from Natural Earth): a story in a town it doesn't know is
 * pinned at its country's capital, and when the editor names such a town ("Tismana, Romania") the story gets no pin
 * at all (editor.ts editorPlace; on Nov 28, 2026 half the editor's misses were such towns). Wikidata, whose data is
 * free to use with no conditions (CC0), knows every country's towns, districts and provinces and how many people live
 * in each: the collector asks its public query service for one country's places of at least 5,000 people (the
 * 20,000 largest) and then their names, one country every 10 minutes, those the stories need first, and keeps each
 * list for 30 days. (Dec 7 evening: the first way of asking, places and names together, ran out of time for every
 * country; each query was timed on the live service before the second: placesQuery.)
 *
 * THE LIVE PATH (written Dec 9, 2026, with Devon's OK; off until TOWNS_LIVE is true, after a fresh check of 50 records
 * clears his bar): a record that found a town moves its story's pin there (moveStoryPin), but only while the story
 * still sits where the record found it, so a pin anything else has moved since is left as it is.
 *
 * RECORDING FIRST (TOWNS_LIVE false): no pin changes. For each new story pinned at its country (index.ts) and each
 * story the editor places in a town the gazetteer doesn't know (editor.ts), it records the town it would pin and
 * what said so (a word of place before the name, "in Tismana"; a dateline; the editor's answer), read in
 * /ops-status.json (pipeline.claude.towns) before any pin is changed. The checks wait in memory and run once a minute,
 * off the stories' path: nothing here slows a story down or touches Redis from it.
 */

import { db } from '../lib/postgres'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'
import { countryNameOf } from './world-countries'
import { reindexLater } from './reindex'
import { mentionedCountries, findGazetteerPlace, countryPin } from './geo'
import { partOfAName, betweenNames, afterAName, titleCaseAround, wordAfter, startsUpper } from './place-words'

/** Pins change only once the records were read (Devon's bar for pins: at least 9 in 10 right) */
export const TOWNS_LIVE = false
/** Whether pins move now (TOWNS_LIVE; the tests turn it on) */
let live: boolean = TOWNS_LIVE

export const MIN_PEOPLE = 5_000
/** Places kept per country: all of the United States' 16,060 with 5,000 people or more (6,000 kept only those of 23,000 up) */
export const MAX_PLACES = 20_000
/**
 * A country with more items than this is read from the world's places with enough people, a band of people at a
 * time (placesQuery): read from its own items, Ukraine's 235,000 took 6 seconds here but 73 seconds from the server
 * (Dec 7 evening), past the service's minute
 */
const MANY_ITEMS = 50_000
/**
 * The bands of people the world's places are read in, from the smallest asked for: each holds 36,000 to 60,000 of the
 * world's population figures (Dec 7: 50,391 from 5,000 to 7,000, 42,848 to 10,000, 57,603 to 18,000, 40,069 to 30,000,
 * 35,864 to 60,000, 60,422 above), a sixth of the 287,000 the United States' list read at once and timed out on
 */
const BANDS = [5_000, 7_000, 10_000, 18_000, 30_000, 60_000]
/** A country whose places took too long, read from the places with enough people, is asked again for bigger places only */
const BIGGER = [5_000, 18_000, 60_000]
const ENDPOINT = 'https://query.wikidata.org/sparql'
const USER_AGENT = 'WorldPulse/1.0 (https://world-pulse.io)'
const ASK_TIMEOUT_MS = 75_000
/** A failure after this long is the query running out of time (the service stops one at about a minute) */
const SLOW_MS = 45_000
/** A quick 502, 503 or 504, or an answer cut off or garbled on the way, is asked twice more: after these waits */
const AGAIN_MS = [5_000, 30_000]
/**
 * After each ask, a wait twice as long as it took and at least this: the service allows a client about a minute of
 * queries a minute, and answered "429, too many" after the server's first runs (Dec 7: 75 and 73 seconds back to back,
 * then Australia's list) and once to this side's own tests with a wait as long as each ask. 5 seconds since Dec 7,
 * 9:30 PM ET: with 2, the quick asks for names went about 20 a minute, and Bangladesh's (7:38 PM, refused in 14 ms)
 * and the United States' (8:44 PM) were refused partway, each stopping every list for an hour
 */
const ASK_GAP_MS = 5_000
/** Countries asked per run (every 10 minutes) */
const PER_RUN = 1
/** Names are asked for this many places at a time */
const NAMES_PER_ASK = 250
const REFRESH_AFTER_MS = 30 * 86_400_000
const LIST_TTL_S = 45 * 86_400
/**
 * A country that failed waits 6 hours, an hour when the service was only busy or an answer was lost on the way (an
 * error that came quickly); a refusal (429, 403) stops all asking for an hour, or as long as asked
 */
const RETRY_S = 6 * 3_600
const BUSY_RETRY_S = 3_600
const PAUSE_S = 3_600
/** The status keeps the last failures */
const FAILS_KEPT = 6

const LIST_KEY = (cc: string) => `wdtowns:v1:${cc}`
const META_KEY = 'wdtowns:v1:meta'          // hash: country → {at, places, people, ms, items, byPeople, qids, langs}
const SIZE_KEY = 'wdtowns:v1:size3'         // hash: country → the smallest place asked for (BIGGER)
const BANDS_KEY = 'wdtowns:v1:bands3'       // hash: country → "1": read in bands of people though it has few items
const WANTED_KEY = 'wdtowns:v1:wanted'      // sorted set: country → checks that found no list
/**
 * A country that failed, waiting (wait4 since Dec 7 evening: the United States' garbled names had it waiting 6 hours
 * under wait3, which is left to end on its own, so it is asked for again at the first run)
 */
const RETRY_KEY = (cc: string) => `wdtowns:v1:wait4:${cc}`
/**
 * A country's places, read, and the names asked for so far, kept 6 hours when an ask for names failed: the next try
 * asks for the rest of the names only (the United States' places take 7 asks of the service's heaviest, its names 65)
 */
const FOUND_KEY = (cc: string) => `wdtowns:v1:found4:${cc}`
const FOUND_TTL_S = 6 * 3_600
/**
 * The keys the first two ways of asking kept the same in (wdtowns:v1:people and :size, wdtowns:v1:retry:<CC> and
 * :wait:<CC>): their failures came from the way of asking, so their bigger sizes are dropped and their waits left to
 * end on their own (by Dec 8)
 */
const OLD_SIZE_KEYS = ['wdtowns:v1:people', 'wdtowns:v1:size']
const PAUSE_KEY = 'wdtowns:v1:pause'
const LOCK_KEY = 'wdtowns:v1:lock'
const STATUS_KEY = 'wdtowns:v1:status'
const RECORDS_KEY = 'wdtowns:v1:shadow'     // list, newest first
const RECORDS_KEPT = 300
const COUNTS_KEY = (day: string) => `wdtowns:v1:counts:${day}`

/** Codes WorldPulse uses that aren't ISO 3166 (Wikidata's P297): Kosovo */
const COUNTRY_ITEMS: Record<string, string> = { XK: 'Q1246' }

// ─── NAMES ──────────────────────────────────────────────────────────────────

const UNACCENTED: Record<string, string> = { ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i', ß: 'ss' }
/** Scripts written without spaces between words: their names can't be found as whole words, so they aren't kept */
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u
const LATIN = /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+$/u

/**
 * A name as the lists keep it and texts are read: as written (capitals count, "Union" the town isn't "union"), without
 * accents in the Latin script but ñ ("Bogotá" and "Bogota" alike, "Peña" not "Pena"), hyphens as spaces ("Saint-Denis"),
 * without full stops ("St. Louis", "St Louis") and with one kind of apostrophe; "" for a name that can't be kept
 */
export function townKey(name: string): string {
  let s = name.normalize('NFC').replace(/[’ʼ‘`´]/g, "'").replace(/[-‐‑‒–—]/g, ' ').replace(/\./g, '')
  if (LATIN.test(s.replace(/\s/g, ''))) {
    s = s.replace(/ñ/g, '\uE000').replace(/Ñ/g, '\uE001').normalize('NFD').replace(/\p{Mn}/gu, '')
      .replace(/[øØłŁđĐıß]/g, ch => UNACCENTED[ch]!).replace(/\uE000/g, 'ñ').replace(/\uE001/g, 'Ñ')
  }
  return s.replace(/\s+/g, ' ').trim()
}

/** Words that end a district's or a province's name: "Gorj County" is found as "Gorj" too */
const AREA_WORD = /\s+(?:County|Province|Region|District|Oblast|Raion|Governorate|Prefecture|Department|Municipality|Municipal District|Regency|Division|Subdistrict|Sub district|Tehsil|Taluka|Commune|Krai|Okrug|Voivodeship|Canton|Parish|Shire|Borough|Township)$/

/** Words that are names of things more often than places: never matched in a text by themselves (a list's own words) */
const NOT_ALONE = new Set([
  'union', 'victoria', 'liberty', 'progress', 'hope', 'unity', 'independence', 'freedom', 'republic', 'nation',
  'central', 'north', 'south', 'east', 'west', 'new', 'old', 'saint', 'santa', 'san', 'sao', 'city', 'town', 'village',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february', 'march', 'april',
  'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'president', 'police', 'army',
  'concepcion', 'trinidad', 'esperanza', 'paz', 'libertad', 'progreso', 'victoria', 'providencia', 'florida', 'mercedes',
  'dolores', 'pilar', 'rosario', 'carmen', 'guadalupe', 'soledad', 'asuncion', 'merced', 'salvador', 'jesus', 'maria',
  // what's left of an area's name without its last word ("Capital District", "Northern Region", "Lake County", "Love
  // County"): words, not places (Dec 7 evening, the United States', United Kingdom's and India's lists)
  'capital', 'northern', 'southern', 'eastern', 'western', 'upper', 'lower', 'greater', 'metropolitan', 'coastal',
  'national', 'federal', 'special', 'autonomous', 'middle', 'inner', 'outer', 'great', 'little', 'interior', 'rural',
  'urban', 'lake', 'king', 'love', 'early', 'major', 'black', 'white', 'green', 'blue', 'grand', 'rock', 'ocean',
  'island', 'center', 'centre', 'airport', 'downtown', 'midtown', 'uptown', 'christian', 'normal', 'wood', 'stone',
])

/**
 * Parts of the world wider than a country's towns and provinces that Wikidata gives as in it, with people and a point:
 * "Southeast Asia" in India's and China's lists, "Central Asia" in China's, "North India" in India's (Dec 9, 2026: 4 of
 * the 12 wrong pins among the first 58 recorded, each a point for a story about a whole region). Left out of the lists:
 * a continent, with a direction or not ("Central Asia", "Latin America", "Sub-Saharan Africa"), a region of the world
 * by its name ("Middle East", "Balkans"), and a direction with the country's own name and WIDE_PART people or more
 * ("North India", 504 million; "Western Australia", a state of 2.9 million, and "West Bengal" stay)
 */
const DIRECTION = '(?:north|south|east|west|central|northern|southern|eastern|western|north east(?:ern)?|northeast(?:ern)?'
  + '|north west(?:ern)?|northwest(?:ern)?|south east(?:ern)?|southeast(?:ern)?|south west(?:ern)?|southwest(?:ern)?'
  + '|sub saharan|latin|equatorial)'
const WIDE_NAME = new RegExp(`^(?:the )?(?:(?:${DIRECTION} )?(?:asia|africa|europe|america|americas|oceania|australasia|eurasia|asia pacific)`
  + '|(?:middle|near|far) east|balkans|caucasus|south caucasus|sahel|maghreb|levant|horn of africa|indian subcontinent'
  + '|indochina|scandinavia|nordic countries|mesoamerica|caribbean|mediterranean|polynesia|melanesia|micronesia)$')
const WIDE_PART = 10_000_000

/** Whether a list's place is a part of the world wider than a town or a province (WIDE_NAME) */
export function wideRegion(name: string, people: number, cc?: string): boolean {
  const plain = townKey(name).toLowerCase()
  if (WIDE_NAME.test(plain)) return true
  if (!cc || !(people >= WIDE_PART)) return false
  const country = townKey(countryNameOf(cc) ?? '').toLowerCase()
  return !!country && new RegExp(`^${DIRECTION} ${country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(plain)
}

// ─── LISTS ──────────────────────────────────────────────────────────────────

export interface Town {
  /** The Wikidata item ("Q1066218") */
  id: string
  lat: number
  lng: number
  people: number
  /** The name shown: English, else Wikidata's name for every language, else the first */
  name: string
  /** A district's or province's name found without its last word ("Gorj" for "Gorj County") */
  area?: boolean
}

export interface TownList {
  at: number
  /** Each name's key (townKey) → the places of that name, most people first */
  byName: Map<string, Town[]>
  /** The same in capitals, for a dateline ("TISMANA, Romania —") */
  byCapitals: Map<string, Town[]>
  places: number
}

/** A stored row: [item, lat, lng, people, names joined by "|" (the shown name first)] */
export type TownRow = [string, number, number, number, string]

/** A country's list from its stored rows; with the country's code (`cc`), without the parts of the world wider than it (wideRegion) */
export function buildTownList(rows: TownRow[], at = Date.now(), cc?: string): TownList {
  const byName = new Map<string, Town[]>()
  const byCapitals = new Map<string, Town[]>()
  const add = (map: Map<string, Town[]>, key: string, town: Town) => {
    const list = map.get(key)
    if (!list) map.set(key, [town])
    else if (!list.some(t => t.id === town.id)) list.push(town)
  }
  for (const [id, lat, lng, people, joined] of rows) {
    const names = joined.split('|').filter(Boolean)
    if (!names[0] || !Number.isFinite(lat) || !Number.isFinite(lng)) continue
    if (wideRegion(names[0], people, cc)) continue
    const town: Town = { id, lat, lng, people, name: names[0] }
    for (const name of names) {
      if (NO_SPACES.test(name)) continue
      const key = townKey(name)
      if (key.replace(/[^\p{L}]/gu, '').length < 3) continue
      add(byName, key, town)
      add(byCapitals, key.toUpperCase(), town)
      const bare = AREA_WORD.exec(key)
      if (bare) {
        const short = key.slice(0, bare.index)
        if (short.replace(/[^\p{L}]/gu, '').length >= 4) {
          add(byName, short, { ...town, area: true })
          add(byCapitals, short.toUpperCase(), { ...town, area: true })
        }
      }
    }
  }
  for (const map of [byName, byCapitals]) for (const list of map.values()) list.sort((a, b) => b.people - a.people)
  return { at, byName, byCapitals, places: rows.length }
}

/**
 * Places of one name this close to the one with the most people are that place again: Wikidata often has a town and
 * its municipality as two items (Kallithea and Kallithea Municipality, 0.25 km apart; Chalandri and its municipality,
 * 1.8 km; Sânnicolau Mare twice at one point), and the first 58 records (Dec 9, 2026) left 4 stories unpinned for it
 */
export const SAME_PLACE_KM = 25

/**
 * The place a name stands for in a list: the only one of that name (counting those within SAME_PLACE_KM of the one
 * with the most people as it), or one with at least 5 times the people of the next ("Clinton" is several towns, none
 * of them that much bigger: no answer, and `alike` says how many items have the name). Of one place's two items about
 * as big, the one found by its own name: "Kallithea", not "Kallithea Municipality" found as "Kallithea".
 */
export function pickTown(found: Town[] | undefined): { town: Town | null; alike: number } {
  if (!found || found.length === 0) return { town: null, alike: 0 }
  const distinct = [...new Map(found.map(t => [t.id, t])).values()]
  const first = distinct[0]!
  const others = distinct.slice(1).filter(t => kmBetween(first, t) > SAME_PLACE_KM)
  if (others.length > 0 && first.people < 5 * others[0]!.people) return { town: null, alike: distinct.length }
  const again = first.area ? distinct.find(t => !t.area && kmBetween(first, t) <= SAME_PLACE_KM && 2 * t.people >= first.people) : undefined
  return { town: again ?? first, alike: distinct.length }
}

// ─── FINDING A TOWN IN A STORY ──────────────────────────────────────────────

/**
 * Words before a name that put the story there ("in Tismana", "near Kupiansk", "en Tismana", "bei Gorj", "у Покровськ"),
 * in the languages of the news read most. Words that attach to the name (Hebrew's ב, Arabic's ب) can't be told apart.
 */
const PLACE_BEFORE = /(?:^|[\s(,"“«])(in|at|near|outside|from|around|of|to|into|across|en|em|no|nos|na|nas|à|au|aux|a|de|del|da|do|dans|près\s+de|cerca\s+de|perto\s+de|bei|bij|nahe|nach|aus|im|nel|nella|di|tại|ở|sa|w|we|pod|koło|v|ve|u|у|в|під|біля|поблизу|около|возле|под|з|із|из|kod|në|σε|στο|στη|στην|στον|κοντά\s+στ[οην]|في|قرب|ליד)\s+$/iu

/**
 * Words of place that also join the words of a name ("Globo de Ouro", "Copa do Brasil", "Bank of England", "Road to
 * Tismana"): they count only when the word before them isn't capitalised ("the town of Tismana", "cerca de Tismana")
 */
const JOINING = new Set(['of', 'to', 'de', 'del', 'da', 'do', 'a', 'à', 'au', 'aux', 'na', 'no', 'nos', 'nas', 'di', 'sa'])

/**
 * Words after a name that say it is a place: "Gorj county", "Tismana commune", and the words of place that come after
 * the name in Hindi and Urdu ("में", in; "के पास", near)
 */
const PLACE_AFTER = /^\s*(?:(?:county|province|region|district|oblast|raion|governorate|prefecture|department|municipality|commune|village|town|city|area|municipio|provincia|comuna|departamento|distrito|região|município|kommune|gemeinde|landkreis|powiat|gmina|rayon|район|області|область|міста|громади)\b|(?:में|के\s+पास|के\s+निकट|میں|کے\s+قریب)(?![\p{L}\p{M}]))/iu

/** Whether a capitalised word follows `end` (spaces only between) that isn't a word for a kind of place (PLACE_AFTER) */
function nameGoesOn(text: string, end: number): boolean {
  const next = wordAfter(text, end)
  return !!next && startsUpper(next) && !PLACE_AFTER.test(text.slice(end))
}

/** Turkish case endings after an apostrophe that put a story in a place ("Tismana'da", in Tismana; "Gorj'dan", from Gorj) */
const TURKISH_PLACE = new Set(['da', 'de', 'ta', 'te', 'dan', 'den', 'tan', 'ten', 'daki', 'deki', 'taki', 'teki'])

/** A dateline's end after a name: "TISMANA, Romania (AP) —", "Tismana:", "TISMANA -" */
const DATELINE_AFTER = /^\s*(?:,|:|\(|-\s|–|—)/

/**
 * After a dateline's comma when the name isn't in capitals: a date ("Lahore, Dec 8 (APP):", "Kathmandu, 9 December"),
 * a bracket ("Hyderabad, (PTI)"), or a place's name and then a dash, colon or bracket ("Tismana, Romania —"). A line
 * starting "Sanders, Warren rule out another White House run" names two people (Dec 9, 2026: pinned at Sanders County)
 */
const TITLE_DATELINE_COMMA = /^\s*,\s*(?:\d|\(|(?:[Jj]an|[Ff]eb|[Mm]ar|[Aa]pr|[Mm]ay|[Jj]un|[Jj]ul|[Aa]ug|[Ss]ep|[Oo]ct|[Nn]ov|[Dd]ec)[a-z]*\.?\s+\d|\p{Lu}[\p{L}\p{M}.'’-]*(?:\s+\p{Lu}[\p{L}\p{M}.'’-]*){0,2}\s*(?:[—–:(]|-\s|,\s*(?:\d|\(|(?:[Jj]an|[Ff]eb|[Mm]ar|[Aa]pr|[Mm]ay|[Jj]un|[Jj]ul|[Aa]ug|[Ss]ep|[Oo]ct|[Nn]ov|[Dd]ec)[a-z]*\.?\s+\d)))/u

export interface TownFound {
  town: Town
  /** The name as the text writes it, and the words around it */
  written: string
  around: string
  /** What says it is the place: the word before it, the word after it, a dateline */
  cue: string
  /** Places with that name in the country */
  alike: number
}

export interface TownLook {
  found: TownFound | null
  /** A name found in the text that is several places, none much bigger (no answer) */
  alike: { written: string; places: number } | null
}

interface Token {
  key: string
  raw: string
  start: number
  end: number
  /** The word without an ending after an apostrophe ("Tismana's", Turkish "Tismana'da"): its key, end and the ending */
  stem?: { key: string; end: number; ending: string }
}

/** The text's words, with where each starts and ends: letters and digits, with the apostrophes and full stops inside them */
function wordsOf(text: string): Token[] {
  const words: Token[] = []
  for (const m of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’ʼ.]*/gu)) {
    const raw = m[0].replace(/[.'’ʼ]+$/u, '')
    if (!raw) continue
    const start = m.index ?? 0
    const word: Token = { key: townKey(raw), raw, start, end: start + raw.length }
    const ending = /^(.*\p{L})['’ʼ](\p{Ll}{1,5})$/u.exec(raw)
    if (ending) word.stem = { key: townKey(ending[1]!), end: start + ending[1]!.length, ending: ending[2]! }
    words.push(word)
  }
  return words
}

/** How many words a place's name can have, at most ("Bnei Brak", "Kafr Qasim", "Santa Cruz de la Sierra") */
const MAX_WORDS = 5

/**
 * The first town of `list` the text names as a place: as written, never a name the gazetteer or a country already
 * goes by (`known`), never part of a person's or a club's name, and only where a word says it is the place (a word
 * of place before it, a place word after it, or a dateline). The headline comes first in `text`.
 */
export function findTownIn(text: string, list: TownList, known: (name: string) => boolean = () => false): TownLook {
  const words = wordsOf(text)
  let alike: TownLook['alike'] = null
  for (let i = 0; i < words.length; i++) {
    for (let n = Math.min(MAX_WORDS, words.length - i); n >= 1; n--) {
      const span = words.slice(i, i + n)
      // the words of one name follow each other with only a space or a hyphen between them
      if (span.some((w, k) => k > 0 && !/^[\s\-‐‑–]+$/u.test(text.slice(span[k - 1]!.end, w.start)))) continue
      const last = span[n - 1]!
      const head = span.slice(0, -1).map(w => w.key)
      const start = span[0]!.start
      let key = ''
      let end = last.end
      let ending = ''
      let found: Town[] | undefined
      // the word as written, then without an ending after an apostrophe ("Ma'alot" is a name, "Tismana'da" a Turkish ending)
      for (const [k, e, suffix] of [[last.key, last.end, ''], ...(last.stem ? [[last.stem.key, last.stem.end, last.stem.ending]] : [])] as Array<[string, number, string]>) {
        key = [...head, k].join(' ')
        end = e
        ending = suffix
        const written = text.slice(start, end)
        const capitals = written === written.toUpperCase() && /\p{Lu}/u.test(written) && written !== written.toLowerCase()
        found = capitals && key.replace(/[^\p{L}]/gu, '').length >= 4
          ? (list.byName.get(key) ?? (DATELINE_AFTER.test(text.slice(end, end + 3)) ? list.byCapitals.get(key) : undefined))
          : list.byName.get(key)
        if (found) break
      }
      const written = text.slice(start, end)
      if (!found) continue
      const plain = key.toLowerCase()
      if (n === 1 && (NOT_ALONE.has(plain) || plain.length < 4)) break
      if (known(written) || known(key)) break
      if (LATIN.test(written.replace(/\s/g, '')) && (partOfAName(text, start, end) || betweenNames(text, start, end) || afterAName(text, start, end))) break
      // One word in Latin letters (Dec 7 evening, the first lists tried on saved stories: a Greek story's "στο Capital
      // Link" was read as the Capital District): A Headline In Title Case gives its capital no meaning ("Falling In
      // Love" is not Love County), and another capitalised word right after makes it the start of a longer name ("in
      // King Charles", "in Lake Placid") unless that word says what kind of place it is ("in Tismana County")
      if (n === 1 && LATIN.test(written.replace(/\s/g, '')) && (titleCaseAround(text, start, end) || nameGoesOn(text, ending ? last.end : end))) break
      const before = text.slice(Math.max(0, start - 24), start)
      const after = text.slice(ending ? last.end : end, (ending ? last.end : end) + 60)
      const placeWord = PLACE_BEFORE.exec(before)?.[1]?.toLowerCase().replace(/\s+/g, ' ')
      // (a joining word counts only after a word in lower case, or at the start: "Globo de Ouro" is an award)
      const joined = !!placeWord && JOINING.has(placeWord)
        && /\p{Lu}[\p{L}\p{M}'’.-]*\s+$/u.test(text.slice(Math.max(0, start - 80), start).replace(new RegExp(`${placeWord}\\s+$`, 'iu'), ''))
      // (a capital D makes "Department" an office's name: "the Justice Department" isn't Justice, Illinois; Dec 9)
      const kindAfter = PLACE_AFTER.exec(after)?.[0].trim()
      const kindCue = kindAfter && !/^Department/.test(kindAfter) ? kindAfter.toLowerCase() : null
      const inCapitals = written === written.toUpperCase() && written !== written.toLowerCase()
      const dateline = DATELINE_AFTER.test(after) && (inCapitals || !/^\s*,/.test(after) || TITLE_DATELINE_COMMA.test(after))
        && (start === 0 || /\n\s*$/.test(text.slice(0, start)))
      const cue = TURKISH_PLACE.has(ending) ? `'${ending}` : placeWord && !joined ? placeWord
        : kindCue ? kindCue
          : dateline ? 'dateline'
            : null
      if (!cue) break
      const { town, alike: places } = pickTown(found)
      if (!town) {
        alike ??= { written, places }
        break
      }
      return {
        found: { town, written, cue, alike: places, around: text.slice(Math.max(0, start - 40), Math.min(text.length, end + 40)).replace(/\s+/g, ' ').trim() },
        alike,
      }
    }
  }
  return { found: null, alike }
}

/**
 * The place an editor's answer names, in the country it names: "Tismana, Romania" → Tismana; "Gimje, North Jeolla,
 * South Korea" → Gimje; "near Tismana (Gorj), Romania" → Tismana. null for a country alone or "world".
 */
export function answerParts(answer: string): { name: string; country: string } | null {
  const parts = answer.replace(/\([^)]*\)/g, ' ').split(',').map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (parts.length < 2) return null
  const country = mentionedCountries(parts[parts.length - 1]!, true)[0] ?? mentionedCountries(parts[parts.length - 1]!)[0]
  if (!country) return null
  const name = parts[0]!.replace(/^(?:near|outside|in|at|around|the)\s+/i, '').split(/\s+(?:and|&)\s+|\s*\/\s*/)[0]!.trim()
  if (!name || mentionedCountries(name, true).includes(country)) return null
  return { name, country }
}

export function answerTown(answer: string, list: TownList): { town: Town | null; alike: number } {
  const parts = answerParts(answer)
  if (!parts) return { town: null, alike: 0 }
  return pickTown(list.byName.get(townKey(parts.name)))
}

/** Distance in km, rounded */
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2
  return Math.round(12_742 * Math.asin(Math.min(1, Math.sqrt(h))))
}

/**
 * A name the map already goes by: a gazetteer place, in any country (the gazetteer decides its own names: a story it
 * didn't pin there was read as not being there), or a country
 */
export function knownToMap(name: string): boolean {
  return mentionedCountries(name, true).length > 0 || !!findGazetteerPlace(name)
}

// ─── THE CHECKS (in memory, run once a minute) ──────────────────────────────

export interface TownCheck {
  via: 'intake' | 'editor'
  id: string
  title: string
  /** The country the story is pinned at (intake), or the editor's answer (editor) */
  cc?: string
  text?: string
  said?: string
  /** The pin the story has: its country's name (intake), none (editor) */
  pinned?: string | null
  /** A sports story: no town looked for (SPORTS) */
  sports?: boolean
}

/**
 * A sports story has no town looked for: a club bears a place's name ("Chelsea", "Durham"), a match is played away and a
 * transfer happens nowhere in particular (Dec 9, 2026: 4 of the 12 wrong pins among the first 58 recorded were clubs
 * read as their home district, 3 of them Chelsea). Counted as "<via>_sports".
 */
const SPORTS = 'sports'

const WAITING_MAX = 400
const waiting: TownCheck[] = []

/** A new story pinned at its country (index.ts, after it is stored) */
export function checkCountryPin(story: { id: string; title: string; body?: string | null; countryCode?: string | null; name?: string | null; category?: string | null }): void {
  const cc = (story.countryCode ?? '').toUpperCase()
  if (!cc || !story.id) return
  if (story.name && story.name !== countryNameOf(cc)) return
  queue({
    via: 'intake', id: String(story.id), title: story.title, cc, text: `${story.title}\n${(story.body ?? '').slice(0, 4_000)}`,
    pinned: story.name ?? null, ...(story.category === SPORTS ? { sports: true } : {}),
  })
}

/** A story the editor placed in a town the gazetteer doesn't know (editor.ts), with the category the editor filed it under */
export function checkEditorAnswer(story: { id: string; title: string; category?: string | null }, said: string): void {
  if (!answerParts(said)) return
  queue({ via: 'editor', id: String(story.id), title: story.title, said, pinned: null, ...(story.category === SPORTS ? { sports: true } : {}) })
}

function queue(check: TownCheck): void {
  if (!started) return
  waiting.push(check)
  if (waiting.length > WAITING_MAX) waiting.splice(0, waiting.length - WAITING_MAX)
}

/**
 * The lists in memory, the most recently used last: at most LISTS_KEPT, and at most ROWS_KEPT places in all (the
 * United States' 16,000 took 14 MB of the heap, China's 15,400 10.5 MB, India's 8,800 2.7 MB: Dec 7); reread after
 * LIST_FRESH_MS
 */
const LISTS_KEPT = 24
const ROWS_KEPT = 50_000
const LIST_FRESH_MS = 6 * 3_600_000
const lists = new Map<string, TownList>()
const missing = new Map<string, number>()

async function listFor(cc: string, now: number): Promise<TownList | null> {
  const held = lists.get(cc)
  if (held && now - held.at < LIST_FRESH_MS) {
    lists.delete(cc)
    lists.set(cc, held)
    return held
  }
  // a country with no list is looked for again after 10 minutes
  if ((missing.get(cc) ?? 0) > now - 600_000) return null
  const raw = await redis.get(LIST_KEY(cc))
  if (!raw) {
    missing.set(cc, now)
    return null
  }
  const stored = JSON.parse(raw) as { rows?: TownRow[] }
  const list = buildTownList(Array.isArray(stored.rows) ? stored.rows : [], now, cc)
  missing.delete(cc)
  lists.delete(cc)
  lists.set(cc, list)
  const rowsHeld = () => [...lists.values()].reduce((sum, l) => sum + l.places, 0)
  while (lists.size > LISTS_KEPT || (lists.size > 1 && rowsHeld() > ROWS_KEPT)) lists.delete(lists.keys().next().value!)
  return list
}

export interface TownRecord {
  at: string
  via: 'intake' | 'editor'
  id: string
  /** The headline (90 characters) */
  t: string
  cc: string
  /** The pin it has, and the place it would have: name, Wikidata item, people, km from the pin it has */
  now: string | null
  to: string | null
  q?: string
  pp?: number
  km?: number
  /** What said it: the word before or after the name, a dateline, or "editor" with the answer */
  cue?: string
  said?: string
  /** The words around the name in the text */
  w?: string
  /** Places of that name in the country when none is much bigger (no answer) */
  alike?: number
}

/** One check: the record it makes, or null when there is nothing to record (and why, for the day's counts) */
export function townRecord(check: TownCheck, cc: string, list: TownList, now: Date): { record: TownRecord | null; count: string; town?: Town } {
  const base = { at: now.toISOString(), via: check.via, id: check.id, t: check.title.replace(/\s+/g, ' ').slice(0, 90), cc, now: check.pinned ?? null }
  const from = check.via === 'intake' ? countryPin(cc) : null
  if (check.via === 'editor') {
    const { town, alike } = answerTown(check.said ?? '', list)
    if (!town) return alike > 1 ? { record: { ...base, to: null, said: check.said, cue: 'editor', alike }, count: 'editor_alike' } : { record: null, count: 'editor_not_found' }
    return { record: { ...base, to: town.name, q: town.id, pp: town.people, cue: 'editor', said: check.said, km: kmBetween(countryPin(cc) ?? town, town) }, count: 'editor_found', town }
  }
  const look = findTownIn(check.text ?? check.title, list, knownToMap)
  if (look.found) {
    const { town, cue, around } = look.found
    // (the town at the pin it has: the capital itself, by another of its names)
    if (from && kmBetween(from, town) < 10) return { record: null, count: 'intake_at_pin' }
    return { record: { ...base, to: town.name, q: town.id, pp: town.people, cue, w: around.slice(0, 120), ...(from ? { km: kmBetween(from, town) } : {}) }, count: 'intake_found', town }
  }
  if (look.alike) return { record: { ...base, to: null, w: look.alike.written, alike: look.alike.places }, count: 'intake_alike' }
  return { record: null, count: 'intake_nothing' }
}

/**
 * Moves a story's pin to the town its record found (the live path; only while TOWNS_LIVE): the place where the map
 * draws it and the name it shows, its country unchanged. Only while the story still sits where the check found it:
 * at its country's name for a check at intake (pinned at the capital), with no pin for the editor's answer; a story
 * moved since by anything else (the editor's own pins, a repair) is left alone. True when moved.
 */
export async function moveStoryPin(check: Pick<TownCheck, 'via' | 'id' | 'pinned'>, town: Pick<Town, 'name' | 'lat' | 'lng'>, cc: string, dbImpl: { raw: (sql: string, bindings: unknown[]) => Promise<unknown> } = db): Promise<boolean> {
  if (!/^[A-Z]{2}$/.test(cc) || !Number.isFinite(town.lat) || !Number.isFinite(town.lng)) return false
  const still = check.via === 'editor' ? 'location IS NULL' : 'location_name = ?'
  const bindings: unknown[] = [town.lng, town.lat, town.name, cc, check.id]
  if (check.via !== 'editor') {
    if (!check.pinned) return false
    bindings.push(check.pinned)
  }
  try {
    const result = await dbImpl.raw(`UPDATE signals SET location = ST_MakePoint(?, ?), location_name = ?, country_code = ? WHERE id = ?::uuid AND ${still}`, bindings)
    return Number((result as { rowCount?: number } | undefined)?.rowCount ?? 0) > 0
  } catch (err) {
    logger.warn({ err, id: check.id }, 'Town list: pin not moved')
    return false
  }
}

let started = false
let working = false

/** The waiting checks, run: once a minute (startTownLists) */
export async function runTownChecks(now = new Date()): Promise<number> {
  if (working || waiting.length === 0) return 0
  working = true
  const counts: Record<string, number> = {}
  const records: string[] = []
  const wanted: Record<string, number> = {}
  const moved: string[] = []
  let done = 0
  try {
    const batch = waiting.splice(0, waiting.length)
    for (const check of batch) {
      if (check.sports) {
        counts[`${check.via}_sports`] = (counts[`${check.via}_sports`] ?? 0) + 1
        continue
      }
      const cc = check.via === 'editor' ? answerParts(check.said ?? '')?.country : check.cc
      if (!cc) continue
      let list: TownList | null = null
      try { list = await listFor(cc, now.getTime()) } catch (err) { logger.warn({ err, cc }, 'Town list: not read') }
      if (!list) {
        counts[`${check.via}_no_list`] = (counts[`${check.via}_no_list`] ?? 0) + 1
        wanted[cc] = (wanted[cc] ?? 0) + 1
        continue
      }
      const { record, count, town } = townRecord(check, cc, list, now)
      counts[count] = (counts[count] ?? 0) + 1
      if (record) records.push(JSON.stringify(record))
      if (live && record && town && await moveStoryPin(check, town, cc)) {
        counts[`${check.via}_moved`] = (counts[`${check.via}_moved`] ?? 0) + 1
        moved.push(check.id)
      }
      done++
    }
    // the map and search show a moved story at its town as soon as it is indexed again (as the editor's pins)
    if (moved.length > 0) reindexLater(moved)
    const day = now.toISOString().slice(0, 10)
    const tx = redis.multi()
    for (const [field, n] of Object.entries(counts)) tx.hincrby(COUNTS_KEY(day), field, n)
    tx.expire(COUNTS_KEY(day), 8 * 86_400)
    for (const [cc, n] of Object.entries(wanted)) tx.zincrby(WANTED_KEY, n, cc)
    if (records.length > 0) {
      // (LPUSH puts each in turn at the head: the last checked first)
      tx.lpush(RECORDS_KEY, ...records)
      tx.ltrim(RECORDS_KEY, 0, RECORDS_KEPT - 1)
      tx.expire(RECORDS_KEY, 14 * 86_400)
    }
    await tx.exec()
  } catch (err) {
    logger.warn({ err }, 'Town list: checks not recorded')
  } finally {
    working = false
  }
  return done
}

// ─── ASKING WIKIDATA ────────────────────────────────────────────────────────

/**
 * The query for a country's items, the codes of its languages (P37 official language → P424 Wikimedia code) and its
 * people (a "place" with more is a region beyond it or a mistake: "Southeast Asia" is in the United States' list)
 */
export function countryQuery(cc: string): string {
  const item = COUNTRY_ITEMS[cc]
  return `SELECT ?country (GROUP_CONCAT(DISTINCT ?code; separator="|") AS ?codes) (MAX(?pop) AS ?people) WHERE {
  ${item ? `VALUES ?country { wd:${item} }` : `?country wdt:P297 "${cc.replace(/[^A-Z]/g, '')}" .`}
  FILTER NOT EXISTS { ?country wdt:P576 [] }
  OPTIONAL { ?country wdt:P37 ?language . ?language wdt:P424 ?code . }
  OPTIONAL { ?country wdt:P1082 ?pop . }
}
GROUP BY ?country`
}

/** The query for how many items are in a country (counted straight from the service's index: a moment) */
export function sizeQuery(qid: string): string {
  return `SELECT (COUNT(*) AS ?n) WHERE { ?item wdt:P17 wd:${/^Q\d+$/.test(qid) ? qid : 'Q0'} }`
}

/**
 * The query for a country's places with at least `people` people, the `max` largest. Their names are asked apart
 * (namesQuery): asked together, the service ran out of time even for the Dominican Republic (Dec 7, 2026).
 *
 * Read in the order written (the service's optimizer "None"), one of two ways:
 * - from the country's items (`byPeople` false): a second for the Dominican Republic's 14,000 items; the United
 *   States' 2.3 million, Germany's and the United Kingdom's ran out of time, and Ukraine's 235,000 took 6 seconds
 *   from here but 73 from the server;
 * - from the places of the world with that many people (`byPeople`: a range read straight from the index, "rangeSafe",
 *   the bound a decimal as the values are), up to `below` people: the world's 287,000 figures of 5,000 or more took
 *   10 to 13 seconds from here for the United States and timed out from the server, so they are read a band at a
 *   time (BANDS), a sixth of them each.
 */
export function placesQuery(qids: string[], people = MIN_PEOPLE, max = MAX_PLACES, byPeople = false, below?: number): string {
  const items = qids.filter(q => /^Q\d+$/.test(q)).map(q => `wd:${q}`).join(' ')
  const least = `FILTER(?p >= "${Math.round(people)}"^^xsd:decimal)`
  const first = byPeople
    ? `?item wdt:P1082 ?p .
  hint:Prior hint:rangeSafe true .
  ${least}${below ? `\n  FILTER(?p < "${Math.round(below)}"^^xsd:decimal)` : ''}
  ?item wdt:P17 ?country .`
    : `?item wdt:P17 ?country .
  ?item wdt:P1082 ?p .
  ${least}`
  return `SELECT ?item (MAX(?p) AS ?people) (SAMPLE(?c) AS ?coord) WHERE {
  hint:Query hint:optimizer "None" .
  VALUES ?country { ${items} }
  ${first}
  ?item wdt:P625 ?c .
  FILTER(?item != ?country)
  FILTER NOT EXISTS { ?item wdt:P576 [] }
}
GROUP BY ?item
ORDER BY DESC(?people)
LIMIT ${Math.round(max)}`
}

/** The query for some places' names in `langs` (a few hundred places at a time) */
export function namesQuery(ids: string[], langs: string[]): string {
  const items = ids.filter(q => /^Q\d+$/.test(q)).map(q => `wd:${q}`).join(' ')
  const codes = [...new Set(langs.filter(l => /^[a-z]{2,3}(?:-[a-z0-9]+)*$/i.test(l)))].map(l => `"${l.toLowerCase()}"`).join(', ')
  return `SELECT ?item ?name WHERE {
  VALUES ?item { ${items} }
  ?item rdfs:label ?name .
  FILTER(LANG(?name) IN (${codes}))
}`
}

interface Binding { [name: string]: { type: string; value: string; 'xml:lang'?: string } | undefined }

/** The country's items, its languages' codes and its people (0: not known), from countryQuery's answer */
export function parseCountry(json: unknown): { qids: string[]; langs: string[]; people: number } {
  const bindings = ((json as { results?: { bindings?: Binding[] } })?.results?.bindings ?? [])
  const qids: string[] = []
  const langs: string[] = []
  let people = 0
  for (const b of bindings) {
    const q = /\/entity\/(Q\d+)$/.exec(b.country?.value ?? '')?.[1]
    if (q) qids.push(q)
    for (const code of (b.codes?.value ?? '').split('|')) if (code && /^[a-z]{2,3}(?:-[a-z0-9]+)*$/i.test(code)) langs.push(code.toLowerCase())
    const p = Math.round(Number(b.people?.value))
    if (Number.isFinite(p) && p > people) people = p
  }
  return { qids: [...new Set(qids)], langs: [...new Set(langs)], people }
}

/** sizeQuery's answer: the country's items (null: not answered) */
export function parseSize(json: unknown): number | null {
  const n = Number(((json as { results?: { bindings?: Binding[] } })?.results?.bindings ?? [])[0]?.n?.value)
  return Number.isFinite(n) ? n : null
}

/** "Point(23.04 45.05)" (longitude first) → {lat, lng} */
function pointOf(wkt: string | undefined): { lat: number; lng: number } | null {
  const m = /^Point\(\s*(-?[\d.]+(?:[eE][-+]?\d+)?)\s+(-?[\d.]+(?:[eE][-+]?\d+)?)\s*\)$/.exec((wkt ?? '').trim())
  if (!m) return null
  const lng = Number(m[1])
  const lat = Number(m[2])
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null
}

export interface Place { id: string; lat: number; lng: number; people: number }

/** The places of placesQuery's answer, each once, with a point and people */
export function parsePlaces(json: unknown): Place[] {
  const bindings = ((json as { results?: { bindings?: Binding[] } })?.results?.bindings ?? [])
  const places: Place[] = []
  const seen = new Set<string>()
  for (const b of bindings) {
    const id = /\/entity\/(Q\d+)$/.exec(b.item?.value ?? '')?.[1]
    const at = pointOf(b.coord?.value)
    const people = Math.round(Number(b.people?.value))
    if (!id || !at || !Number.isFinite(people) || people <= 0 || seen.has(id)) continue
    seen.add(id)
    places.push({ id, lat: Math.round(at.lat * 1e4) / 1e4, lng: Math.round(at.lng * 1e4) / 1e4, people })
  }
  return places
}

/** The names of namesQuery's answer, added to `into`: place → its names, each with its language */
export function parseNames(json: unknown, into = new Map<string, Array<[string, string]>>()): Map<string, Array<[string, string]>> {
  const bindings = ((json as { results?: { bindings?: Binding[] } })?.results?.bindings ?? [])
  for (const b of bindings) {
    const id = /\/entity\/(Q\d+)$/.exec(b.item?.value ?? '')?.[1]
    const name = (b.name?.value ?? '').replace(/\s+/g, ' ').trim()
    if (!id || !name || name.length > 80) continue
    const lang = (b.name?.['xml:lang'] ?? '').toLowerCase()
    const names = into.get(id) ?? []
    if (!names.some(([n, l]) => n === name && l === lang)) names.push([name, lang])
    into.set(id, names)
  }
  return into
}

/**
 * A country's rows (TownRow), the most people first; each place's names with the shown name first: English, else
 * Wikidata's name for every language ("mul"), else a name in the Latin script, else the first. A place with no name
 * in the languages asked for is left out.
 */
export function townRows(places: Place[], names: Map<string, Array<[string, string]>>): TownRow[] {
  const rows: TownRow[] = []
  for (const p of places) {
    const all = names.get(p.id) ?? []
    const unique = [...new Set(all.map(([n]) => n))]
    if (unique.length === 0) continue
    const shown = all.find(([, l]) => l === 'en')?.[0] ?? all.find(([, l]) => l === 'mul')?.[0]
      ?? unique.find(n => LATIN.test(n.replace(/\s/g, ''))) ?? unique[0]!
    rows.push([p.id, p.lat, p.lng, p.people, [shown, ...unique.filter(n => n !== shown)].join('|')])
  }
  return rows.sort((a, b) => b[3] - a[3])
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms).unref?.())

/** The asks for a country's list, named in the status when one fails */
type Step = 'country' | 'size' | 'places' | 'places by people' | 'names'

class AskError extends Error {
  constructor(message: string, readonly status: number, readonly step: Step, readonly ms: number,
    readonly retryAfterS?: number, readonly said?: string) { super(message) }
}

/**
 * One ask; one that failed quickly through no fault of its own is asked twice more, 5 and then 30 seconds later
 * (passing)
 */
async function ask(query: string, step: Step): Promise<unknown> {
  for (let tries = 0; ; tries++) {
    try {
      return await paced(() => askOnce(query, step))
    } catch (err) {
      if (!passing(err) || tries >= AGAIN_MS.length) throw err
      await sleep(AGAIN_MS[tries]!)
    }
  }
}

/**
 * A failure that came quickly and says nothing about the query: the service busy for a moment (a 502, 503 or 504:
 * Ukraine's names got a 502 in 45 ms on Dec 7), or an answer cut off or garbled on the way, or none (the United
 * States' names, "not JSON" after 6 seconds from the server, Dec 7 evening)
 */
function passing(err: unknown): boolean {
  return err instanceof AskError && err.ms < SLOW_MS
    && ((err.status >= 502 && err.status <= 504) || (err.status === 0 && err.message !== 'timed out'))
}

/** When the next ask may go: the last one's end, plus twice as long as it took (at least ASK_GAP_MS) */
let nextAskAt = 0
let pacing = true

/** Asks one at a time, each after a wait twice as long as the last one took: a third of the service's minute at most */
async function paced<T>(asking: () => Promise<T>): Promise<T> {
  const wait = nextAskAt - Date.now()
  if (pacing && wait > 0) await sleep(wait)
  const started = Date.now()
  try {
    return await asking()
  } finally {
    nextAskAt = Date.now() + Math.max(ASK_GAP_MS, 2 * (Date.now() - started))
  }
}

/** The bands of people a country's places are read in, from `people` up (the last without a top) */
export function bandsFrom(people: number): Array<[number, number | undefined]> {
  const tops = BANDS.filter(b => b > people)
  const lows = [people, ...tops]
  return lows.map((low, i) => [low, tops[i]] as [number, number | undefined])
}

async function askOnce(query: string, step: Step): Promise<unknown> {
  const started = Date.now()
  const failed = (why: string, status = 0, retryAfterS?: number, said?: string) =>
    new AskError(why, status, step, Date.now() - started, retryAfterS, said)
  const timedOut = (err: unknown) => err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
  let res: Response
  try {
    res = await fetch(`${ENDPOINT}?format=json&query=${encodeURIComponent(query)}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/sparql-results+json' },
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    })
  } catch (err) {
    throw failed(timedOut(err) ? 'timed out' : (err instanceof Error ? err.message : String(err)).slice(0, 100))
  }
  if (!res.ok) {
    const retry = Number(res.headers.get('retry-after'))
    // the service's own words, shortened ("upstream request timeout" when a query ran out of time)
    const said = await res.text().then(t => t.replace(/\s+/g, ' ').trim().slice(0, 120)).catch(() => '')
    throw failed(`HTTP ${res.status}`, res.status, Number.isFinite(retry) && retry > 0 ? retry : undefined, said || undefined)
  }
  try {
    return await res.json()
  } catch (err) {
    throw failed(timedOut(err) ? 'timed out' : 'not JSON')
  }
}

export interface FetchResult {
  cc: string; places: number; ms: number; people: number
  /** the places were read from the world's places with that many people (a country with many items) */
  byPeople?: boolean
  /** the places were read on an earlier try (FOUND_KEY), this one asked for the rest of their names */
  kept?: boolean
  /** a failure: why, at which ask, the HTTP status (0: none), and the service's words */
  error?: string; step?: Step; status?: number; said?: string
}

/**
 * One country's list, asked and kept: its places (readPlaces, or those kept from an earlier try whose names failed),
 * then their names, a few hundred at a time
 */
export async function fetchCountry(cc: string, people: number, inBands = false): Promise<FetchResult> {
  const started = Date.now()
  const found = await keptFound(cc, people) ?? await readPlaces(cc, people, inBands, started)
  const { places, langs, items, byPeople, qids } = found
  const names = new Map(found.names)
  let asked = found.asked
  try {
    for (; asked < places.length; asked += NAMES_PER_ASK) {
      parseNames(await ask(namesQuery(places.slice(asked, asked + NAMES_PER_ASK).map(p => p.id), langs), 'names'), names)
    }
  } catch (err) {
    // the places, and the names asked so far, kept for the next try
    await redis.set(FOUND_KEY(cc), JSON.stringify({ ...found, asked, names: [...names.entries()] }), 'EX', FOUND_TTL_S).catch(() => null)
    throw err
  }
  const rows = townRows(places, names)
  const ms = Date.now() - started
  await redis.set(LIST_KEY(cc), JSON.stringify({ at: new Date().toISOString(), people, langs, rows }), 'EX', LIST_TTL_S)
  await redis.hset(META_KEY, cc, JSON.stringify({ at: new Date().toISOString(), places: rows.length, people, ms, items, byPeople, qids, langs }))
  await redis.zrem(WANTED_KEY, cc)
  await redis.del(FOUND_KEY(cc))
  lists.delete(cc)
  missing.delete(cc)
  return { cc, places: rows.length, ms, people, ...(byPeople ? { byPeople } : {}), ...(found.kept ? { kept: true } : {}) }
}

/** A country's places, read, with what they were read with, and the names asked for so far (fetchCountry) */
interface Found {
  people: number; qids: string[]; langs: string[]; items: number; byPeople: boolean; places: Place[]
  /** Places whose names were asked for (the first `asked`), and the names found */
  asked: number; names: Array<[string, Array<[string, string]>]>
  /** Read on an earlier try */
  kept?: boolean
}

/** The places kept from an earlier try whose names weren't all asked for (FOUND_KEY), when asked for the same size */
async function keptFound(cc: string, people: number): Promise<Found | null> {
  const raw = await redis.get(FOUND_KEY(cc)).catch(() => null)
  if (!raw) return null
  try {
    const f = JSON.parse(raw) as Found
    const whole = f.people === people && Array.isArray(f.places) && Array.isArray(f.names) && Array.isArray(f.langs)
      && Array.isArray(f.qids) && Number.isInteger(f.asked) && f.asked >= 0
    return whole ? { ...f, kept: true } : null
  } catch {
    return null
  }
}

/**
 * The country, how many items it has (the way its places are read: placesQuery), and its places (a country with many
 * items: a band of people at a time, each place once with its most people)
 */
async function readPlaces(cc: string, people: number, inBands: boolean, started: number): Promise<Found> {
  const country = parseCountry(await ask(countryQuery(cc), 'country'))
  if (country.qids.length === 0) throw new AskError('no such country', 404, 'country', Date.now() - started)
  const langs = [...new Set(['en', 'mul', ...country.langs])].slice(0, 8)
  const items = parseSize(await ask(sizeQuery(country.qids[0]!), 'size')) ?? 0
  const byPeople = inBands || items > MANY_ITEMS
  let read: Place[]
  if (!byPeople) read = parsePlaces(await ask(placesQuery(country.qids, people, MAX_PLACES), 'places'))
  else {
    const most = new Map<string, Place>()
    for (const [low, top] of bandsFrom(people)) {
      for (const p of parsePlaces(await ask(placesQuery(country.qids, low, MAX_PLACES, true, top), 'places by people'))) {
        if ((most.get(p.id)?.people ?? 0) < p.people) most.set(p.id, p)
      }
    }
    read = [...most.values()].sort((a, b) => b.people - a.people).slice(0, MAX_PLACES)
  }
  // (more people than the country: a region beyond it or a mistake)
  const places = country.people > 0 ? read.filter(p => p.people <= country.people) : read
  return { people, qids: country.qids, langs, items, byPeople, places, asked: 0, names: [] }
}

/** The countries to ask for, in order: the most wanted without a list (or with one older than 30 days), then the oldest lists */
export function countriesInOrder(wanted: Array<[string, number]>, meta: Record<string, { at?: string } | undefined>, now: number): string[] {
  const old = (cc: string) => {
    const at = Date.parse(meta[cc]?.at ?? '')
    return !Number.isFinite(at) || now - at > REFRESH_AFTER_MS
  }
  const first = wanted.map(([cc]) => cc).filter(cc => /^[A-Z]{2}$/.test(cc) && old(cc))
  const stale = Object.entries(meta)
    .map(([cc, m]) => [cc, Date.parse(m?.at ?? '')] as const)
    .filter(([cc, at]) => Number.isFinite(at) && now - at > REFRESH_AFTER_MS && !first.includes(cc))
    .sort((a, b) => a[1] - b[1])
    .map(([cc]) => cc)
  return [...first, ...stale]
}

/** A country's list asked for (PER_RUN), the status written: every 10 minutes (startTownLists) */
export async function refreshTownLists(now = new Date()): Promise<FetchResult[]> {
  const results: FetchResult[] = []
  if (await redis.exists(PAUSE_KEY)) {
    await writeStatus(now, results).catch(() => {})
    return results
  }
  // (a run asks for a country's places and names, paced: a few minutes, the United States' maybe 20 from the server,
  // whose asks take 5 to 10 times as long as this side's; the lock outlasts any run, and is let go at its end)
  if (await redis.set(LOCK_KEY, '1', 'EX', 3_600, 'NX') !== 'OK') return results
  try {
    const wantedFlat = await redis.zrevrange(WANTED_KEY, 0, 49, 'WITHSCORES')
    const wanted: Array<[string, number]> = []
    for (let i = 0; i + 1 < wantedFlat.length; i += 2) wanted.push([wantedFlat[i]!, Number(wantedFlat[i + 1])])
    const metaRaw = await redis.hgetall(META_KEY)
    const meta: Record<string, { at?: string }> = {}
    for (const [cc, v] of Object.entries(metaRaw ?? {})) { try { meta[cc] = JSON.parse(v) } catch { /* left out */ } }
    // (a country that failed in the last 6 hours waits)
    const next: string[] = []
    for (const cc of countriesInOrder(wanted, meta, now.getTime())) {
      if (next.length >= PER_RUN) break
      if (!(await redis.exists(RETRY_KEY(cc)))) next.push(cc)
    }
    for (const cc of next) {
      const step = Number(await redis.hget(SIZE_KEY, cc)) || BIGGER[0]!
      try {
        const result = await fetchCountry(cc, step, (await redis.hget(BANDS_KEY, cc)) === '1')
        results.push(result)
        logger.info(result, 'Town list: a country asked for and kept')
      } catch (err) {
        const e = err instanceof AskError ? err : null
        const why = e?.message ?? (err instanceof Error ? err.message : String(err)).slice(0, 100)
        const status = e?.status ?? 0
        const failure: FetchResult = { cc, places: 0, ms: e?.ms ?? 0, people: step, error: why, step: e?.step, status, said: e?.said }
        results.push(failure)
        logger.warn(failure, 'Town list: a country not asked')
        // a query that ran out of time (the service stops one at about a minute): 6 hours, and the places read from
        // those with enough people are asked for bigger places only (fewer of the world's places read); read from the
        // country's own items, they are read in bands of people next time, in an hour (Sudan's 33,000 items took 7.5
        // seconds from here, Ukraine's 235,000 73 from the server); an error that came quickly is the service being
        // busy or an answer lost on the way (no status), and a refusal (429, 403) no fault of the country's: an hour
        const slow = why === 'timed out' || (status >= 500 && (e?.ms ?? 0) >= SLOW_MS)
        const toBands = slow && e?.step === 'places'
        const busy = (!slow && (status >= 500 || status === 0)) || status === 429 || status === 403 || toBands
        await redis.set(RETRY_KEY(cc), why, 'EX', busy ? BUSY_RETRY_S : RETRY_S)
        if (toBands) await redis.hset(BANDS_KEY, cc, '1')
        if (slow && e?.step === 'places by people') {
          const bigger = BIGGER.find(p => p > step)
          if (bigger) await redis.hset(SIZE_KEY, cc, String(bigger))
        }
        if (status === 429 || status === 403) {
          await redis.set(PAUSE_KEY, why, 'EX', Math.min(86_400, Math.max(PAUSE_S, e?.retryAfterS ?? 0)))
          break
        }
      }
    }
  } finally {
    await redis.del(LOCK_KEY).catch(() => 0)
  }
  await writeStatus(now, results).catch(err => logger.warn({ err }, 'Town list: status not written'))
  return results
}

interface Failure { cc: string; step: Step | null; why: string; said?: string; ms: number; people: number; at: string }

/**
 * The status in /ops-status.json (pipeline.claude.towns): whether pins change, the lists kept and their places, the
 * last countries asked for and the last failures (newest first: which ask, why, the service's words, how long it
 * took), the countries most wanted without a list, and today's checks and asks
 */
async function writeStatus(now: Date, results: FetchResult[]): Promise<void> {
  const prev = JSON.parse(await redis.get(STATUS_KEY) ?? 'null') as { last?: FetchResult[]; fails?: Failure[] } | null
  const day = COUNTS_KEY(now.toISOString().slice(0, 10))
  for (const r of results) await redis.hincrby(day, r.error ? 'list_failed' : 'list_kept', 1)
  if (results.length > 0) await redis.expire(day, 8 * 86_400)
  const metaRaw = await redis.hgetall(META_KEY)
  let places = 0
  for (const v of Object.values(metaRaw ?? {})) { try { places += Number(JSON.parse(v).places) || 0 } catch { /* left out */ } }
  const wantedFlat = await redis.zrevrange(WANTED_KEY, 0, 7, 'WITHSCORES')
  const wanted: Record<string, number> = {}
  for (let i = 0; i + 1 < wantedFlat.length; i += 2) wanted[wantedFlat[i]!] = Number(wantedFlat[i + 1])
  const counts = await redis.hgetall(day)
  const fresh: Failure[] = results.filter(r => r.error).reverse().map(r => ({
    cc: r.cc, step: r.step ?? null, why: r.error!, ...(r.said ? { said: r.said } : {}), ms: r.ms, people: r.people, at: now.toISOString(),
  }))
  const paused = await redis.ttl(PAUSE_KEY)
  const status = {
    live,
    at: now.toISOString(),
    lists: Object.keys(metaRaw ?? {}).length,
    places,
    last: results.some(r => !r.error)
      ? results.filter(r => !r.error).map(r => ({ cc: r.cc, places: r.places, ms: r.ms, people: r.people, ...(r.byPeople ? { byPeople: true } : {}), ...(r.kept ? { kept: true } : {}) }))
      : (prev?.last ?? []),
    fails: [...fresh, ...(prev?.fails ?? [])].slice(0, FAILS_KEPT),
    paused_s: paused > 0 ? paused : 0,
    wanted,
    today: Object.fromEntries(Object.entries(counts ?? {}).map(([k, v]) => [k, Number(v)])),
  }
  await redis.set(STATUS_KEY, JSON.stringify(status), 'EX', 14 * 86_400)
}

/**
 * Started once by index.ts: the waiting checks run every minute, a country is asked for every 10 minutes from
 * 20 minutes after the start (once the start-up's own work is over)
 */
export function startTownLists(): void {
  if (started) return
  started = true
  for (const key of OLD_SIZE_KEYS) redis.del(key).catch(() => 0)
  // a run's lock left by the process before this one, stopped mid-run by a deploy, would keep every list waiting up to
  // an hour (a run of a big country's list takes 10 to 25 minutes from the server; the scraper runs one process)
  redis.del(LOCK_KEY).catch(() => 0)
  setInterval(() => { runTownChecks().catch(err => logger.warn({ err }, 'Town list: checks failed')) }, 60_000).unref?.()
  const refresh = () => { refreshTownLists().catch(err => logger.warn({ err }, 'Town list: refresh failed')) }
  setTimeout(() => {
    refresh()
    setInterval(refresh, 10 * 60_000).unref?.()
  }, 20 * 60_000).unref?.()
}

/** For the tests: the checks waiting, the lists in memory, and whether the checks are taken */
export const __forTests = {
  /** Pins moved or not (TOWNS_LIVE stays false in the code until Devon's bar is cleared) */
  live: (on: boolean) => { live = on },
  waiting,
  lists,
  missing,
  start: () => { started = true },
  stop: () => { started = false; waiting.splice(0, waiting.length); lists.clear(); missing.clear(); nextAskAt = 0 },
  /** The asks paced or not (the tests of the asking, which move the clock themselves, ask unpaced) */
  pace: (on: boolean) => { pacing = on; nextAskAt = 0 },
}
