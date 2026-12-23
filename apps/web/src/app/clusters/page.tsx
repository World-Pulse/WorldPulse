import ClustersView, { type EventCluster } from './ClustersView'
import { initialData } from '@/lib/server-initial'

/**
 * Event clusters, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view asks for,
 * so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got its frame with none of
 * it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function ClustersPage() {
  const clusters = await initialData<EventCluster[]>('/api/v1/signals/clusters/recent?limit=50', body => {
    const b = body as { data?: unknown; clusters?: unknown } | unknown[] | null
    const items = Array.isArray(b) ? b : (b?.data ?? b?.clusters)
    return Array.isArray(items) ? items as EventCluster[] : null
  }, 120_000)
  return <ClustersView initialClusters={clusters} />
}
