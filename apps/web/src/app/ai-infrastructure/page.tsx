import AIInfrastructureView, { type AIDatacenter, type Summary } from './AIInfrastructureView'
import { initialData, dataList, dataObject } from '@/lib/server-initial'

/**
 * AI data centres worldwide, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view asks for
 * by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got its frame
 * with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function AIInfrastructurePage() {
  const [datacenters, summary] = await Promise.all([
    initialData<AIDatacenter[]>('/api/v1/ai-infrastructure/datacenters?limit=200', dataList<AIDatacenter>),
    initialData<Summary>('/api/v1/ai-infrastructure/summary', dataObject<Summary>),
  ])
  return <AIInfrastructureView initialDatacenters={datacenters} initialSummary={summary} />
}
