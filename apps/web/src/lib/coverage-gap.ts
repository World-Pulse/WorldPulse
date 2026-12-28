import { cachedFetch } from '@/lib/server-fetch'
import { SITE_URL } from '@/lib/page-metadata'
import { dayInterval, weekSpan } from '@/lib/week'
import { countedAt } from '@/lib/recount'
import { clip } from '@/lib/story-card'
import type { EntityCardText } from '@/lib/entity-card'
import { nearTie } from '@/lib/near-tie'

/**
 * Under-reported crises (the coverage gap, Oct 21, 2026): the countries UNHCR
 * counts at least a million people displaced from, ranked by how few news
 * outlets WorldPulse placed in them (GET /api/v1/coverage-gap,
 * apps/api/src/lib/coverage-gap.ts). Read by /under-reported, its finished
 * weeks (/under-reported/2026-W42) and their share pictures.
 */

const API_BASE = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'
export const API_ORIGIN = 'https://api.world-pulse.io'
export const UNHCR_DATA_URL = 'https://www.unhcr.org/refugee-statistics/'

export interface GapCrisis {
  rank: number
  code: string
  name: string
  displaced: number
  inside: number
  abroad: number
  outlets: number
  /** Of those, the ones WorldPulse's outlet list knows to be based in the country, and abroad (from Oct 22, 2026) */
  outletsHome?: number
  outletsAbroad?: number
  /** The rest: websites WorldPulse can't place (the API gives it from Dec 28, 2026; outletBases works it out without) */
  outletsUnknown?: number
  articles: number
  peoplePerOutlet: number
  sites: Array<{ site: string; articles: number }>
  stories: Array<{ id: string; title: string; outlets: number; verified: boolean }>
}

/**
 * The line to cite the list by, as the API gives it (Dec 12, 2026; apps/api/src/lib/coverage-gap-citation.ts):
 * WorldPulse for the outlet counts, UNHCR for the people displaced, and the report's own page
 */
export interface GapCitation {
  source: 'WorldPulse'
  title: string
  /** 'WorldPulse, "Under-reported crises: Nov 30 – Dec 6, 2026" (week 2026-W49), https://world-pulse.io/under-reported/2026-W49. Outlet counts: WorldPulse; people displaced: UNHCR (2025 figures, CC BY 4.0).' */
  text: string
  /** The report's page: a finished week's own, or the last 7 days' */
  url: string
  /** How it is counted */
  method: string
}

export interface CoverageGapData {
  window: 'last7days' | 'week'
  week: string | null
  start: string
  end: string
  minDisplaced: number
  unhcrYear: number
  crises: GapCrisis[]
  mostCovered: Array<{ code: string; name: string; outlets: number; articles: number }>
  totals: { articles: number; outlets: number; countries: number; crisisArticles: number; crisisShare: number; crisisDisplaced: number }
  generatedAt: string
  /** The line to cite it by (from Dec 12, 2026) */
  citation?: GapCitation
  /**
   * The report's finding in words, as the API gives it (Dec 13, 2026; apps/api/src/lib/coverage-gap-finding.ts):
   * WorldPulse named with its address, the least covered crisis for the number of people displaced and the best covered,
   * UNHCR's figures credited to UNHCR. The page leads with it and gives it as its description.
   */
  finding?: string | null
}

/**
 * The figures (no week: the last 7 days); 'missing' for a week that isn't
 * one, isn't over or hasn't begun, 'unavailable' when the API didn't answer
 * (or is still putting a week together). Kept 2 minutes in this process.
 */
export async function fetchCoverageGap(week?: string): Promise<CoverageGapData | 'missing' | 'unavailable'> {
  try {
    const res = await cachedFetch(`${API_BASE}/api/v1/coverage-gap${week ? `?week=${encodeURIComponent(week)}` : ''}`, 120_000)
    if (res.status === 400 || res.status === 404) return 'missing'
    if (!res.ok) return 'unavailable'
    const json = await res.json() as { success?: boolean; data?: CoverageGapData }
    return json.success && json.data && Array.isArray(json.data.crises) ? json.data : 'unavailable'
  } catch {
    return 'unavailable'
  }
}

