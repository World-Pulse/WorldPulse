import { cachedFetch } from '@/lib/server-fetch'
import WaterSecurityView, { type Region, type Summary } from './WaterSecurityView'

const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

/**
 * The default view's countries and summary, fetched on the server so they are in the page itself (Dec 14, 2026).
 * The page used to fetch them only in the browser, and AI crawlers, which don't run a page's code, got a frame that
 * said "Loading water security data..." with none of the 47 countries; on Dec 5-14 no AI bot read it. The address is
 * the one the view asks for by default, so the API's cache serves both. With no answer within a few seconds the page
 * renders without them and the view fetches them in the browser, as before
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

export default async function WaterSecurityPage() {
  const [regions, summary] = await Promise.all([
    load<Region[]>('/api/v1/water-security/regions?sort=water_stress_index&limit=100', body => {
      const items = (body as { data?: { items?: unknown } } | null)?.data?.items
      return Array.isArray(items) ? items as Region[] : null
    }),
    load<Summary>('/api/v1/water-security/summary', body => {
      const data = (body as { data?: unknown } | null)?.data
      return data && typeof data === 'object' ? data as Summary : null
    }),
  ])
  return <WaterSecurityView initialRegions={regions} initialSummary={summary} />
}
