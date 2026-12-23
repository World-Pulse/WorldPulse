import FinanceView, { type FinanceSummary } from './FinanceView'
import { initialData } from '@/lib/server-initial'

/**
 * Markets and finance signals, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view asks for
 * by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got its frame
 * with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function FinancePage() {
  const summary = await initialData<FinanceSummary>('/api/v1/finance/summary', body => {
    const b = body as { success?: boolean; data?: FinanceSummary } | null
    return b?.success && b.data ? b.data : null
  })
  return <FinanceView initialSummary={summary} />
}
