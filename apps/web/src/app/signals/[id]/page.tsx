import { notFound } from 'next/navigation'
import { cookies, headers } from 'next/headers'
import type { Metadata } from 'next'
import type { Signal, Post } from '@worldpulse/types'
import { SignalDetailClient } from './SignalDetailClient'
import { displaySummary } from '@/lib/signal-text'
import { storyPageTitle, storyIndexable, storyCanonicalPath, storyFactLine, topFigure, countPointsOf, type CountPoint, type StoryOutletCounts, type StoryFactExtras } from '@/lib/story-count'
import { SITE_NAME, SITE_URL, changingPicture, newsArticleJsonLd, jsonLdText, metaDescription } from '@/lib/page-metadata'
import { cachedFetch } from '@/lib/server-fetch'
import Link from 'next/link'
import { FollowBox } from '@/components/FollowBox'
import { countryLink, entityLinks, weekLink, type StoryLink } from '@/lib/story-links'
import { fetchCountryStories } from '@/lib/country-stories'
import { fetchTopStories, rankRelatedStories } from '@/lib/related-stories'
import type { CountryStory } from '@/components/countries/CountryTopStories'
import { fetchStoryOutletCounts } from '@/lib/story-outlets'
import { storyHeadline } from '@/lib/story-headline'
import { isNavigation, logRenderReceipt } from '@/lib/render-receipt'
import { fetchWeek } from '@/lib/week-data'
import { finishedWeekToRank, rankIn, within, type RankedWeek, type WeekRank } from '@/lib/week-rank'
import { passesPlace } from '@/lib/sat-passes'
import { countryLabel } from '@/lib/story-reach'
import type { SecondReadInfo } from '@/lib/second-read'
import type { OutletInfo } from '@/lib/outlet-kinds'
import type { StoryFiguresData } from './StoryFigures'
import type { StoryDetail } from './StoryMembers'
import type { StoryFactChecksData } from './StoryFactChecks'
import { StoryCoverage } from './StoryCoverage'
import { storyCoverage, type CoverageSource } from '@/lib/story-coverage'

const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'
// Public addresses for the head's alternate links (API_BASE above is the server's own route to the API)
const STORY_API_URL  = 'https://api.world-pulse.io'
const STORY_FEED_URL = `${STORY_API_URL}/api/v1/rss/signals.xml`

export interface Verification {
  check_type: string
  result:     string
  confidence: number
  notes:      string | null
  created_at: string
}

export interface SignalDetail extends Signal {
  verifications: Verification[]
  /** What each linked website is: name, kind, home country, state media (plan 15, Oct 22, 2026) */
  outletInfo?: OutletInfo[]
  /** The second read of a high or critical report few outlets carry (plan 11) */
  secondRead?: SecondReadInfo | null
}

/**
 * The API couldn't answer for a story (down, overloaded or rate limited).
 * Not the same as a story that doesn't exist: on Oct 12, 2026, while the
 * server's disk was full, every story page said "Signal Not Found" and was
 * marked noindex, and link previews kept that.
 */
class StoryUnavailableError extends Error {
  constructor() {
    super('The story could not be loaded: the API did not answer')
    this.name = 'StoryUnavailableError'
  }
}

/** The story, 'missing' (the API says there's no such story) or 'unavailable' */
async function fetchSignal(id: string): Promise<SignalDetail | 'missing' | 'unavailable'> {
  try {
    // (kept 30 s in this process: every view used to call the API, lib/server-fetch.ts)
    const res = await cachedFetch(`${API_BASE}/api/v1/signals/${id}`, 30_000)
    if (res.status === 404 || res.status === 400) return 'missing'
    if (!res.ok) return 'unavailable'
    const json = await res.json() as { success: boolean; data?: SignalDetail }
    return json.success && json.data ? json.data : 'missing'
  } catch {
    return 'unavailable'
  }
}

/** What "Related" picks from: the country's top stories and the day's most-reported (lib/related-stories.ts) */
async function fetchRelatedLists(countryCode: string | null | undefined): Promise<{ country: CountryStory[]; top: CountryStory[] }> {
  const code = countryLink(countryCode) ? String(countryCode).toUpperCase() : null
  const [country, top] = await Promise.all([
    code ? fetchCountryStories(code) : Promise.resolve(null),
    fetchTopStories(),
  ])
  return { country: country ?? [], top }
}

/**
 * The people, places and organisations the story names (an extra: [] when the
 * API can't say). Asked without the connections search since Oct 20, 2026:
 * that search answered 500 for the biggest stories, so their pages had no
 * "In this story" links (G21).
 */
