import InternetOutagesView, { type CountryStatus, type OutageEvent } from './InternetOutagesView'
import { initialData, firstWindowWithAny } from '@/lib/server-initial'

/**
 * Internet outages by country, built on the server (Dec 14, 2026): the default view's data is fetched here, at the addresses the view
 * asks for by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got
 * its frame with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function InternetOutagesPage() {
  // 48 hours, or the last 7 or 30 days when those are empty (the view opens on that window)
  const [events, initialCountries] = await Promise.all([
    firstWindowWithAny<OutageEvent>([48, 168, 720], h => `/api/v1/outages/recent?hours=${h}&limit=100`, b => { const v = (b as { data?: { events?: unknown } } | null)?.data?.events; return Array.isArray(v) ? v as OutageEvent[] : null }),
    initialData<CountryStatus[]>('/api/v1/outages/summary', b => { const v = (b as { data?: { countries?: unknown } } | null)?.data?.countries; return Array.isArray(v) ? v as CountryStatus[] : null }),
  ])
  return <InternetOutagesView initialEvents={events?.list ?? null} initialHours={events?.hours ?? 48} initialCountries={initialCountries} />
}
