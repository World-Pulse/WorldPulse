/**
 * The WorldPulse Count, and the citation every story record carries (Dec 7, 2026; Devon, on putting WorldPulse's
 * mark on what the AI crawlers take: "Why wouldn't we proceed with all of these?").
 *
 * The WorldPulse Count is the number WorldPulse gives with every story: how many outlets (websites) reported it in
 * the two days up to its newest report (lib/story-window.ts). It has a name so that a quote of the number carries
 * WorldPulse's name inside it: AI answers often keep a number and drop where it came from.
 *
 * The count moves as reports come in, so it is cited with the time it was counted: on Dec 7 ChatGPT gave 324 outlets
 * for the F-16 story while its page said 311, which read as an error. With the time, and the story's count history
 * (GET /api/v1/stories/:id/count-history, lib/story-count-history.ts), anyone can check a quoted number against the
 * moment it was quoted.
 *
 * WorldPulse's terms (world-pulse.io/terms) already ask for a link back; the citation points to them and sets no
 * new license (Devon's decision, open on Dec 7).
 */

export const COUNT_NAME = 'WorldPulse Count'

const SITE = (process.env.SITE_URL || 'https://world-pulse.io').replace(/\/+$/, '')
const API = (process.env.API_PUBLIC_URL || 'https://api.world-pulse.io').replace(/\/+$/, '')

/** Where the count is explained (apps/web/src/app/how-we-count) */
export const COUNT_METHOD_URL = `${SITE}/how-we-count#worldpulse-count`
export const TERMS_URL = `${SITE}/terms`
export const CREDIT = 'Credit WorldPulse and link to the story\'s page when you use its counts, as WorldPulse\'s terms ask.'

export interface StoryCitation {
  /** "WorldPulse Count" */
  measure: string
  source: 'WorldPulse'
  /**
   * The line to quote as it stands: "WorldPulse Count: 311 outlets in 52 countries (verified), as of Dec 8, 2026,
   * 03:13 UTC. Source: WorldPulse, https://world-pulse.io/signals/<id>"
   */
  text: string
  /** The story's page */
  url: string
  /** When it was counted (ISO) */
  asOf: string
  /** Its newest report then: where its counted two days end (ISO), when known */
  countedUpTo: string | null
  /** Every count it has had, with when */
  history: string
  /** How it is counted */
  method: string
  /** The credit WorldPulse asks for, and its terms */
  credit: string
  terms: string
}

export interface CitationFacts {
  /** The story's id (its first report's), for its count history */
  storyId: string
  /** The report whose page to cite: the story's one page for search engines when it has one */
  pageId?: string | null
  /** Outlets in its last two days (the WorldPulse Count) */
  outlets: number
  /** How many countries they are from (said from 2) */
  countries?: number | null
  verified: boolean
  /** When it was counted */
  asOf: string | Date
  /** Its newest report then */
  countedUpTo?: string | Date | null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n: number) => String(n).padStart(2, '0')

/** "Dec 8, 2026, 03:13 UTC" (UTC, as the story pages give times), or '' for no time */
export function citationTime(at: string | Date | null | undefined): string {
  const t = at instanceof Date ? at.getTime() : Date.parse(at ?? '')
  if (!Number.isFinite(t)) return ''
  const d = new Date(t)
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`
}

const iso = (at: string | Date | null | undefined): string | null => {
  const t = at instanceof Date ? at.getTime() : Date.parse(at ?? '')
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** "311 outlets in 52 countries (verified)", the count as the citation says it, or '' for none */
export function countWords(outlets: number, countries: number | null | undefined, verified: boolean): string {
  const n = Math.max(0, Math.floor(Number(outlets) || 0))
  if (n <= 0) return ''
  const c = Math.floor(Number(countries) || 0)
  return `${n} outlet${n === 1 ? '' : 's'}${c >= 2 ? ` in ${c} countries` : ''} (${verified ? 'verified' : 'not verified yet'})`
}

/** A story's page: the page given (its one page for search engines, or the report listed), else its first report's */
export function storyPage(storyId: string, pageId?: string | null): string {
  return `${SITE}/signals/${pageId || storyId}`
}

/** A story's citation, or null when no outlet has reported it or the time is unknown */
export function storyCitation(f: CitationFacts): StoryCitation | null {
  const count = countWords(f.outlets, f.countries, f.verified)
  const asOf = iso(f.asOf)
  if (!count || !asOf || !f.storyId) return null
  const url = storyPage(f.storyId, f.pageId)
  return {
    measure: COUNT_NAME,
    source: 'WorldPulse',
    text: `${COUNT_NAME}: ${count}, as of ${citationTime(asOf)}. Source: WorldPulse, ${url}`,
    url,
    asOf,
    countedUpTo: iso(f.countedUpTo ?? null),
    history: `${API}/api/v1/stories/${f.storyId}/count-history`,
    method: COUNT_METHOD_URL,
    credit: CREDIT,
    terms: TERMS_URL,
  }
}

/** The response schema of a story's citation, for routes that list their response (fast-json-stringify sends only those) */
export const STORY_CITATION_SCHEMA = {
  type: ['object', 'null'],
  properties: {
    measure: { type: 'string' }, source: { type: 'string' }, text: { type: 'string' }, url: { type: 'string' },
    asOf: { type: 'string' }, countedUpTo: { type: ['string', 'null'] }, history: { type: 'string' },
    method: { type: 'string' }, credit: { type: 'string' }, terms: { type: 'string' },
  },
} as const
