/**
 * The headline a story's page leads with: the one that says what most of its reports say, never a follow-up
 * (Dec 13, 2026; Devon, 10:57 AM: "Ok on all of these proceed", item 9: "The held story-headline fix, turned into a
 * tested rule"). The held fix pinned one story's headline by hand (lib/story-headlines.ts: the revenge dress story
 * leads with the sale), Devon, Dec 12, 5:14 PM: "Before making this a sitewide rule, test that a follow-up can't
 * replace the headline describing the main event." A story's page is its first verified report's (its citation names
 * it), so it kept that report's headline: the Serbia blasts story (528 outlets, Dec 13) led in Russian, a story's
 * announcement led after the event, and a mixed-up first report led a story about something else.
 *
 * The rule, over the reports the page has (its first 10 and last 40):
 * - in English when two or more of them are (the site's language), else in the language most of them are in;
 * - a verified report with a real headline (not GDELT's "<event> in <place>", a placeholder, a date or a roundup);
 * - never a follow-up, an explainer or a reaction (FOLLOW_UP: "a day after", "still", "what we know", "How…",
 *   "mourns", "condemns", "from the archives"…), and they have no say in which: however many come, the headline stays
 *   (in English, where these words are known);
 * - the one whose words most of the others share (the mean of its word overlap with each), the earliest on a tie;
 * - the page keeps its own headline when that is one of them and says nearly as much (KEEP_OWN of the best's
 *   overlap), so a good headline doesn't change for another wording of the same event, and when the best can't be
 *   about the same event (sameEvent: another country, or too few words in common), as in a story that merged two;
 * - null when none shares a word with another (nothing they agree on): the page keeps its own.
 * A headline pinned by hand comes first (routes/stories.ts); the story list's headline goes under "Latest update".
 */
import { headlineWords, looksLikeEventTemplate, samePlace, PLACEHOLDER_TITLES, ROUNDUP_TITLE_SQL, DATE_TITLE_SQL } from './story-list'

