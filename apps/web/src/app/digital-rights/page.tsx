import { cachedFetch } from '@/lib/server-fetch'
import DigitalRightsView, { type DigitalRightsCountry, type DigitalRightsSummary } from './DigitalRightsView'

const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

/**
 * The default view's countries and summary, fetched on the server so they are in the page itself (Dec 14, 2026).
 * The page used to fetch them only in the browser, and AI crawlers, which don't run a page's code, got its frame
 * and none of the 50 countries; on Dec 5-14 AI bots read it twice. The address is the one the view asks for by
 * default, so the API's cache serves both. With no answer within a few seconds the page renders without them and
 * the view fetches them in the browser, as before
 */
async function load<T>(path: string, pick: (body: unknown) => T | null): Promise<T | null> {
  try {
    const res = await cachedFetch(`${API_BASE}${path}`, 300_000, 4_000)
    if (!res.ok) return null
    return pick(await res.json())
  } catch {
    return null
  }
}

export default async function DigitalRightsPage() {
  const [countries, summary] = await Promise.all([
    load<DigitalRightsCountry[]>('/api/v1/digital-rights/countries?sortBy=internet_freedom_score&limit=100', body => {
      const data = (body as { data?: unknown } | null)?.data
      return Array.isArray(data) ? data as DigitalRightsCountry[] : null
    }),
    load<DigitalRightsSummary>('/api/v1/digital-rights/summary', body => {
      const data = (body as { data?: unknown } | null)?.data
      return data && typeof data === 'object' ? data as DigitalRightsSummary : null
    }),
  ])
  return <DigitalRightsView initialCountries={countries} initialSummary={summary} />
}
