/**
 * The citation the coverage gap carries (Dec 12, 2026; Devon passed on an outside review: "The public Week 49 API
 * response gives the correct outlet counts and dates, but the JSON doesn't name WorldPulse as the publisher or link
 * back to the exact report. A tool can carry the numbers into an answer without carrying the credit.").
 *
 * Two sources, each credited for its own part, as the report page says: the outlet counts and the ranking are
 * WorldPulse's (the news websites it placed in each country, lib/coverage-gap.ts); the people displaced are UNHCR's
 * (Refugee Data Finder, CC BY 4.0). The link is the report's own page: a finished week's archive
 * (/under-reported/2026-W49), whose figures don't change, or the live page for the last 7 days, with the time its
 * figures were made. Like the story citations (lib/story-citation.ts) it asks for credit and sets no new terms.
 */
import { citationTime, TERMS_URL } from './story-citation'
import type { CoverageGap } from './coverage-gap'

const SITE = (process.env.SITE_URL || 'https://world-pulse.io').replace(/\/+$/, '')
const API = (process.env.API_PUBLIC_URL || 'https://api.world-pulse.io').replace(/\/+$/, '')

/** How WorldPulse counts outlets (apps/web/src/app/how-we-count); the report page's "How it's counted" says the rest */
export const GAP_METHOD_URL = `${SITE}/how-we-count`
/** Where UNHCR's figures come from (apps/web/src/lib/coverage-gap.ts UNHCR_DATA_URL) */
export const UNHCR_DATA_URL = 'https://www.unhcr.org/refugee-statistics/'
export const GAP_CREDIT = 'Please credit WorldPulse and link to this report when you use its outlet counts, as WorldPulse\'s terms ask; the people displaced are UNHCR\'s figures (CC BY 4.0).'

export interface CoverageGapCitation {
  /** Who made the report: its outlet counts and ranking */
  source: 'WorldPulse'
  /** "Under-reported crises: Nov 30 – Dec 6, 2026", the report page's title */
  title: string
  /**
   * The line to quote as it stands: 'WorldPulse, "Under-reported crises: Nov 30 – Dec 6, 2026" (week 2026-W49),
   * https://world-pulse.io/under-reported/2026-W49. Outlet counts: WorldPulse; people displaced: UNHCR (2025 figures,
   * CC BY 4.0).'
   */
  text: string
  /** The report's page: a finished week's archive, or the live page for the last 7 days */
  url: string
  /** The window counted (ISO), its end not included, as the response's own start and end */
  start: string
  end: string
  /** When its figures were made (ISO) */
  asOf: string | null
  /** The same figures as data */
  data: string
  /** How it is counted */
  method: string
  /** The people displaced: UNHCR's figures, credited to UNHCR */
  displacement: { source: 'UNHCR Refugee Data Finder'; year: number | null; license: 'CC BY 4.0'; url: string }
  /** The credit WorldPulse asks for, and its terms */
  credit: string
  terms: string
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayOf = (t: Date) => `${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}`

/**
 * The days a window covers, its end not included (UTC): "Nov 30 – Dec 6, 2026", "Dec 7–13, 2026",
 * "Dec 28, 2026 – Jan 3, 2027"; '' when a time is missing
 */
export function gapDays(start: string | null | undefined, end: string | null | undefined): string {
  const a = new Date(Date.parse(start ?? ''))
  const b = new Date(Date.parse(end ?? '') - 1)
  if (!Number.isFinite(a.getTime()) || !Number.isFinite(b.getTime()) || b.getTime() < a.getTime()) return ''
  if (a.getUTCFullYear() !== b.getUTCFullYear()) return `${dayOf(a)}, ${a.getUTCFullYear()} – ${dayOf(b)}, ${b.getUTCFullYear()}`
  if (a.getUTCMonth() !== b.getUTCMonth()) return `${dayOf(a)} – ${dayOf(b)}, ${b.getUTCFullYear()}`
  if (a.getUTCDate() === b.getUTCDate()) return `${dayOf(a)}, ${a.getUTCFullYear()}`
  return `${dayOf(a)}–${b.getUTCDate()}, ${b.getUTCFullYear()}`
}

export type GapWindow = Pick<CoverageGap, 'window' | 'week' | 'start' | 'end'> & Partial<Pick<CoverageGap, 'unhcrYear' | 'generatedAt'>>

/** The coverage gap's citation: WorldPulse's report, its page and how it is counted, UNHCR's figures credited to UNHCR */
export function coverageGapCitation(g: GapWindow): CoverageGapCitation {
  const week = g.window === 'week' && g.week ? g.week : null
  const days = gapDays(g.start, g.end)
  const asOf = Number.isFinite(Date.parse(g.generatedAt ?? '')) ? new Date(Date.parse(g.generatedAt!)).toISOString() : null
  const url = week ? `${SITE}/under-reported/${week}` : `${SITE}/under-reported`
  const title = week ? `Under-reported crises: ${days || `week ${week}`}` : 'Under-reported crises: the last 7 days'
  // a finished week is said by its name; the last 7 days by their days and when they were counted
  const when = week
    ? (days ? `week ${week}` : '')
    : [days, asOf ? `as of ${citationTime(asOf)}` : ''].filter(Boolean).join(', ')
  const year = typeof g.unhcrYear === 'number' && Number.isFinite(g.unhcrYear) ? g.unhcrYear : null
  return {
    source: 'WorldPulse',
    title,
    text: `WorldPulse, "${title}"${when ? ` (${when})` : ''}, ${url}. Outlet counts: WorldPulse; people displaced: UNHCR (${year ? `${year} figures, ` : ''}CC BY 4.0).`,
    url,
    start: g.start,
    end: g.end,
    asOf,
    data: `${API}/api/v1/coverage-gap${week ? `?week=${week}` : ''}`,
    method: GAP_METHOD_URL,
    displacement: { source: 'UNHCR Refugee Data Finder', year, license: 'CC BY 4.0', url: UNHCR_DATA_URL },
    credit: GAP_CREDIT,
    terms: TERMS_URL,
  }
}
