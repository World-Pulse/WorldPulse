import type { Metadata } from 'next'
import Link from 'next/link'
import { pageMetadata } from '@/lib/page-metadata'
import { fetchHomeTotals } from '@/lib/home-totals'
import { COUNTRIES_COVERED } from '@/lib/coverage-count'
import SourcesList from './SourcesList'
import { initialData } from '@/lib/server-initial'

// The list is a client component, so its title, description and address for
// search engines live here (H-0023, Oct 20, 2026). On this page, not in a
// layout, so /sources/suggest keeps its own.
export const metadata: Metadata = pageMetadata({
  path: '/sources',
  title: 'Sources: the outlets and feeds we read',
  description: `The news outlets, wire services, government feeds and open data WorldPulse reads in ${COUNTRIES_COVERED} countries and territories.`,
})

// The sources read come from the server's status file, as on the home page and How we count, and are in
// the page as sent, so a crawler or an AI assistant reads them too (Nov 25, 2026: the page said
// "19 verified sources", the curated list's length, against 1,442 sources read)
export default async function Page() {
  // The list of sources, fetched here too so it is in the page itself (Dec 14, 2026: fetched only in the browser,
  // AI crawlers got the page's frame and no sources)
  const [totals, list] = await Promise.all([
    fetchHomeTotals(),
    initialData<unknown>('/api/v1/sources?limit=100', body => body && typeof body === 'object' ? body : null),
  ])
  return (
    <>
      <SourcesList sourcesRead={totals.sources} initialSources={list} />
      {/* each news outlet's own page (Dec 17, 2026; Devon's item 4), linked in the page as sent */}
      <p className="max-w-5xl mx-auto px-4 pb-10 text-[13px] text-wp-text3">
        What each news outlet reports about, how much of it other outlets confirm and where its reports are set:{' '}
        <Link href="/outlets" className="text-wp-text2 hover:text-wp-amber">every outlet&apos;s page</Link>.
      </p>
    </>
  )
}
