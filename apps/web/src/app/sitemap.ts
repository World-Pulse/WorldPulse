import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/page-metadata'
import { entityPath } from '@/lib/entity-links'
import { isListedCountry, type ListedCountry } from '@/lib/country-list'
import { finishedWeeks } from '@/lib/week'
import { SITEMAP_TOPICS } from './c/topics'
import { busyOutletsOf, outletPath } from '@/lib/outlet-page'
import { SITUATION_TOPICS, STANDING_DAYS, TOP_COUNTRIES, situationPath, topicCountriesOf } from '@/lib/situation-page'

/**
 * world-pulse.io/sitemap.xml (plan G2, Oct 11, 2026): the main pages, the topic
 * pages, the finished weeks, a page per country with verified stories in the
 * last 7 days (GET /api/v1/countries, plan G15) and a page per person, place or
 * organisation among the most reported (GET /api/v1/knowledge-graph/sitemap,
 * most reported first, kept for an hour). Built when asked, so it is never
 * older than the API's copy; if the API can't answer, the main pages still go out.
 *
 * Dec 16, 2026 (Devon, Dec 15, 9:37 PM: "Yes let's do all of them";
 * claude/google-crawl.md): only the pages WorldPulse alone has, and no story
 * pages. Google gives a site it barely knows a small crawl and spent it
 * re-checking pages it knew: of its 2,300 requests from Oct 28 to Dec 13, 2%
 * looked for new pages, and 7,108 pages it had found sat unread, most of them
 * the story pages listed here (5,000, about the last 10 hours of stories).
 * Story pages stay in news-sitemap.xml (the last 48 hours, the form Google
 * reads for news). Entity pages are cut to the most reported, and a page gives
 * a date only when its content changes daily or faster: Google uses a
 * sitemap's dates only when they are right, and every page here said it had
 * just changed.
 */
export const dynamic = 'force-dynamic'

const API_URL = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'https://api.world-pulse.io'

/** Entity pages listed: the most reported (the API sends them most reported first); it lists up to 5,000 */
export const SITEMAP_ENTITIES = 500

/** Pages whose content changes daily or faster give the time of the build as their date; the rest give none */
const DATED: ReadonlySet<string> = new Set(['always', 'hourly', 'daily'])