async function fetchEntityLinks(id: string): Promise<StoryLink[]> {
  try {
    const res = await cachedFetch(`${API_BASE}/api/v1/signals/${encodeURIComponent(id)}/connections?only=entities`, 120_000)
    if (!res.ok) return []
    const json = await res.json() as { success?: boolean; data?: { entities?: Array<{ id?: unknown; name?: unknown }> } }
    return json.success ? entityLinks(json.data?.entities) : []
  } catch {
    return []
  }
}

/** The longest a story's page waits for its week rank: a nicety, never a reason for a slower page */
const WEEK_RANK_WAIT_MS = 2_500

/**
 * Where the story ranks among its week's top stories (Dec 1, 2026: Benchmarks; lib/week-rank.ts): in the week under
 * way, else in the week it was first reported in, when that is one the API keeps made. Null when it isn't in their
 * top stories, the API didn't answer, or not within WEEK_RANK_WAIT_MS (the asking goes on, and the weeks are kept 2
 * minutes in this process for the next view).
 */
async function fetchWeekRank(keys: Array<string | null | undefined>, firstAt: string | null | undefined): Promise<WeekRank | null> {
  const own = finishedWeekToRank(firstAt, new Date())
  const asWeek = (d: Awaited<ReturnType<typeof fetchWeek>>): RankedWeek | null => (typeof d === 'object' && d ? d : null)
  const lookup = Promise.all([
    fetchWeek().then(asWeek).catch(() => null),
    own ? fetchWeek(own).then(asWeek).catch(() => null) : Promise.resolve(null),
  ]).then(([current, finished]) => rankIn(current, keys) ?? rankIn(finished, keys))
  return within(lookup, WEEK_RANK_WAIT_MS)
}

/** One part of a story from the API, or null when it doesn't answer in 4 seconds (the browser asks then) */
async function fetchStoryPart<T>(path: string): Promise<T | null> {
  try {
    const res = await cachedFetch(`${API_BASE}${path}`, 60_000, 4_000)
    if (!res.ok) return null
    const json = await res.json() as { success?: boolean; data?: T }
    return json.success && json.data ? json.data : null
  } catch {
    return null
  }
}

/**
 * A story's figures and its reports so far, in the page's own HTML (Nov 11, 2026; G28, Devon: "Proceed" to full
 * pages for verified stories): the browser used to ask for them after the page loaded, so search engines and AI
 * assistants that read the page without running it saw neither, nor the story's other outlets. Asked for a story
 * two or more outlets carry (one report has neither); kept a minute, shared by the page and its description.
 */
async function fetchStoryParts(id: string, counts: StoryOutletCounts | null): Promise<{ figures: StoryFiguresData | null; story: StoryDetail | null; factChecks: StoryFactChecksData | null; countHistory: CountPoint[] }> {
  if (!counts || counts.outlets < 2) return { figures: null, story: null, factChecks: null, countHistory: [] }
  const key = encodeURIComponent(id)
  const [figures, story, factChecks, history] = await Promise.all([
    fetchStoryPart<StoryFiguresData>(`/api/v1/stories/${key}/figures`),
    fetchStoryPart<StoryDetail>(`/api/v1/stories/${key}`),
    // fact-checkers' checks of claims about it (Nov 11, 2026)
    fetchStoryPart<StoryFactChecksData>(`/api/v1/stories/${key}/fact-checks`),
    // every WorldPulse Count it has had, with when, under the line to cite it by (Dec 7, 2026)
    fetchStoryPart<unknown>(`/api/v1/stories/${key}/count-history`),
  ])
  return { figures, story, factChecks, countHistory: countPointsOf(history) }
}

/** What the fact line adds from those parts: the story's own country's newsrooms and its most-reported figure */
function factExtras(parts: { figures: StoryFiguresData | null; story: StoryDetail | null }): StoryFactExtras {
  return { local: parts.story?.localOutlets, country: parts.story?.country, figure: topFigure(parts.figures) }
}

/** The outlets' own articles in the story, for its structured data: one per outlet, newest first */
function storyCitations(story: StoryDetail | null): Array<{ url: string; outlet: string }> {
  if (!story || !Array.isArray(story.signals)) return []
  return [...story.signals]
    .filter(m => m && typeof m.url === 'string' && typeof m.outlet === 'string' && m.outlet)
    .sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0))
    .map(m => ({ url: m.url as string, outlet: m.outlet }))
}