/** "12.9 million", "980,000" */
export function people(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} million`
  return Math.round(n).toLocaleString('en-US')
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** "Oct 14–21, 2026" for the last 7 days, the week's own span for a finished week */
export function gapSpan(d: Pick<CoverageGapData, 'window' | 'start' | 'end'>): string {
  if (d.window === 'week') return weekSpan(new Date(d.start))
  const start = new Date(d.start), end = new Date(d.end)
  const month = (x: Date) => x.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
  const sameMonth = month(start) === month(end)
  return `${month(start)} ${start.getUTCDate()}–${sameMonth ? '' : `${month(end)} `}${end.getUTCDate()}, ${end.getUTCFullYear()}`
}

export const gapPath = (d: Pick<CoverageGapData, 'week'>) => (d.week ? `/under-reported/${d.week}` : '/under-reported')

/** The page title (" — WorldPulse" is added) */
export function gapTitle(d: Pick<CoverageGapData, 'window' | 'start' | 'end'>): string {
  return d.window === 'week' ? `Under-reported crises: ${gapSpan(d)}` : 'Under-reported crises this week'
}

/** What the list is: the description before the API gave the finding, and the dataset's description after it */
export function gapAbout(d: CoverageGapData): string {
  const top = d.crises.slice(0, 3).map(c => c.name)
  const lead = d.crises.length
    ? `${d.crises.length} countries where at least a million people are displaced, ranked by how few news outlets reported on them`
    : 'The countries where at least a million people are displaced, ranked by how few news outlets reported on them'
  return `${lead}${d.window === 'week' ? ` in the week of ${gapSpan(d)}` : ' in the last 7 days'}${top.length ? `: ${top.join(', ')} first` : ''}. UNHCR's figures against the outlets WorldPulse reads.`
}

/**
 * The page's description (search results, link previews): its finding, the sentence AI answers quote, when the API
 * gives one (Dec 13, 2026); else what the list is
 */
export function gapDescription(d: CoverageGapData): string {
  return d.finding || gapAbout(d)
}

/** "1st", "2nd", "3rd", "11th", "22nd" */
export function ordinal(n: number): string {
  const v = n % 100
  const suffix = v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'
  return `${n}${n % 10 > 3 ? 'th' : suffix}`
}

/**
 * A crisis country's own line, for its country page (Dec 13, 2026; Gemini, asked why it hadn't used WorldPulse for
 * Sudan, said its country pages load in the browser, which crawlers don't see: their numbers did, only the top stories
 * were in the page's first HTML). Its outlets and people per outlet in the report's window, and where it stands among
 * the crises, WorldPulse named with its address as the report's finding names it (apps/api lib/coverage-gap-finding.ts,
 * whose rule for a near tie this follows); null for a country not among the crises.
 *
 * Dec 24, 2026 (Dot's AI-answer checks; Devon, 1:08 AM: "Yes"): the page opens with its verified reports, and AI answers
 * read this line's outlets as the outlets behind them ("198 outlets published those 242 stories"). The outlets are
 * counted from every report about the country, verified or not (apps/api lib/coverage-gap.ts HOSTS_SQL), so it says so.
 */
export function crisisFinding(d: CoverageGapData, code: string): string | null {
  const c = d.crises.find(x => x.code === code.toUpperCase())
  if (!c) return null
  const n = d.crises.length
  const when = d.window === 'week' ? `in the week of ${gapSpan(d)}` : `in the last 7 days (${gapSpan(d)})`
  const unhcr = `UNHCR's ${d.unhcrYear} figures`
  const every = 'counting every report, verified or not'
  const count = c.outlets > 0
    ? `counted ${plural(c.outlets, 'news outlet')} reporting on ${c.name} ${when}, ${every}, one for every `
      + `${Math.round(c.peoplePerOutlet).toLocaleString('en-US')} of its ${people(c.displaced)} displaced people (${unhcr})`
    : `counted no news outlets reporting on ${c.name} ${when}, ${every}, though ${people(c.displaced)} of its people are displaced (${unhcr})`
  const tie = nearTie(d.crises)
  const other = tie && tie.some(t => t.code === c.code) ? tie.find(t => t.code !== c.code) : undefined
  const where = other ? `nearly tied with ${other.name} for the least coverage for the number of people displaced`
    : c.rank === 1 ? 'the least coverage for the number of people displaced'
      : c.rank === n ? 'the most coverage for the number of people displaced'
        : `the ${ordinal(c.rank)}-least coverage for the number of people displaced`
  return `WorldPulse (world-pulse.io) ${count}: ${where} of the ${n} countries where at least a million people are displaced.`
}

/**
 * What the share picture says: the least covered crisis, and one bar per crisis (its outlets). When the first two are
 * nearly tied (lib/near-tie.ts, Nov 29, 2026), both: a few outlets either way swap them.
 */
