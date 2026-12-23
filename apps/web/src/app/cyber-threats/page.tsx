import CyberThreatsView, { type CyberThreatSignal, type CyberThreatSummary } from './CyberThreatsView'
import { initialData } from '@/lib/server-initial'

/**
 * Cyber threats, built on the server (Dec 14, 2026): the default view's data is fetched here, at the addresses the view
 * asks for by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got
 * its frame with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function CyberThreatsPage() {
  const [initialSignals, initialSummary] = await Promise.all([
    initialData<CyberThreatSignal[]>('/api/v1/cyber/recent?window=24h', b => { const v = (b as { data?: { signals?: unknown } } | null)?.data?.signals; return Array.isArray(v) ? v as CyberThreatSignal[] : null }),
    initialData<CyberThreatSummary>('/api/v1/cyber/summary', b => { const v = (b as { data?: unknown } | null)?.data; return v && typeof v === 'object' ? v as CyberThreatSummary : null }),
  ])
  return <CyberThreatsView initialSignals={initialSignals} initialSummary={initialSummary} />
}
