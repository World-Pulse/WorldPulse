import GovernanceView, { type Country, type GovernanceSummary } from './GovernanceView'
import { initialData, dataList, dataObject } from '@/lib/server-initial'

/**
 * Governance and democracy by country, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view
 * asks for by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got
 * its frame with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function GovernancePage() {
  const [list, summary] = await Promise.all([
    initialData<Country[]>('/api/v1/governance/countries?sortBy=democracy_index&limit=100', dataList<Country>),
    initialData<GovernanceSummary>('/api/v1/governance/summary', dataObject<GovernanceSummary>),
  ])
  return <GovernanceView initialList={list} initialSummary={summary} />
}
