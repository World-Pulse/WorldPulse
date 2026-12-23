import StatusView, { type StatusResponse } from './StatusView'
import { initialData } from '@/lib/server-initial'

/**
 * WorldPulse's system status, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view asks for,
 * so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got its frame with none of
 * it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function StatusPage() {
  const status = await initialData<StatusResponse>('/api/v1/status', body => {
    const b = body as StatusResponse | null
    return b && typeof b === 'object' && 'overall' in b ? b : null
  }, 30_000)
  return <StatusView initialStatus={status} />
}
