import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { FeedList } from '@/components/feed/FeedList'
import { LeftSidebar } from '@/components/sidebar/LeftSidebar'
import { RightSidebar } from '@/components/sidebar/RightSidebar'
import { pageMetadata } from '@/lib/page-metadata'
import { cachedFetch } from '@/lib/server-fetch'
import { TOPIC_CATEGORY, TOPIC_META } from '../topics'
import Link from 'next/link'
import { countryLabel } from '@/lib/story-reach'
import { TOP_COUNTRIES, STANDING_DAYS, fetchTopicCountries, isSituationTopic, situationPath } from '@/lib/situation-page'

const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const meta = TOPIC_META[slug]
  if (!meta) return {}
  return pageMetadata({ path: `/c/${slug}`, title: `${meta.label}: the latest reports`, description: `${meta.description}, as WorldPulse follows them: the latest reports, grouped by story.` })
}

/**
 * The topic's first page of reports, as the feed asks for it when nobody is signed in, fetched on the server so the
 * reports are in the page itself (Dec 14, 2026: the page was built only in the browser, so AI crawlers got its heading
 * and none of its reports, and its links to them). With no answer within a few seconds the feed fetches it, as before
 */
async function firstPage(category: string): Promise<unknown> {
  try {
    const res = await cachedFetch(`${API_BASE}/api/v1/feed/global?category=${encodeURIComponent(category)}&group=story`, 120_000, 5_000)
    if (!res.ok) return null
    const body = await res.json() as { items?: unknown }
    return Array.isArray(body?.items) ? body : null
  } catch {
    return null
  }
}

export default async function TopicPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const meta = TOPIC_META[slug]
  const category = TOPIC_CATEGORY[slug]
  if (!meta || !category) notFound()
  // The four situation topics list their busiest countries, each linked to its own page (Dec 17, 2026; Devon's item 3)
  const [initialPage, countries] = await Promise.all([
    firstPage(category),
    isSituationTopic(slug) ? fetchTopicCountries(slug) : Promise.resolve(null),
  ])
  const byCountry = isSituationTopic(slug) && countries ? countries.filter(c => countryLabel(c.country, false)).slice(0, TOP_COUNTRIES) : []

  return (
    // As the home feed lays out (components/home/HomeFeed.tsx): on a phone the feed alone, the sidebars from tablets
    // up (three fixed columns overflowed a phone's screen)
    <div className="min-h-[calc(100vh-52px)] md:grid md:grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)_300px]">
      <div className="hidden md:block">
        <LeftSidebar />
      </div>
      <div className="border-x border-[rgba(255,255,255,0.07)] bg-wp-bg min-w-0">
        {/* Topic header */}
        <div className="sticky top-[52px] glass border-b border-[rgba(255,255,255,0.07)] z-50 px-4 sm:px-5 py-4">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-[22px] flex-shrink-0"
              style={{ background: `${meta.color}22`, border: `1px solid ${meta.color}44` }}
            >
              {meta.icon}
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-[18px] tracking-wider text-wp-text">{meta.label.toUpperCase()}</h1>
              <p className="text-[12px] text-wp-text3 mt-0.5">{meta.description}</p>
            </div>
            <div
              className="ml-auto flex items-center gap-[6px] px-3 py-1 rounded font-mono text-[10px] font-bold tracking-widest flex-shrink-0"
              style={{ background: `${meta.color}18`, border: `1px solid ${meta.color}44`, color: meta.color }}
            >
              <span className="w-[5px] h-[5px] rounded-full animate-pulse" style={{ background: meta.color }} />
              LIVE
            </div>
          </div>
        </div>
        {byCountry.length > 0 && isSituationTopic(slug) && (
          <nav aria-label={`${meta.label} by country`} className="px-4 sm:px-5 py-3 border-b border-[rgba(255,255,255,0.07)] text-[12px] text-wp-text3">
            <span className="font-mono text-[10px] tracking-widest uppercase mr-2">By country · {STANDING_DAYS} days</span>
            {byCountry.map((c, i) => (
              <span key={c.country}>
                {i > 0 && ' · '}
                <Link href={situationPath(slug, c.country)} className="text-wp-text2 hover:text-wp-amber">{countryLabel(c.country, false)}</Link>
                <span className="font-mono text-[10px]"> {c.reports.toLocaleString('en-US')}</span>
              </span>
            ))}
          </nav>
        )}
        <FeedList tab="global" category={category} initialPage={initialPage} />
      </div>
      <div className="hidden lg:block">
        <RightSidebar />
      </div>
    </div>
  )
}
