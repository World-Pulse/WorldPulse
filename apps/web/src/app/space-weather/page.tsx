import SpaceWeatherView, { type SpaceWeatherEvent, type SpaceWeatherSummary } from './SpaceWeatherView'
import { initialData, firstWindowWithAny } from '@/lib/server-initial'

/**
 * Space weather, built on the server (Dec 14, 2026): the default view's data is fetched here, at the addresses the view
 * asks for by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got
 * its frame with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function SpaceWeatherPage() {
  // 48 hours, or the last 7 or 30 days when those are empty (the view opens on that window)
  const [events, initialSummary] = await Promise.all([
    firstWindowWithAny<SpaceWeatherEvent>([48, 168, 720], h => `/api/v1/space-weather/recent?hours=${h}&limit=100`, b => { const v = (b as { data?: { events?: unknown } } | null)?.data?.events; return Array.isArray(v) ? v as SpaceWeatherEvent[] : null }),
    initialData<SpaceWeatherSummary>('/api/v1/space-weather/summary', b => { const v = (b as { data?: unknown } | null)?.data; return v && typeof v === 'object' ? v as SpaceWeatherSummary : null }),
  ])
  return <SpaceWeatherView initialEvents={events?.list ?? null} initialHours={events?.hours ?? 48} initialSummary={initialSummary} />
}