/** Public pages worth finding, most important first */
const PAGES: Array<{ path: string; changeFrequency: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly'; priority: number }> = [
  { path: '/', changeFrequency: 'always', priority: 1 },
  { path: '/map', changeFrequency: 'always', priority: 0.9 },
  { path: '/briefing', changeFrequency: 'daily', priority: 0.9 },
  { path: '/briefings', changeFrequency: 'daily', priority: 0.7 },
  { path: '/claims', changeFrequency: 'hourly', priority: 0.6 },
  { path: '/developers', changeFrequency: 'weekly', priority: 0.6 },
  // the API reference (Dec 14, 2026: 2,313 words for developers, in no sitemap until then)
  { path: '/docs/api', changeFrequency: 'weekly', priority: 0.5 },
  { path: '/pricing', changeFrequency: 'monthly', priority: 0.5 },
  { path: '/help', changeFrequency: 'monthly', priority: 0.4 },
  { path: '/how-we-count', changeFrequency: 'monthly', priority: 0.5 },
  // what WorldPulse is, and its one name and address (Dec 7, 2026)
  { path: '/about', changeFrequency: 'monthly', priority: 0.5 },
  { path: '/ai', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/ai/tools', changeFrequency: 'weekly', priority: 0.5 },
  // the privacy policy (Nov 11, 2026), asked for by the AI directories
  { path: '/privacy', changeFrequency: 'monthly', priority: 0.3 },
  { path: '/terms', changeFrequency: 'monthly', priority: 0.3 },
  // "Has more than one newsroom reported this?": paste a link, get the count (Oct 20, 2026)
  { path: '/check', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/knowledge-graph', changeFrequency: 'hourly', priority: 0.6 },
  { path: '/entities', changeFrequency: 'hourly', priority: 0.7 },
  // The index and topic pages, each with its own title since H-0023 (Oct 20, 2026)
  { path: '/countries', changeFrequency: 'hourly', priority: 0.8 },
  { path: '/maritime', changeFrequency: 'hourly', priority: 0.6 },
  // The camera wall, back Oct 21, 2026 (plan M45)
  { path: '/cameras', changeFrequency: 'daily', priority: 0.4 },
  { path: '/explore', changeFrequency: 'hourly', priority: 0.6 },
  { path: '/sources', changeFrequency: 'weekly', priority: 0.5 },
  // each news outlet's own page, and the way in (Dec 17, 2026; Devon's item 4)
  { path: '/outlets', changeFrequency: 'daily', priority: 0.5 },
  { path: '/cyber-threats', changeFrequency: 'hourly', priority: 0.5 },
  { path: '/internet-outages', changeFrequency: 'hourly', priority: 0.5 },
  { path: '/space-weather', changeFrequency: 'hourly', priority: 0.4 },
  { path: '/undersea-cables', changeFrequency: 'weekly', priority: 0.4 },
  { path: '/finance', changeFrequency: 'hourly', priority: 0.5 },
  { path: '/food-security', changeFrequency: 'daily', priority: 0.4 },
  { path: '/water-security', changeFrequency: 'daily', priority: 0.4 },
  { path: '/governance', changeFrequency: 'weekly', priority: 0.4 },
  { path: '/digital-rights', changeFrequency: 'weekly', priority: 0.4 },
  { path: '/labor-rights', changeFrequency: 'weekly', priority: 0.4 },
  { path: '/ai-infrastructure', changeFrequency: 'weekly', priority: 0.4 },
  { path: '/clusters', changeFrequency: 'hourly', priority: 0.4 },
  { path: '/communities', changeFrequency: 'daily', priority: 0.3 },
  // "WorldPulse Week" (plan G11): the week under way; the finished weeks are added below
  { path: '/week', changeFrequency: 'daily', priority: 0.8 },
  // Under-reported crises (Oct 21, 2026): the last 7 days; the finished weeks are added below
  { path: '/under-reported', changeFrequency: 'daily', priority: 0.7 },
]

interface SitemapEntity { id: string; name: string; lastReport: string }

async function namedEntities(): Promise<SitemapEntity[]> {
  try {
    const res = await fetch(`${API_URL}/api/v1/knowledge-graph/sitemap`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return []
    const json = await res.json() as { data?: { entities?: SitemapEntity[] } }
    return Array.isArray(json.data?.entities) ? json.data.entities.filter(e => e && typeof e.id === 'string' && typeof e.name === 'string') : []
  } catch {
    return []
  }
}

type SitemapCountry = ListedCountry

async function activeCountries(): Promise<SitemapCountry[]> {
  try {
    const res = await fetch(`${API_URL}/api/v1/countries?window=7d&limit=200`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return []
    const json = await res.json() as { countries?: SitemapCountry[] }
    return Array.isArray(json.countries) ? json.countries.filter(c => c && typeof c.code === 'string' && /^[A-Za-z]{2}$/.test(c.code) && isListedCountry(c)) : []
  } catch {
    return []
  }
}

/**
 * The busiest outlets of the last 3 days that are in the outlet directory, each with its own page (Dec 17, 2026; Devon's
 * item 4): pages only WorldPulse has. No lastModified: the list doesn't say when each last reported.
 */
async function busyOutlets(): Promise<Array<{ site: string }>> {
  try {
    const res = await fetch(`${API_URL}/api/v1/public/busiest-outlets?hours=72`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return []
    return busyOutletsOf(await res.json())
  } catch {
    return []
  }
}

/** Each situation topic's busiest countries this week, with their own page (Dec 17, 2026; Devon's item 3) */
async function situations(): Promise<Array<{ path: string }>> {
  const lists = await Promise.all(SITUATION_TOPICS.map(async topic => {
    try {
      const res = await fetch(`${API_URL}/api/v1/public/topic-countries?topic=${topic}&days=${STANDING_DAYS}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
      if (!res.ok) return []
      return (topicCountriesOf(await res.json()) ?? []).slice(0, TOP_COUNTRIES).map(c => ({ path: situationPath(topic, c.country) }))
    } catch {
      return []
    }
  }))
  return lists.flat()
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date()
  const [entities, countries, outlets, situationPages] = await Promise.all([namedEntities(), activeCountries(), busyOutlets(), situations()])
  return [
    ...PAGES.map(p => ({
      url: `${SITE_URL}${p.path === '/' ? '' : p.path}`,
      ...(DATED.has(p.changeFrequency) ? { lastModified: now } : {}),
      changeFrequency: p.changeFrequency,
      priority: p.priority,
    })),
    // The topic pages (Dec 14, 2026): built on the server with their latest reports since, so they lead crawlers to them
    ...SITEMAP_TOPICS.map(slug => ({ url: `${SITE_URL}/c/${slug}`, lastModified: now, changeFrequency: 'hourly' as const, priority: 0.6 })),
    ...finishedWeeks(now, 4).map(w => ({ url: `${SITE_URL}/week/${w.name}`, lastModified: w.end, changeFrequency: 'monthly' as const, priority: 0.5 })),
    ...finishedWeeks(now, 4).map(w => ({ url: `${SITE_URL}/under-reported/${w.name}`, lastModified: w.end, changeFrequency: 'monthly' as const, priority: 0.4 })),
    ...countries.map(c => {
      const latest = c.latest_signal_at ? new Date(c.latest_signal_at) : now
      return { url: `${SITE_URL}/countries/${c.code.toUpperCase()}`, lastModified: Number.isNaN(latest.getTime()) ? now : latest, changeFrequency: 'daily' as const, priority: 0.6 }
    }),
    ...entities.slice(0, SITEMAP_ENTITIES).map(e => ({ url: `${SITE_URL}${entityPath(e.id, e.name)}`, lastModified: new Date(e.lastReport), changeFrequency: 'daily' as const, priority: 0.5 })),
    ...outlets.map(o => ({ url: `${SITE_URL}${outletPath(o.site)}`, changeFrequency: 'daily' as const, priority: 0.4 })),
    ...situationPages.map(p => ({ url: `${SITE_URL}${p.path}`, changeFrequency: 'daily' as const, priority: 0.5 })),
  ]
}
