import UnderseaCablesView, { type SubmarineCable, type CableSummary } from './UnderseaCablesView'
import { initialData, dataList, dataObject } from '@/lib/server-initial'

/**
 * Undersea cables, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view
 * asks for by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got
 * its frame with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function UnderseaCablesPage() {
  const [list, summary] = await Promise.all([
    initialData<SubmarineCable[]>('/api/v1/undersea-cables/cables?limit=100', dataList<SubmarineCable>),
    initialData<CableSummary>('/api/v1/undersea-cables/summary', dataObject<CableSummary>),
  ])
  return <UnderseaCablesView initialList={list && [...list].sort((a, b) => (b.capacity_tbps ?? 0) - (a.capacity_tbps ?? 0))} initialSummary={summary} />
}
