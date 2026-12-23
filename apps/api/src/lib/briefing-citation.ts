/**
 * The citation the daily briefing carries (Dec 12, 2026; Devon passed on the next item of an outside review: the
 * response of GET /api/v1/briefing/daily "has a date, generation time, and source counts, but no explicit publisher
 * credit or briefing link. Add a cite-ready line for WorldPulse's compilation and counts, while preserving credit for
 * the underlying reporting.").
 *
 * Two parts, each credited to its own: the selection (the day's stories, each event once, ranked) and the outlet
 * counts are WorldPulse's; the reporting is each story's outlets', named in its item (outlets) and on its page (url),
 * where each report links the outlet's own article. The link: the briefing page for the last 24 hours; a past day or
 * one category has no page of its own (the page shows the last 24 hours, its category filter is not in its address),
 * so its exact data. Like the story citations (lib/story-citation.ts) it asks for credit and sets no new terms.
 */
import { citationTime, TERMS_URL } from './story-citation'

const SITE = (process.env.SITE_URL || 'https://world-pulse.io').replace(/\/+$/, '')
const API = (process.env.API_PUBLIC_URL || 'https://api.world-pulse.io').replace(/\/+$/, '')

/** The Daily Briefing page (apps/web/src/app/briefing): the last 24 hours */
export const BRIEFING_PAGE = `${SITE}/briefing`
/** How WorldPulse counts outlets (apps/web/src/app/how-we-count) */
export const BRIEFING_METHOD_URL = `${SITE}/how-we-count`
export const BRIEFING_CREDIT = 'Please credit WorldPulse for the briefing\'s selection and outlet counts and link to it, as WorldPulse\'s terms ask; the reporting is each story\'s outlets\', so credit them for it.'
export const BRIEFING_REPORTING = 'Each story\'s reporting is its outlets\': its item names them (outlets) and links its page (url), where each report links the outlet\'s own article.'

export interface BriefingCitation {
  /** Who chose the stories and counted their outlets */
  source: 'WorldPulse'
  /** "Daily Briefing: the last 24 hours", or "Daily Briefing: Dec 11, 2026", with its category when one was picked */
  title: string
  /**
   * The line to quote as it stands: 'WorldPulse, "Daily Briefing: the last 24 hours" (as of Dec 12, 2026, 19:58 UTC),
   * https://world-pulse.io/briefing. Selection and outlet counts: WorldPulse; reporting: each story's outlets.'
   */
  text: string
  /** What to link: the briefing page for the last 24 hours; a past day's or a category's exact data */
  url: string
  /** The briefing page (the last 24 hours) */
  page: string
  /** The day (YYYY-MM-DD, UTC) */
  date: string
  /** 'last24h': the 24 hours up to asOf; 'day': that day (UTC) */
  window: 'last24h' | 'day'
  category: string | null
  /** When its stories were ranked and counted (ISO) */
  asOf: string
  /** The stories in it */
  stories: number
  /** The same briefing as data */
  data: string
  /** How the outlets are counted */
  method: string
  /** Where the reporting's credit goes */
  reporting: string
  /** The credit WorldPulse asks for, and its terms */
  credit: string
  terms: string
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Dec 12, 2026" from "2026-12-12" (UTC), or the text as it is */
function dayName(day: string): string {
  const t = new Date(`${day}T00:00:00.000Z`)
  return Number.isFinite(t.getTime()) ? `${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}, ${t.getUTCFullYear()}` : day
}

export interface BriefingFacts {
  /** The day (YYYY-MM-DD, UTC): the one asked for, or today's for the last 24 hours */
  date: string
  window: 'last24h' | 'day'
  category?: string | null
  /** When its stories were ranked and counted */
  generatedAt: string
  stories: number
}

/** The daily briefing's citation: WorldPulse's selection and counts, the reporting credited to its outlets */
export function briefingCitation(b: BriefingFacts): BriefingCitation {
  const category = b.category || null
  const q = new URLSearchParams()
  if (b.window === 'day') q.set('date', b.date)
  if (category) q.set('category', category)
  const data = `${API}/api/v1/briefing/daily${q.toString() ? `?${q.toString()}` : ''}`
  const url = b.window === 'last24h' && !category ? BRIEFING_PAGE : data
  const title = `Daily Briefing: ${b.window === 'day' ? dayName(b.date) : 'the last 24 hours'}${category ? ` (${category})` : ''}`
  // A closed day keeps its counts (its reports are those of that day); the last 24 hours, or a day still running, move
  const end = new Date(`${b.date}T23:59:59.999Z`).getTime()
  const moving = b.window === 'last24h' || !(new Date(b.generatedAt).getTime() > end)
  const time = moving ? citationTime(b.generatedAt) : ''
  return {
    source: 'WorldPulse',
    title,
    text: `WorldPulse, "${title}"${time ? ` (as of ${time})` : ''}, ${url}. Selection and outlet counts: WorldPulse; reporting: each story's outlets.`,
    url,
    page: BRIEFING_PAGE,
    date: b.date,
    window: b.window,
    category,
    asOf: b.generatedAt,
    stories: b.stories,
    data,
    method: BRIEFING_METHOD_URL,
    reporting: BRIEFING_REPORTING,
    credit: BRIEFING_CREDIT,
    terms: TERMS_URL,
  }
}

/** The response schema of the citation (fast-json-stringify sends only the properties a route's schema lists) */
export const BRIEFING_CITATION_SCHEMA = {
  type: 'object',
  properties: {
    source: { type: 'string' }, title: { type: 'string' }, text: { type: 'string' }, url: { type: 'string' },
    page: { type: 'string' }, date: { type: 'string' }, window: { type: 'string' }, category: { type: ['string', 'null'] },
    asOf: { type: 'string' }, stories: { type: 'integer' }, data: { type: 'string' }, method: { type: 'string' },
    reporting: { type: 'string' }, credit: { type: 'string' }, terms: { type: 'string' },
  },
} as const