/** Headlines that follow the main event rather than say it (English; case-insensitive unless noted) */
export const FOLLOW_UP: readonly RegExp[] = [
  // time since it: "a day after", "two weeks on", "a year later", "hours since"
  /\b(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:hours?|days?|weeks?|months?|years?)\s+(?:after|since|on|later)\b/i,
  /\bstill\b/i, /\baftermath\b/i, /\bin the wake of\b/i,
  // explainers, analysis, quizzes, archives, galleries
  /\bwhat we know\b/i, /\bwhat to know\b/i, /\bwhy it matters\b/i, /\bexplain(?:ed|er)\b/i, /\banalysis\b/i, /\bopinion\b/i,
  /\blive updates\b/i, /\blive(?: blog)?:/i, /\bquiz\b/i, /\bfill in the blank\b/i, /^from the archives?\b/i,
  /\bin (?:pictures|photos)\b/i, /^(?:watch|video|photos?|listen|podcast)\s*:/i,
  // a question asked of it: "India, Canada announce trade deal: How do they each gain?"
  /\b(?:how|what|why) (?:do|does|did|will|would|could|can|is|are|was|were)\b[^.?!]*\?/i,
  // reactions
  /\bmourn(?:s|ing)?\b/i, /\bpays? tribute\b/i, /\btributes\b/i, /\bcondolences?\b/i, /\bcondoles?\b/i, /\bprays? for\b/i,
  /\breacts?\b/i, /\breactions?\b/i, /\bcondemn(?:s|ed|ing)?\b/i, /\bvigil\b/i, /\bfuneral\b/i,
  // "Tinubu congratulates Anthony Joshua on victory over Tyson Fury" (Dec 13, 2026, the 140-story check)
  /\bcongratulat(?:es|ed|ing|ions?)\b/i, /\bhail(?:s|ed)\b/i,
  // the aftermath (live, Dec 13, 2026: "Survivors in shock after Serbian factory blasts" outscored "Massive blasts rock
  // Serbia's Belgrade in defense factory explosion" on the 528-outlet story)
  /\bin shock\b/i, /\bpick(?:s|ing)? up the pieces\b/i, /\brebuild(?:s|ing)? after\b/i, /\breeling\b/i, /\bcount(?:s|ing)? the cost\b/i,
]
/** A headline led by a question word ("What The … Buyer Plans To Do With It", "How X amplified…"): case-sensitive, so "WHO" (the World Health Organization) isn't one */
const QUESTION_LED = /^(?:What|Who|Why|How|Where|When|Which)\b(?!['’]s\b)/u

const ROUNDUP = new RegExp(ROUNDUP_TITLE_SQL, 'i')
const DATE_ONLY = new RegExp(DATE_TITLE_SQL, 'i')

/** How close the page's own headline must come to the best (its words' overlap, as a share of the best's) to stay */
export const KEEP_OWN = 0.75

export function isFollowUp(title: string): boolean {
  const t = title.trim()
  return QUESTION_LED.test(t) || FOLLOW_UP.some(re => re.test(t))
}

/** A headline that says what happened: not an event template, a placeholder, a date or a roundup */
export function isRealHeadline(title: string): boolean {
  const t = title.trim()
  return t.length > 0 && !looksLikeEventTemplate(t) && !PLACEHOLDER_TITLES.includes(t.toLowerCase()) && !ROUNDUP.test(t) && !DATE_ONLY.test(t)
}

export interface HeadlineReport {
  id: string
  title: string
  status: string
  language: string | null
  /** ISO time it was stored: the earliest wins a tie */
  createdAt: string
  /** The country it is filed under, when known: a page is never led by a report filed under another (sameEvent) */
  country?: string | null
  /** Where it is placed ("Jashore", "Andhra Pradesh"), when known: across two languages, the places must agree */
  place?: string | null
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  for (const w of a) if (b.has(w)) shared++
  return shared / (a.size + b.size - shared)
}

/** The language the rule reads the story in, and its reports in it */
function pool(reports: readonly HeadlineReport[]): { english: boolean; reports: HeadlineReport[] } {
  const real = reports.filter(r => isRealHeadline(r.title))
  const lang = (r: HeadlineReport) => (r.language ?? '').trim().toLowerCase()
  const english = real.filter(r => lang(r) === 'en')
  if (english.length >= 2) return { english: true, reports: english }
  const counts = new Map<string, number>()
  for (const r of real) counts.set(lang(r), (counts.get(lang(r)) ?? 0) + 1)
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0]
  return { english: top === 'en', reports: top === undefined ? [] : real.filter(r => lang(r) === top) }
}

/**
 * Each candidate's agreement with the story: the mean overlap of its words with every other report's in the pool, best
 * first. Follow-ups have no say: they neither lead nor count, so however many come, the headline stays as it was
 */
export function rankHeadlines(reports: readonly HeadlineReport[]): Array<{ report: HeadlineReport; agreement: number }> {
  const { english, reports: all } = pool(reports)
  const inPool = english ? all.filter(r => !isFollowUp(r.title)) : all
  const words = new Map(inPool.map(r => [r.id, headlineWords(r.title)]))
  return inPool
    .filter(r => r.status === 'verified')
    .map(r => {
      const others = inPool.filter(o => o.id !== r.id)
      const sum = others.reduce((s, o) => s + overlap(words.get(r.id)!, words.get(o.id)!), 0)
      return { report: r, agreement: others.length ? sum / others.length : 0 }
    })
    .sort((a, b) => b.agreement - a.agreement || a.report.createdAt.localeCompare(b.report.createdAt) || a.report.id.localeCompare(b.report.id))
}

/**
 * Whether the best headline can be about the same event as the page's own (Dec 13, 2026; Devon, 11:56 AM, of the
 * rule's downsides: a story that merged two events had its pages led by the other one: the Bonteheuwel shooting's page
 * by "US shooting: 2 dead at Milwaukee mosque", an F-16's by a tanker fire). Yes when the page's is a follow-up (it
 * follows the main event); no when they are filed under different countries; across two languages (their words can't
 * be compared), when filed under the same country and their places don't disagree, or else when their places agree;
 * in one, when they share at least two words that say what they're about, and at least 30% of the shorter's, and two
 * English ones a name
 */
export function sameEvent(page: HeadlineReport, best: HeadlineReport): boolean {
  const lang = (r: HeadlineReport) => (r.language ?? '').trim().toLowerCase()
  if (lang(page) === 'en' && isFollowUp(page.title)) return true
  const a = (page.country ?? '').trim().toUpperCase()
  const b = (best.country ?? '').trim().toUpperCase()
  if (a && b && a !== b) return false
  // across two languages the words can't be compared: the places must agree (Dec 13's check: a Bengali page on a
  // crash in Satkania would have been led by one in Jashore, a Kannada page on Kunigal by one in Andhra Pradesh)
  if (lang(page) && lang(best) && lang(page) !== lang(best)) {
    const places = Boolean(page.place && best.place) && samePlace({ title: page.title, place: page.place! }, { title: best.title, place: best.place! })
    // filed under the same country: unless their places disagree, a place that is the country itself agreeing with any
    // of its own (live, Dec 13: the Serbia blasts page, placed in Belgrade, kept its Russian headline because the best
    // English one was placed in "Serbia"); else only when their places agree (a Kannada page on a crash with no
    // country filed would have been led by a crash in Andhra Pradesh)
    if (a && b) return !(page.place && best.place) || places || isCountry(page.place, a) || isCountry(best.place, b)
    return places
  }
  const wa = headlineWords(page.title)
  const wb = headlineWords(best.title)
  let shared = 0
  for (const w of wa) if (wb.has(w)) shared++
  if (shared < 2 || shared < 0.3 * Math.min(wa.size, wb.size)) return false
  // two English headlines that both name someone or somewhere name one in common: two match reports share "beat",
  // "end" and "winless", not their teams ("Brighton … beat Everton" is not "Arsenal Beat Bournemouth", Dec 13's check)
  if (lang(page) === 'en' && lang(best) === 'en') {
    const na = namesIn(page.title)
    const nb = namesIn(best.title)
    if (na.size && nb.size && ![...na].some(n => nb.has(n))) return false
  }
  return true
}

const REGION_NAMES = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }) } catch { return null } })()