async function fetchSignalPosts(id: string): Promise<{ items: Post[]; total: number }> {
  try {
    const res = await cachedFetch(`${API_BASE}/api/v1/signals/${id}/posts?limit=20&sort=recent`, 10_000)
    if (!res.ok) return { items: [], total: 0 }
    const json = await res.json() as {
      success: boolean
      data?: { items?: Post[]; total?: number }
    }
    const items = json.success && Array.isArray(json.data?.items) ? json.data.items : []
    // The API pages with a cursor and sends no total: the heading read
    // "Discussion (NaN)" (Oct 12, 2026). Count what arrived instead.
    const total = typeof json.data?.total === 'number' ? json.data.total : items.length
    return { items, total }
  } catch {
    return { items: [], total: 0 }
  }
}

export async function generateMetadata(
  { params }: { params: Promise<{ id: string }> },
): Promise<Metadata> {
  const { id } = await params
  const signal = await fetchSignal(id)
  // Link previews (X, LinkedIn, Slack…) and Bing wait for this before the page
  // is sent, so an outage reaches them as an error to retry later rather
  // than as a card for a missing story
  if (signal === 'unavailable') throw new StoryUnavailableError()
  if (signal === 'missing') return { title: 'Signal Not Found — WorldPulse', robots: { index: false } }
  // (a summary that only repeats the headline, or the old outlet note, isn't a
  // description; search results and share cards show about 160 characters)
  const path = `/signals/${signal.id}`
  // (the same count the page shows; kept 60 s, so the page's own call reuses it)
  const counts = await fetchStoryOutletCounts(signal.id)
  // the story's parts, kept a minute: the page's own call reuses them
  const parts = await fetchStoryParts(signal.id, counts)
  // a story's one page leads with the headline pinned for it, and that report's summary (Dec 12, 2026; lib/story-headline.ts)
  const { headline, original, summary } = storyHeadline(signal, counts?.canonicalId, parts.story)
  const title = storyPageTitle(headline, counts)
  // The story's facts first (Nov 8, 2026): what a search result or an AI assistant quotes; with its own country's
  // newsrooms and its most-reported figure since Nov 11 (the same parts the page shows, kept a minute)
  const fact = storyFactLine({
    verified: counts?.verified === true || signal.status === 'verified',
    outlets: counts?.outlets ?? 0,
    outletsAll: counts?.outletsAll,
    countries: counts?.countries,
    firstReportAt: counts?.firstReportAt ?? signal.firstReported,
    ...factExtras(parts),
  })
  // under a headline from another report, that report's summary or none: never the page's own, which can be another
  // language or another event (Dec 13, 2026)
  const lede = summary ? displaySummary(summary, headline) || headline : original ? headline : displaySummary(signal.summary, signal.title) || signal.title
  const description = metaDescription([fact, lede].filter(Boolean).join(' '))
  // The page's own address and the site name: this openGraph replaces the
  // root layout's whole one. The picture is the story's own card
  // (share-image/route.ts next to this page, plan G3), its address carrying the hour
  const image = changingPicture(path, 'WorldPulse: the story, where it happened and how many outlets confirm it')
  return {
    title:       `${title} — WorldPulse`,
    description,
    // One page per story for search engines, and only verified stories in their results (Nov 8, 2026)
    // The story's data next to the page, for agents: its JSON address and the Atom feed (Dec 4, 2026; H-0089)
    alternates:  {
      canonical: storyCanonicalPath(signal.id, counts),
      types: {
        'application/json': [{ url: `${STORY_API_URL}/api/v1/signals/${signal.id}`, title: 'This story as JSON' }],
        'application/atom+xml': [{ url: STORY_FEED_URL, title: 'WorldPulse — verified stories' }],
      },
    },
    ...(storyIndexable(signal.status, counts) ? {} : { robots: { index: false, follow: true } }),
    openGraph: {
      title:         headline,
      description,
      type:          'article',
      url:           path,
      siteName:      SITE_NAME,
      publishedTime: signal.firstReported ?? undefined,
      modifiedTime:  signal.lastUpdated   ?? undefined,
      tags:          signal.tags,
      images:        [image],
    },
    twitter: {
      card:        'summary_large_image',
      title:       headline,
      description,
      images:      [image.url],
    },
  }
}

