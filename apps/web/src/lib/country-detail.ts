import { cachedFetch } from '@/lib/server-fetch'

/**
 * A country's numbers in the page's first HTML (Dec 13, 2026; Devon, 10:57 AM: "Ok on all of these proceed", item 7:
 * "Country pages showing their numbers in the first HTML search engines read. The heading is done; the numbers
 * aren't."). Until then the page drew them in the browser only, so crawlers and AI search read the heading and the top
 * stories but none of the country's own counts. The server page now fetches them (the address the layout fetches, so
 * the two share one call, kept 5 minutes in this process) and gives the page its counts and one sentence naming
 * WorldPulse with them.
 */

const API_BASE = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

/** What GET /api/v1/countries/:code?window=7d gives (apps/api routes/countries.ts countryDetail) */
export interface CountryDetailData {
  code: string
  name: string
  window: string
  risk_score: number
  risk_label: string
  risk_color: string
  /** Its verified reports over the window (7 days): status verified, placed in the country */
  total_signals: number
  category_breakdown: Array<{ category: string; count: number; max_severity: string; avg_reliability: number | null }>
  recent_signals: Array<{
    id: string; title: string; summary: string | null; severity: string; category: string
    reliability_score: number | null; source_count: number | null; created_at: string; location_name: string | null
  }>
  /** Its verified reports in the last 24 hours, hour by hour */
  hourly_trend: Array<{ hour: string; count: number }>
  /** When the API counted them (its kept answer is remade in the background) */
  generated_at?: string | null
}

/** The address the layout fetches too (layout.tsx), so a page view makes one call for both */
export function countryDetailUrl(code: string): string {
  return `${API_BASE}/api/v1/countries/${code.toUpperCase()}?window=7d&limit=10`
}

/** The answer, if it has the shape the page draws; else null (the page then fetches it in the browser, as before) */
export function countryDetailOf(v: unknown): CountryDetailData | null {
  const d = (v ?? {}) as Partial<CountryDetailData>
  const arrays = Array.isArray(d.category_breakdown) && Array.isArray(d.recent_signals) && Array.isArray(d.hourly_trend)
  if (typeof d.code !== 'string' || typeof d.name !== 'string' || !arrays) return null
  if (!Number.isFinite(d.total_signals) || !Number.isFinite(d.risk_score)) return null
  if (typeof d.risk_label !== 'string' || typeof d.risk_color !== 'string') return null
  return d as CountryDetailData
}

/** A country's numbers from the server, or null when the API didn't answer, has none for it, or answered oddly */
export async function fetchCountryDetail(code: string): Promise<CountryDetailData | null> {
  if (!/^[A-Za-z]{2}$/.test(code)) return null
  try {
    const res = await cachedFetch(countryDetailUrl(code), 300_000)
    if (!res.ok) return null
    return countryDetailOf(await res.json())
  } catch {
    return null
  }
}

/** "Dec 13, 2026, 16:05 UTC", as the API's citations write a time */
export function utcTime(iso: string): string | null {
  const d = new Date(iso)
  if (!Number.isFinite(d.getTime())) return null
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  return `${day}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`
}

const num = (n: number) => n.toLocaleString('en-US')

/**
 * The country's numbers in one sentence, WorldPulse named in it with its address, the sentence AI answers quote (as
 * the weekly and under-reported pages lead with theirs): its verified reports in the last 7 days and the last 24 hours,
 * when they were counted, and the most widely reported of its top stories (the outlets in each story's counted window,
 * as the list shows them). `place` is the page's name for it ("the United States"). Null with nothing counted.
 * E.g. "WorldPulse (world-pulse.io) counted 1,234 verified reports about Indonesia in the last 7 days, 210 of them in
 * the last 24 hours (as of Dec 13, 2026, 16:05 UTC). Among its top stories of the last 3 days, the most widely
 * reported: “…”, by 52 news outlets."
 */
export function countryFinding(
  place: string,
  d: Pick<CountryDetailData, 'total_signals' | 'hourly_trend' | 'generated_at'>,
  stories: ReadonlyArray<{ title: string; outletCount: number; country?: string | null }> = [],
  /** The page's country: only a story filed under it is named (Dec 13, 2026: Indonesia's list held a story the
   *  geocoder put in Yemen, and a badminton final in China) */
  code?: string,
): string | null {
  const total = Math.round(Number(d.total_signals) || 0)
  if (total <= 0) return null
  const day = d.hourly_trend.reduce((sum, h) => sum + (Number(h.count) || 0), 0)
  const at = d.generated_at ? utcTime(d.generated_at) : null
  const first = `WorldPulse (world-pulse.io) counted ${num(total)} verified ${total === 1 ? 'report' : 'reports'} about ${place} in the last 7 days`
    + (day > 0 && day <= total ? `, ${num(day)} of them in the last 24 hours` : '')
    + (at ? ` (as of ${at})` : '') + '.'
  const own = code ? stories.filter(s => s.country === code.toUpperCase()) : stories
  const top = own.reduce<{ title: string; outletCount: number } | null>(
    (best, s) => s.outletCount >= 2 && (!best || s.outletCount > best.outletCount) ? s : best, null)
  return top
    ? `${first} Among its top stories of the last 3 days, the most widely reported: “${top.title.trim()}”, by ${num(top.outletCount)} news outlets.`
    : first
}
