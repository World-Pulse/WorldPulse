import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { SITE_NAME, SITE_URL, jsonLdText, metaDescription } from '@/lib/page-metadata'
import { countryLink } from '@/lib/story-links'
import { countryLabel } from '@/lib/story-reach'
import {
  OUTLET_DAYS, fetchOutletPage, kindLabel, outletJsonUrl, outletPath, outletSiteOf, shareOf, topicLabel,
  type OutletPageData,
} from '@/lib/outlet-page'

/**
 * world-pulse.io/outlets/<website>: one news outlet from WorldPulse's outlet directory (Dec 17, 2026; Devon, Dec 16:
 * "Let's go for all 6", item 4): what it is, what it has reported in the last two weeks, how much of it turned
 * verified, its topics, where its reports are set and its newest reports. Built on the server, so search engines and
 * AI crawlers read it whole; its data is the AI tools' outlet_profile count, linked from the head as JSON. A website
 * the directory doesn't know has no page.
 */

class OutletUnavailableError extends Error {
  constructor() {
    super('The outlet could not be loaded: the API did not answer')
    this.name = 'OutletUnavailableError'
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

function ago(iso: string | null, now: number): string {
  if (!iso) return ''
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000))
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`
}

/** "a national outlet from France", "a news agency from the United Kingdom, run by its government" */
function whatItIs(d: OutletPageData): string {
  const kind = kindLabel(d.outlet.kind)
  // in a sentence: "from the United Kingdom"
  const where = countryLabel(d.outlet.country, true)
  const what = kind ? `${/^[AEIOU]/.test(kind) ? 'an' : 'a'} ${kind.toLowerCase()}${kind === 'News agency' ? '' : ' outlet'}` : 'an outlet'
  return `${what}${where ? ` from ${where}` : ''}${d.outlet.stateMedia ? ', run by its government (state media)' : ''}`
}

/** The page's one-paragraph summary, also its description */
function summaryOf(d: OutletPageData): string {
  const head = `${d.outlet.name} (${d.site}) is ${whatItIs(d)}.`
  if (d.total === 0) return `${head} WorldPulse has read no report from it in the last ${OUTLET_DAYS} days.`
  const topics = d.topics.slice(0, 3).map(t => `${topicLabel(t.topic).toLowerCase()} (${shareOf(t.reports, d.total)}%)`)
  const places = d.places.slice(0, 3).map(p => countryLabel(p.country, true) ?? p.country)
  return `${head} In the last ${OUTLET_DAYS} days WorldPulse read ${plural(d.total, 'report')} from it; ${shareOf(d.verified, d.total)}% turned verified, confirmed by other outlets.`
    + (topics.length ? ` Its main topics: ${topics.join(', ')}.` : '')
    + (places.length ? ` Most of its reports are set in ${places.join(', ')}.` : '')
}

async function outletOrStop(param: string): Promise<OutletPageData> {
  const site = outletSiteOf(param)
  if (!site) notFound()
  const d = await fetchOutletPage(site)
  if (d === 'missing') notFound()
  if (d === 'unavailable') throw new OutletUnavailableError()
  return d
}

export async function generateMetadata({ params }: { params: Promise<{ site: string }> }): Promise<Metadata> {
  const { site } = await params
  const d = await outletOrStop(site)
  const path = outletPath(d.site)
  const title = `${d.outlet.name} (${d.site}): what it reports`
  const description = metaDescription(summaryOf(d))
  return {
    title: `${title} — ${SITE_NAME}`,
    description,
    alternates: { canonical: path, types: { 'application/json': [{ url: outletJsonUrl(d.site), title: `${d.outlet.name} in WorldPulse, as JSON` }] } },
    openGraph: { title, description, type: 'website', url: path, siteName: SITE_NAME },
    twitter: { card: 'summary', title, description },
    // a page with nothing to read stays out of search results
    ...(d.total > 0 ? {} : { robots: { index: false, follow: true } }),
  }
}

export default async function OutletPage({ params }: { params: Promise<{ site: string }> }) {
  const { site } = await params
  const d = await outletOrStop(site)
  const now = Date.now()
  const path = outletPath(d.site)
  const country = countryLink(d.outlet.country)
  const kind = kindLabel(d.outlet.kind)
  const reports = d.reports.slice(0, 12)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    name: `${d.outlet.name} (${d.site}): what it reports`,
    url: `${SITE_URL}${path}`,
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE_URL },
    mainEntity: {
      '@type': 'NewsMediaOrganization',
      name: d.outlet.name,
      url: `https://${d.site}`,
      ...(d.outlet.country ? { address: { '@type': 'PostalAddress', addressCountry: d.outlet.country } } : {}),
    },
  }

  return (
    <main className="min-h-screen bg-wp-bg text-wp-text">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jsonLd) }} />
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-8">

        <nav className="flex items-center gap-2 font-mono text-[11px] text-wp-text3 min-w-0" aria-label="Breadcrumb">
          <Link href="/" className="inline-flex items-center hover:text-wp-text transition-colors flex-shrink-0">Home</Link>
          <span className="flex-shrink-0">/</span>
          <Link href="/outlets" className="inline-flex items-center hover:text-wp-text transition-colors flex-shrink-0">Outlets</Link>
          <span className="flex-shrink-0">/</span>
          <span className="text-wp-text2 truncate">{d.outlet.name}</span>
        </nav>

        <header className="space-y-2">
          <div className="font-mono text-[10px] tracking-widest uppercase text-wp-text3 flex flex-wrap gap-x-2">
            {kind && <span>{kind}</span>}
            {country && <span>· <Link href={country.href} className="hover:text-wp-text">{country.label}</Link></span>}
            {d.outlet.stateMedia && <span className="text-wp-amber">· State media</span>}
          </div>
          <h1 className="text-[26px] sm:text-[32px] font-bold leading-tight text-wp-text [text-wrap:balance]">{d.outlet.name}</h1>
          <p className="font-mono text-[12px] text-wp-text3">{d.site}</p>
          <p className="text-[15px] text-wp-text2 leading-relaxed">{summaryOf(d)}</p>
        </header>

        {d.total > 0 && (
          <section aria-labelledby="counts-heading" className="p-4 rounded-xl border border-white/[0.07] bg-wp-surface">
            <h2 id="counts-heading" className="font-mono text-[10px] tracking-widest uppercase text-wp-text3 mb-3">Last {OUTLET_DAYS} days</h2>
            <dl className="grid grid-cols-3 gap-3 text-center">
              <div><dt className="font-mono text-[10px] text-wp-text3 uppercase">Reports</dt><dd className="text-[22px] font-semibold tabular-nums">{d.total.toLocaleString('en-US')}</dd></div>
              <div><dt className="font-mono text-[10px] text-wp-text3 uppercase">Verified</dt><dd className="text-[22px] font-semibold tabular-nums">{d.verified.toLocaleString('en-US')}</dd></div>
              <div><dt className="font-mono text-[10px] text-wp-text3 uppercase">Verified share</dt><dd className="text-[22px] font-semibold tabular-nums">{shareOf(d.verified, d.total)}%</dd></div>
            </dl>
          </section>
        )}

        {d.topics.length > 0 && (
          <section aria-labelledby="topics-heading" className="space-y-3">
            <h2 id="topics-heading" className="font-mono text-[10px] tracking-widest uppercase text-wp-text3">What {d.outlet.name} reports about</h2>
            <ul className="space-y-2">
              {d.topics.slice(0, 8).map(t => (
                <li key={t.topic} className="flex items-center gap-3 text-[13px]">
                  <span className="w-28 flex-shrink-0 text-wp-text2">{topicLabel(t.topic)}</span>
                  <span className="flex-1 h-2 rounded bg-white/[0.05] overflow-hidden" aria-hidden="true">
                    <span className="block h-full bg-wp-amber/70" style={{ width: `${Math.max(2, shareOf(t.reports, d.total))}%` }} />
                  </span>
                  <span className="w-24 text-right font-mono text-[11px] text-wp-text3 tabular-nums">{shareOf(t.reports, d.total)}% · {t.reports.toLocaleString('en-US')}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {d.places.length > 0 && (
          <section aria-labelledby="places-heading" className="space-y-3">
            <h2 id="places-heading" className="font-mono text-[10px] tracking-widest uppercase text-wp-text3">Where its reports are set</h2>
            <ul className="flex flex-wrap gap-2">
              {d.places.slice(0, 12).map(p => {
                const link = countryLink(p.country)
                if (!link) return null
                return (
                  <li key={p.country}>
                    <Link href={link.href} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05] text-[13px] text-wp-text2 hover:text-wp-text transition-colors">
                      {link.label}
                      <span className="font-mono text-[10px] text-wp-text3 tabular-nums">{plural(p.reports, 'report')}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {reports.length > 0 && (
          <section aria-labelledby="latest-heading" className="space-y-3">
            <h2 id="latest-heading" className="font-mono text-[10px] tracking-widest uppercase text-wp-text3">Its newest reports</h2>
            <ul className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-white/[0.02]">
              {reports.map(r => (
                <li key={r.id}>
                  <Link href={`/signals/${r.id}`} className="flex items-start gap-3 p-3 hover:bg-white/[0.04] transition-colors">
                    <span className="font-mono text-[10px] text-wp-text3 w-14 flex-shrink-0 pt-0.5 tabular-nums">{ago(r.at, now)}</span>
                    <span className="text-[13px] text-wp-text2 leading-snug min-w-0">
                      {r.title}
                      {r.status === 'verified' && <span className="ml-2 font-mono text-[10px] text-wp-green">✓ verified</span>}
                      {r.topic && <span className="ml-2 font-mono text-[10px] text-wp-text3">{topicLabel(r.topic)}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-[12px] text-wp-text3 leading-relaxed">
          Counted from the reports WorldPulse read from {d.site} in the last {OUTLET_DAYS} days; a report turns verified when other
          outlets confirm it (<Link href="/how-we-count" className="text-wp-text2 hover:text-wp-amber">how WorldPulse counts</Link>).
          The same data as JSON: <a href={outletJsonUrl(d.site)} className="text-wp-text2 hover:text-wp-amber break-all">{outletJsonUrl(d.site)}</a>
        </p>
      </div>
    </main>
  )
}
