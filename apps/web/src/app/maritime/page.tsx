import MaritimeView, { type MaritimeOverview, type MaritimeVessel } from './MaritimeView'
import { initialData, dataList, dataObject } from '@/lib/server-initial'

/**
 * Maritime, built on the server (Dec 14, 2026): the overview and the vessels are fetched here, at the addresses the view
 * asks for, so the chokepoints and alerts are in the page itself. The page used to fetch them only in the browser, and
 * AI crawlers got its frame with none of it. Without an answer within a few seconds the view fetches them in the browser
 */
export default async function MaritimePage() {
  const [overview, vessels] = await Promise.all([
    initialData<MaritimeOverview>('/api/v1/maritime/overview', dataObject<MaritimeOverview>),
    initialData<MaritimeVessel[]>('/api/v1/maritime/vessels', dataList<MaritimeVessel>),
  ])
  return <MaritimeView initialOverview={overview} initialVessels={vessels} />
}