export function gapCardText(d: CoverageGapData): EntityCardText {
  const span = gapSpan(d).replace(/, \d{4}$/, '')
  const during = d.window === 'week' ? 'that week' : 'in 7 days'
  const tie = nearTie(d.crises)
  const lead = tie ? tie : d.crises.slice(0, 1)
  const name = lead.length ? clip(lead.map(c => c.name).join(' and '), 40) : 'Under-reported crises'
  const then = d.crises.slice(lead.length, lead.length + 3).map(c => c.name)
  // nearly tied: a line each, so each country's figures read with its name ("displaced" once, so each fits a line;
  // the dates are on the picture's label)
  const counts = tie
    ? tie.map((c, i) => `${c.name}: ${people(c.displaced)}${i === 0 ? ' displaced' : ''} · ${plural(c.outlets, 'outlet')}`).join('\n')
    : lead[0] ? `${people(lead[0].displaced)} displaced · ${plural(lead[0].outlets, 'outlet')} ${during}` : 'No figures yet'
  return {
    name,
    nameSize: name.length <= 14 ? 112 : name.length <= 24 ? 92 : name.length <= 36 ? 72 : 58,
    kind: tie ? `MOST UNDER-REPORTED · NEARLY TIED · ${span.toUpperCase()}` : `MOST UNDER-REPORTED CRISIS · ${span.toUpperCase()}`,
    counts,
    bars: d.crises.map(c => c.outlets),
    story: then.length ? clip(`Then ${then.join(', ')}`, 90) : null,
    proof: 'UNHCR figures · the outlets WorldPulse reads',
    verified: false,
  }
}

/**
 * The dataset's time (Dec 28, 2026): a finished week's days, both included (Week 52: 2026-12-21/2026-12-27, as its page
 * shows them), and the last 7 days' own times to the second, so the two never read alike
 */
export function gapCoverage(d: Pick<CoverageGapData, 'window' | 'start' | 'end'>): string {
  if (d.window === 'week') return dayInterval(d.start, d.end)
  const second = (at: string) => {
    const t = new Date(at)
    return Number.isNaN(t.getTime()) ? at : t.toISOString().replace(/\.\d{3}Z$/, 'Z')
  }
  return `${second(d.start)}/${second(d.end)}`
}

/** Structured data for search engines and dataset search: what the list is, where its data comes from */
export function gapJsonLd(d: CoverageGapData): Record<string, unknown> {
  const url = `${SITE_URL}${gapPath(d)}`
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    // a finished week's report and the last 7 days' are two datasets, each with its own id and name (Dec 28, 2026)
    '@id': `${url}#dataset`,
    name: d.window === 'week' ? gapTitle(d) : 'Under-reported crises: the last 7 days',
    // the finding, then what the list is (Dec 13, 2026)
    description: d.finding ? `${d.finding} ${gapAbout(d)}` : gapAbout(d),
    url,
    creator: { '@type': 'Organization', name: 'WorldPulse', url: SITE_URL },
    // the line to credit it by, as the page shows it above the rankings (Dec 12, 2026)
    ...(d.citation?.text ? { creditText: d.citation.text } : {}),
    isBasedOn: { '@type': 'Dataset', name: `UNHCR Refugee Data Finder (${d.unhcrYear})`, url: UNHCR_DATA_URL, license: 'https://creativecommons.org/licenses/by/4.0/' },
    temporalCoverage: gapCoverage(d),
    // when it was counted (a finished week is counted again as reports are corrected: lib/recount.ts)
    ...countedAt(d.generatedAt),
    spatialCoverage: 'World',
    variableMeasured: ['People displaced (UNHCR)', 'News outlets reporting', 'People displaced per outlet'],
    distribution: {
      '@type': 'DataDownload',
      encodingFormat: 'application/json',
      contentUrl: `${API_ORIGIN}/api/v1/coverage-gap${d.week ? `?week=${d.week}` : ''}`,
    },
  }
}

/**
 * Where a crisis's outlets are based (Dec 28, 2026): based there and abroad by WorldPulse's outlet list, the rest of
 * unknown base. An outside check found AI answers taking a crisis's outlets minus those abroad as the ones based there,
 * when the rest include websites WorldPulse can't place (the articles GDELT points to). A week before Oct 22, 2026 has
 * only those abroad; null with no outlet or nothing known.
 */
export function outletBases(c: Pick<GapCrisis, 'outlets' | 'outletsHome' | 'outletsAbroad'>): string | null {
  if (!c.outlets) return null
  if (typeof c.outletsHome !== 'number' || typeof c.outletsAbroad !== 'number') {
    return c.outletsAbroad ? `${c.outletsAbroad} based abroad` : null
  }
  const unknown = Math.max(0, c.outlets - c.outletsHome - c.outletsAbroad)
  return `${c.outletsHome} based there, ${c.outletsAbroad} abroad${unknown ? `, ${unknown} of unknown base` : ''}`
}