export default async function SignalDetailPage(
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const signal = await fetchSignal(id)
  if (signal === 'missing') notFound()
  // error.tsx says the story is briefly unavailable and offers to try again
  if (signal === 'unavailable') throw new StoryUnavailableError()

  // The story's parts and week rank wait only for its outlet count, not for the related lists, the posts or the
  // entities (Dec 9, 2026; H-0090: they used to start after the slowest of those four, one wave later)
  const countsAsked = fetchStoryOutletCounts(signal.id)
  const partsAsked = countsAsked.then(counts => Promise.all([
    fetchStoryParts(signal.id, counts),
    // a story two or more outlets carry can be among its week's top stories
    counts && counts.outlets >= 2
      ? fetchWeekRank([counts.storyId, signal.id], signal.firstReported ?? signal.createdAt)
      : Promise.resolve(null),
  ]))
  const [relatedLists, postsData, entities, storyCounts, [parts, weekRank]] = await Promise.all([
    fetchRelatedLists(signal.countryCode),
    fetchSignalPosts(signal.id),
    fetchEntityLinks(signal.id),
    countsAsked,
    partsAsked,
  ])
  const related = rankRelatedStories(
    { storyId: storyCounts?.storyId, signalId: signal.id, category: signal.category },
    relatedLists.country,
    relatedLists.top,
  )
  const country = countryLink(signal.countryCode)
  const week = weekLink(signal.firstReported ?? signal.createdAt)
  const verified = storyCounts?.verified === true || signal.status === 'verified'
  // on a story's one page, the headline pinned for it, and its latest under "Latest update"; its first report's stays in
  // the timeline and as alternativeHeadline
  const { headline, original, summary, latest } = storyHeadline(signal, storyCounts?.canonicalId, parts.story)
  const lede = summary ? displaySummary(summary, headline) || headline : original ? headline : displaySummary(signal.summary, signal.title) || signal.title
  // who covered it where: first reporter, outlets by country, languages, from the story's own answer (Dec 17, 2026)
  const coverage = storyCoverage(parts.story as unknown as CoverageSource | null)

  // The count this render shows, one line on the web app's output (Dec 10, 2026; lib/render-receipt.ts): nginx keeps
  // story pages, so scripts/readers.py matches each AI bot's visit to the render that served it and keeps the exact
  // count it got
  const asked = await headers()
  logRenderReceipt({
    id,
    counts: storyCounts,
    verified,
    userAgent: asked.get('user-agent'),
    lang: (await cookies()).get('wp_lang')?.value,
    navigation: isNavigation(name => asked.get(name)),
  })

  // What search engines read about the story (schema.org NewsArticle, plan G2): its facts first, as on the page,
  // the outlets' own articles as citations (Nov 11, 2026), and its WorldPulse Count as WorldPulse's own data, with
  // when it was counted, how and its count history: the same count and line as the page's cite line (Dec 11, 2026)
  const fact = storyFactLine({
    verified,
    outlets: storyCounts?.outlets ?? 0,
    outletsAll: storyCounts?.outletsAll,
    countries: storyCounts?.countries,
    firstReportAt: storyCounts?.firstReportAt ?? signal.firstReported,
    ...factExtras(parts),
  })
  const jsonLd = newsArticleJsonLd({
    id:          signal.id,
    title:       headline,
    alternativeHeadline: original,
    description: metaDescription([fact, lede].filter(Boolean).join(' '), 300),
    published:   signal.firstReported ?? signal.createdAt,
    modified:    signal.lastUpdated,
    place:       signal.locationName,
    image:       `${SITE_URL}/signals/${signal.id}/opengraph-image`,
    citations:   storyCitations(parts.story),
    count:       storyCounts?.citation
      ? { storyId: storyCounts.storyId, outlets: storyCounts.outlets, countries: storyCounts.countries, citation: storyCounts.citation }
      : null,
  })

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(jsonLd) }} />
      <SignalDetailClient
        signal={signal}
        headline={headline}
        headlineSummary={summary}
        latestUpdate={latest}
        related={related}
        initialPosts={postsData.items}
        postsTotal={postsData.total}
        initialStoryCounts={storyCounts}
        initialFigures={parts.figures}
        initialStory={parts.story}
        initialFactChecks={parts.factChecks}
        initialCountHistory={parts.countHistory}
        weekRank={weekRank}
        passesAt={signal.location && passesPlace(signal.locationName, countryLabel(signal.countryCode, false)) ? signal.location : null}
      />
      {coverage && <StoryCoverage coverage={coverage} />}
      {(country || entities.length > 0 || week) && (
        <nav aria-label="About this story" className="mx-auto max-w-5xl px-4 pb-8 text-[12px] text-wp-text3 flex flex-wrap items-center gap-x-3 gap-y-1">
          {country && (
            <span>Country: <Link href={country.href} className="text-wp-text2 hover:text-wp-amber">{country.label}</Link></span>
          )}
          {entities.length > 0 && (
            <span className="flex flex-wrap items-center gap-x-2">
              In this story:
              {entities.map(e => (
                <Link key={e.href} href={e.href} className="text-wp-text2 hover:text-wp-amber">{e.label}</Link>
              ))}
            </span>
          )}
          {week && (
            <span>WorldPulse Week: <Link href={week.href} className="text-wp-text2 hover:text-wp-amber">{week.label}</Link></span>
          )}
        </nav>
      )}
      <FollowBox className="mx-auto max-w-5xl px-4 pb-8" />
    </>
  )
}
