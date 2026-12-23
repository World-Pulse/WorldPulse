import ClaimsView, { type ClaimsResponse, type StatsResponse } from './ClaimsView'
import { initialData } from '@/lib/server-initial'

/**
 * Claims, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view asks for,
 * so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got its frame with none of
 * it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function ClaimsPage() {
  const [claims, stats] = await Promise.all([
    initialData<ClaimsResponse>('/api/v1/claims/recent?limit=30', body => {
      const b = body as ClaimsResponse | null
      return Array.isArray(b?.claims) ? b : null
    }, 300_000, 6_000),
    initialData<StatsResponse>('/api/v1/claims/stats', body => {
      const b = body as StatsResponse | null
      return b && typeof b === 'object' && 'totalSignals' in b ? b : null
    }),
  ])
  return <ClaimsView initialClaims={claims} initialStats={stats} />
}
