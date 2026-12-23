import LaborRightsView, { type LaborRightsCountry, type LaborRightsSummary } from './LaborRightsView'
import { initialData, dataList, dataObject } from '@/lib/server-initial'

/**
 * Labor rights by country, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view
 * asks for by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got
 * its frame with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function LaborRightsPage() {
  const [list, summary] = await Promise.all([
    initialData<LaborRightsCountry[]>('/api/v1/labor-rights/countries?sort=ituc_rating&limit=100', dataList<LaborRightsCountry>),
    initialData<LaborRightsSummary>('/api/v1/labor-rights/summary', dataObject<LaborRightsSummary>),
  ])
  return <LaborRightsView initialList={list} initialSummary={summary} />
}
