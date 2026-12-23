import FoodSecurityView, { type FoodSecurityRegion, type FoodSecuritySummary } from './FoodSecurityView'
import { initialData, dataList, dataObject } from '@/lib/server-initial'

/**
 * Food security by country, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view
 * asks for by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got
 * its frame with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function FoodSecurityPage() {
  const [list, summary] = await Promise.all([
    initialData<FoodSecurityRegion[]>('/api/v1/food-security/regions?sort_by=hunger_index&limit=100', dataList<FoodSecurityRegion>),
    initialData<FoodSecuritySummary>('/api/v1/food-security/summary', dataObject<FoodSecuritySummary>),
  ])
  return <FoodSecurityView initialList={list} initialSummary={summary} />
}
