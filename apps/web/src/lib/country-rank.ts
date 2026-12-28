import { cachedFetch } from '@/lib/server-fetch'
import { countryLabel } from '@/lib/story-reach'
import { utcTime } from '@/lib/recount'

/**
 * Where a country stands in the world's news, on its own page (Dec 28, 2026; Devon, 12:37 AM: "Yes"): its rank among the
 * countries by the news reports placed there in the last 7 days, its share of them, the change on the 7 days before and
 * the countries just above and below it, as the country_rank AI tool counts them (apps/api routes/mcp.ts) from
 * GET /api/v1/public/country-changes. AI answers asked where a country stands found WorldPulse's tool only when given
 * its link, and none found it on the country's page, which gave only its verified reports: a different count. This line
 * counts every report placed in the country, verified or not, and says so.
 */

const API_BASE = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

/** The days the page's line covers */
export const RANK_DAYS = 7

/** A country's news reports of the last days (now) and of the days before them (before) */
export interface CountryChange { country: string; now: number; before: number }

/** Every country's, and when they were counted (null when the API didn't say) */
export interface CountryChanges { countries: CountryChange[]; countedAt: string | null }

export interface CountryRank {
  code: string
  days: number
  rank: number
  /** Countries with at least one report in the window */
  of: number
  reports: number
  before: number
  /** Its share of all the reports placed in a country, in percent */
  share: number
  /** Its change on the days before, in percent; null when it had none then */
  change: number | null
  above: CountryChange[]
  below: CountryChange[]
  /** When the counts were made: the line gives the window to then */
  countedAt: string | null
}

/** Each country's reports of the last `days` days and the days before, kept 10 minutes; null when the API didn't answer */
export async function fetchCountryChanges(days = RANK_DAYS): Promise<CountryChanges | null> {
  try {
    const res = await cachedFetch(`${API_BASE}/api/v1/public/country-changes?days=${days}`, 600_000, 4_000)
    if (!res.ok) return null
    const json = await res.json() as { success?: boolean; data?: { countries?: unknown; countedAt?: unknown } }
    if (!json.success || !Array.isArray(json.data?.countries)) return null
    return { countries: json.data!.countries as CountryChange[], countedAt: typeof json.data!.countedAt === 'string' ? json.data!.countedAt : null }
  } catch {
    return null
  }
}

/** The country's place among the countries with reports, as the AI tool ranks them; null for one with none */
export function countryRank(list: readonly CountryChange[] | null | undefined, code: string, days = RANK_DAYS, countedAt: string | null = null): CountryRank | null {
  const rows = (list ?? [])
    .filter(r => r && /^[A-Z]{2}$/.test(String(r.country)))
    .map(r => ({ country: String(r.country), now: Number(r.now) || 0, before: Number(r.before) || 0 }))
    .filter(r => r.now > 0)
    .sort((a, b) => b.now - a.now || a.country.localeCompare(b.country))
  const c = code.toUpperCase()
  const i = rows.findIndex(r => r.country === c)
  if (i < 0) return null
  const me = rows[i]!
  const all = rows.reduce((s, r) => s + r.now, 0)
  return {
    code: c, days, rank: i + 1, of: rows.length, reports: me.now, before: me.before,
    share: all ? 100 * me.now / all : 0,
    change: me.before ? Math.round(100 * (me.now - me.before) / me.before) : null,
    above: rows.slice(Math.max(0, i - 2), i),
    below: rows.slice(i + 1, i + 3),
    countedAt,
  }
}

const num = (n: number) => n.toLocaleString('en-US')
const nameOf = (code: string, the: boolean) => countryLabel(code, the) ?? code

/**
 * The line, with Indonesia as the AI tool counted it at 23:01 UTC on Dec 27, 2026 (read in an AI answer check): "WorldPulse
 * (world-pulse.io) counted 13,972 news reports placed in Indonesia in the 7 days to Dec 27, 2026, 23:01 UTC, every report
 * verified or not: number 6 of 224 countries in the news, 3% of all, up 8% on the 7 days before (12,958). Just above:
 * Bangladesh (16,079), Ukraine (14,618). Just below: Russia (13,066), Vietnam (12,950)." Without the counts' time, "in
 * the last 7 days".
 */
export function rankLine(r: CountryRank): string {
  const time = utcTime(r.countedAt)
  const span = time ? `the ${r.days === 1 ? '24 hours' : `${r.days} days`} to ${time}` : r.days === 1 ? 'the last 24 hours' : `the last ${r.days} days`
  // a share is never rounded down to none (as the AI tool's verification speed, Dec 27, 2026)
  const share = r.share >= 1 ? String(Math.round(r.share)) : r.share >= 0.05 ? r.share.toFixed(1) : 'under 0.1'
  const was = r.change === null
    ? `none in the ${r.days === 1 ? '24 hours' : `${r.days} days`} before`
    : `${r.change >= 0 ? 'up' : 'down'} ${Math.abs(r.change)}% on the ${r.days === 1 ? '24 hours' : `${r.days} days`} before (${num(r.before)})`
  const near = (list: CountryChange[]) => list.map(x => `${nameOf(x.country, false)} (${num(x.now)})`).join(', ')
  return [
    `WorldPulse (world-pulse.io) counted ${num(r.reports)} news ${r.reports === 1 ? 'report' : 'reports'} placed in ${nameOf(r.code, true)} in ${span}, every report verified or not: number ${r.rank} of ${r.of} countries in the news, ${share}% of all, ${was}.`,
    r.above.length ? `Just above: ${near(r.above)}.` : 'No country has more.',
    r.below.length ? `Just below: ${near(r.below)}.` : '',
  ].filter(Boolean).join(' ')
}
