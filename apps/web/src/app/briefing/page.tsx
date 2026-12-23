import BriefingView, { type DailyBriefing, type PulseBriefing } from './BriefingView'
import { initialData, dataObject } from '@/lib/server-initial'

/**
 * The daily briefing, built on the server (Dec 14, 2026): the PULSE narrative, the signal breakdown and the 7-section
 * briefing are fetched here, at the addresses the view asks for (the same for every reader), so the briefing's text is in
 * the page itself. The page used to fetch them only in the browser, and AI crawlers got its frame with none of it. The
 * overnight card is made for the reader's own time zone, so the view still fetches it in the browser
 */
export default async function BriefingPage() {
  const [pulse, daily, structured] = await Promise.all([
    initialData<PulseBriefing>('/api/v1/pulse/latest?content_type=daily_briefing', body => {
      const b = body as { success?: boolean; data?: PulseBriefing } | null
      return b?.success && b.data ? b.data : null
    }),
    initialData<DailyBriefing>('/api/v1/briefing/daily', dataObject<DailyBriefing>),
    initialData<unknown>('/api/v1/briefing/structured', body => {
      const b = body as { sections?: unknown[] } | null
      return Array.isArray(b?.sections) && b.sections.length > 0 ? b : null
    }),
  ])
  return <BriefingView initialPulse={pulse} initialDaily={daily} initialStructured={structured} />
}
