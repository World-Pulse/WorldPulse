import Link from 'next/link'
import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/page-metadata'
import { countryLink } from '@/lib/story-links'
import { fetchBusyOutlets, kindLabel, outletPath, shareOf } from '@/lib/outlet-page'

/**
 * world-pulse.io/outlets: the way into the outlet pages (Dec 17, 2026; Devon's item 4): the outlets in WorldPulse's
 * directory it read the most reports from in the last 3 days, each linked to its own page. Built on the server, so
 * crawlers find every outlet page listed here.
 */

const HOURS = 72

export const metadata: Metadata = pageMetadata({
  path: '/outlets',
  title: 'News outlets: what each one reports',
  description: 'The news outlets WorldPulse reads, each with its own page: how much it reports, how much of it other outlets confirm, its topics and the countries its reports are set in.',
})

export default async function OutletsIndex() {
  const outlets = await fetchBusyOutlets(HOURS)
  return (
    <main className="min-h-screen bg-wp-bg text-wp-text">
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <nav className="flex items-center gap-2 font-mono text-[11px] text-wp-text3" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-wp-text transition-colors">Home</Link>
          <span>/</span>
          <span className="text-wp-text2">Outlets</span>
        </nav>
        <header className="space-y-2">
          <h1 className="text-[26px] sm:text-[32px] font-bold leading-tight">News outlets</h1>
          <p className="text-[15px] text-wp-text2 leading-relaxed">
            Each outlet in WorldPulse&apos;s directory has its own page: how much it reports, how much of it other outlets
            confirm, its topics and the countries its reports are set in. Below, the outlets WorldPulse read the most
            reports from in the last {HOURS / 24} days. Every feed and source WorldPulse reads is on <Link href="/sources" className="text-wp-text hover:text-wp-amber">Sources</Link>.
          </p>
        </header>
        {!outlets || outlets.length === 0 ? (
          <p className="text-[13px] text-wp-text3">The outlets could not be counted just now; try again in a minute.</p>
        ) : (
          <ol className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-white/[0.02]">
            {outlets.map((o, i) => {
              const country = countryLink(o.country)
              const kind = kindLabel(o.kind)
              return (
                <li key={o.site} className="flex items-center gap-3 p-3">
                  <span className="w-6 flex-shrink-0 font-mono text-[10px] text-wp-text3 tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <Link href={outletPath(o.site)} className="text-[14px] font-medium text-wp-text hover:text-wp-amber">{o.name}</Link>
                    <span className="ml-2 font-mono text-[10px] text-wp-text3">{o.site}</span>
                    <span className="block font-mono text-[10px] text-wp-text3">
                      {[kind, country?.label, o.stateMedia ? 'state media' : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="flex-shrink-0 text-right font-mono text-[11px] text-wp-text2 tabular-nums">
                    {o.reports.toLocaleString('en-US')} reports
                    <span className="block text-[10px] text-wp-text3">{shareOf(o.verified, o.reports)}% verified</span>
                  </span>
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </main>
  )
}
