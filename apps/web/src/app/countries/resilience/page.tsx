import type { Metadata } from 'next'
import ResilienceView, { type RankingsResponse } from './ResilienceView'
import { initialData } from '@/lib/server-initial'
import { pageMetadata } from '@/lib/page-metadata'

// Its own title, description and address (Dec 14, 2026: it had the site-wide title, so search engines and AI readers
// saw it as the home page)
export const metadata: Metadata = pageMetadata({
  path: '/countries/resilience',
  title: 'Country resilience rankings',
  description: 'Countries ranked by a composite stability score from the last 30 days of reports: security, political, economic, environmental, infrastructure and cyber.',
})

/**
 * Country resilience rankings, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view asks for
 * by default, so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got its frame
 * with none of it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function ResilienceRankingsPage() {
  const rankings = await initialData<RankingsResponse>('/api/v1/countries/resilience/rankings?limit=200&min_signals=3', body => {
    const b = body as RankingsResponse | null
    return Array.isArray(b?.rankings) ? b : null
  })
  return <ResilienceView initialRankings={rankings} />
}