/** Whether a place is the country itself ("Serbia" for RS), by the country's English name */
export function isCountry(place: string | null | undefined, code: string): boolean {
  if (!place || !/^[A-Z]{2}$/.test(code)) return false
  let name: string | undefined
  try { name = REGION_NAMES?.of(code) } catch { name = undefined }
  const norm = (t: string) => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()
  return Boolean(name) && norm(place) === norm(name!)
}

/** Words that start with a capital but name no one: articles, linking words, a title-case headline's verbs aside */
const NOT_NAMES = new Set(['the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'of', 'and', 'or', 'but', 'as', 'by', 'with', 'from', 'after',
  'before', 'over', 'into', 'about', 'amid', 'against', 'than', 'then', 'its', 'his', 'her', 'their', 'this', 'that', 'is', 'are', 'was',
  'were', 'be', 'been', 'says', 'said', 'say', 'will', 'would', 'could', 'can', 'may', 'new', 'how', 'why', 'what', 'who', 'when', 'where',
  'live', 'watch', 'video', 'update', 'breaking'])

/** The capitalised words of a headline, lower case, without "'s": the people, places and bodies it names */
export function namesIn(title: string): Set<string> {
  const out = new Set<string>()
  for (const m of title.matchAll(/\p{Lu}[\p{L}\p{N}'’.-]*/gu)) {
    const w = m[0].replace(/['’]s$/u, '').replace(/\.+$/u, '').toLowerCase()
    if (w.length >= 2 && !NOT_NAMES.has(w)) out.add(w)
  }
  return out
}

/**
 * The report whose headline the story's page (`pageId`, its first verified report's) should lead with instead of its
 * own, or null to keep its own: also when the best can't be about the same event as the page's own (sameEvent)
 */
export function mainHeadline(reports: readonly HeadlineReport[], pageId: string | null): HeadlineReport | null {
  const ranked = rankHeadlines(reports)
  const best = ranked[0]
  if (!best || best.agreement <= 0) return null
  if (best.report.id === pageId) return null
  const own = ranked.find(r => r.report.id === pageId)
  if (own && own.agreement >= KEEP_OWN * best.agreement) return null
  const page = reports.find(r => r.id === pageId)
  if (page && isRealHeadline(page.title) && !sameEvent(page, best.report)) return null
  return best.report
}
