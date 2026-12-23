import BriefingsView, { type BriefingHistoryItem, type DailyBriefing } from './BriefingsView'
import { initialData, dataList, dataObject } from '@/lib/server-initial'

/**
 * The daily briefing, built on the server (Dec 14, 2026): the last 24 hours' briefing and the earlier ones are fetched
 * here, at the addresses the view asks for by default, so the briefing's text is in the page itself. The page used to
 * fetch them only in the browser, and AI crawlers got its frame with none of it. Without an answer within a few
 * seconds the view fetches them in the browser, as before
 */
export default async function BriefingsPage() {
  const [briefing, history] = await Promise.all([
    initialData<DailyBriefing>('/api/v1/briefings/daily?hours=24', dataObject<DailyBriefing>, 300_000, 6_000),
    initialData<BriefingHistoryItem[]>('/api/v1/briefings/history', dataList<BriefingHistoryItem>),
  ])
  return <BriefingsView initialBriefing={briefing} initialHistory={history} />
}
