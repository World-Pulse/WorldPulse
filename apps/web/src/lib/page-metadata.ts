/**
 * What search engines and share previews read about a page (plan G2,
 * Oct 11, 2026). Until then every page said it was the home page: nginx sent
 * `Link: <https://world-pulse.io>; rel="canonical"` on every response and the
 * root layout set og:url to the home page, and only story pages had a title
 * of their own.
 *
 * Next merges metadata shallowly: a page's `openGraph` or `twitter` replaces
 * the root layout's whole object, so the site name and picture are repeated
 * here, and pages give their own address as canonical and og:url.
 */

import type { Metadata } from 'next'
import { hourStamp } from './share-links'

/** The live site (as the root layout's metadataBase) */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://world-pulse.io').replace(/\/+$/, '')

export const SITE_NAME = 'WorldPulse'

/** The site's own share picture, for pages without one of their own */
export const SITE_IMAGE = { url: '/og-image.png', width: 1200, height: 630, alt: 'WorldPulse' }

export interface PageMetadataInput {
  /** The page's own address, from the site root ("/map") */
  path: string
  /** The page's title; " — WorldPulse" is added */
  title: string
  description: string
  /**
   * A picture for share previews (default: the site's). null for a page with
   * its own picture files (opengraph-image.tsx, twitter-image.tsx): a picture
   * named here would be announced instead of them (Oct 20, 2026: /week showed
   * the site's picture, not its card). A page whose picture changes names it
   * with changingPicture (Nov 29, 2026)
   */
  image?: { url: string; width?: number; height?: number; alt?: string } | null
  type?: 'website' | 'article'
}

/**
 * A description short enough for search results and share cards (they show
 * about 160 characters; story summaries run to 600), cut at a word
 */
/**
 * The share picture of a page whose figures change (Nov 29, 2026): drawn by the page's share-image route, its
 * address carries the hour (lib/share-links.ts, hourStamp), so X and the rest fetch it afresh rather than show one
 * they kept for days. The old picture addresses (opengraph-image, twitter-image) lead to the same route
 * (next.config.mjs, rewrites). Finished weeks and days never change and keep their own picture files.
 */
export function changingPicture(path: string, alt: string, now = Date.now()): { url: string; width: number; height: number; alt: string } {
  return { url: `${path}/share-image?at=${hourStamp(now)}`, width: 1200, height: 630, alt }
}

export function metaDescription(text: string, max = 200): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:–—-]+$/u, '')}…`
}

/** Title, description, canonical address and share preview for one page */
export function pageMetadata({ path, title, description, image = SITE_IMAGE, type = 'website' }: PageMetadataInput): Metadata {
  const full = `${title} — ${SITE_NAME}`
  return {
    title: full,
    description,
    alternates: { canonical: path },
    openGraph: { title: full, description, url: path, siteName: SITE_NAME, type, ...(image ? { images: [image] } : {}) },
    twitter: { card: 'summary_large_image', site: '@WorldPulse_io', title: full, description, ...(image ? { images: [image.url] } : {}) },
  }
}

/** Where the WorldPulse Count is explained: the address its definition gives itself (app/how-we-count) */
export const COUNT_METHOD_URL = `${SITE_URL}/how-we-count#worldpulse-count`

/** A story's WorldPulse Count for its structured data, as the API gives it with the story's counts */
export interface StoryCountFacts {
  /** The story's id (its first report's): the one its count history is kept under */
  storyId?: string | null
  /** Outlets in its last two days: the WorldPulse Count */
  outlets: number
  /** How many countries those outlets are from, when known */
  countries?: number | null
  /** The line to cite it by, with when it was counted, its page and its count history (lib/story-count.ts) */
  citation: { text: string; url: string; asOf: string; history: string | null }
}

/**
 * A story's WorldPulse Count as WorldPulse's own data, for its page's NewsArticle (Dec 11, 2026; Devon, 12:17 PM: "Ok
 * to proceed" to the count and its time in each story page's search data, worded as a request; "credit required"
 * waits for the attorney). The page's text and its cite line already give the count; here search engines and AI
 * assistants get it as data: the count with when it was counted, how it is counted (the method page), every count
 * the story has had (its count history), the story's id, and the line to cite it by (creditText). The outlets' own
 * articles stay the article's citations: the reporting is theirs, the count is WorldPulse's. Null when the count or
 * its time is missing (counts kept from before Dec 7 have no citation).
 */
export function storyCountJsonLd(c: StoryCountFacts, headline: string): Record<string, unknown> | null {
  const outlets = Math.floor(Number(c?.outlets) || 0)
  const cite = c?.citation
  if (outlets <= 0 || typeof cite?.text !== 'string' || !cite.text.startsWith('WorldPulse Count: ')) return null
  if (!Number.isFinite(Date.parse(cite.asOf)) || !/^https:\/\//.test(cite.url ?? '')) return null
  const countries = Math.floor(Number(c.countries) || 0)
  const name = headline.length > 90 ? `${headline.slice(0, 89)}…` : headline
  const history = typeof cite.history === 'string' && /^https:\/\//.test(cite.history) ? cite.history : null
  return {
    ...(c.storyId ? { identifier: { '@type': 'PropertyValue', propertyID: 'WorldPulse story id', value: c.storyId } } : {}),
    creditText: cite.text,
    isBasedOn: {
      '@type': 'Dataset',
      '@id': `${cite.url}#worldpulse-count`,
      name: `WorldPulse Count: ${name}`,
      description: `How many outlets (websites) reported this story in the two days up to its newest report, as WorldPulse counts them: each website once. The count changes as reports come in, so please cite it with its time: ${cite.text}`,
      url: cite.url,
      creator: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
      dateModified: cite.asOf,
      measurementTechnique: COUNT_METHOD_URL,
      variableMeasured: [
        { '@type': 'PropertyValue', name: 'WorldPulse Count', propertyID: COUNT_METHOD_URL, value: outlets, unitText: 'outlets' },
        ...(countries >= 2 ? [{ '@type': 'PropertyValue', name: 'Countries those outlets are from', value: countries, unitText: 'countries' }] : []),
      ],
      ...(history ? { distribution: { '@type': 'DataDownload', name: 'Every count the story has had, with when', contentUrl: history, encodingFormat: 'application/json' } } : {}),
      isAccessibleForFree: true,
      creditText: cite.text,
    },
  }
}

/** Search-engine-readable facts about a story page (schema.org NewsArticle) */
export function newsArticleJsonLd(s: {
  id: string
  title: string
  /** The page's own report's headline when it leads with the story's newer one (Dec 12, 2026; lib/story-headline.ts) */
  alternativeHeadline?: string | null
  description: string
  published?: string | null
  modified?: string | null
  place?: string | null
  image?: string
  /**
   * The outlets' own articles the story is told from (Nov 11, 2026): each as a citation with its outlet, so search
   * engines and AI assistants see who reported it, not only that some did (at most 20, one per outlet)
   */
  citations?: Array<{ url: string; outlet: string }>
  /** Its WorldPulse Count, as the page's cite line gives it (Dec 11, 2026; storyCountJsonLd) */
  count?: StoryCountFacts | null
}): Record<string, unknown> {
  const url = `${SITE_URL}/signals/${s.id}`
  const published = s.published ?? undefined
  const seen = new Set<string>()
  const citation = (s.citations ?? [])
    .filter(c => /^https?:\/\//i.test(c?.url ?? '') && typeof c.outlet === 'string' && c.outlet.trim() !== '')
    .filter(c => (seen.has(c.outlet) ? false : (seen.add(c.outlet), true)))
    .slice(0, 20)
    .map(c => ({ '@type': 'NewsArticle', url: c.url, publisher: { '@type': 'Organization', name: c.outlet } }))
  const count = s.count ? storyCountJsonLd(s.count, s.title) : null
  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: s.title.length > 110 ? `${s.title.slice(0, 109)}…` : s.title,
    ...(s.alternativeHeadline ? { alternativeHeadline: s.alternativeHeadline } : {}),
    description: s.description,
    url,
    mainEntityOfPage: url,
    image: [s.image ?? `${SITE_URL}${SITE_IMAGE.url}`],
    ...(published ? { datePublished: published } : {}),
    ...(s.modified || published ? { dateModified: s.modified ?? published } : {}),
    ...(s.place ? { contentLocation: { '@type': 'Place', name: s.place } } : {}),
    ...(citation.length ? { citation } : {}),
    ...(count ?? {}),
    author: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: SITE_URL,
      logo: { '@type': 'ImageObject', url: `${SITE_URL}${SITE_IMAGE.url}` },
    },
  }
}

/**
 * A page that lists stories, for search engines (schema.org CollectionPage
 * with an ItemList and a BreadcrumbList; K2a, Oct 21, 2026: country pages
 * carried no structured data). `trail` is the path to the page: Home is added.
 */
export function storyListJsonLd(p: {
  path: string
  name: string
  description: string
  stories: ReadonlyArray<{ id: string; title: string }>
  trail: ReadonlyArray<{ name: string; path: string }>
}): Record<string, unknown> {
  const url = `${SITE_URL}${p.path}`
  const crumbs = [{ name: SITE_NAME, path: '/' }, ...p.trail]
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': url,
        url,
        name: p.name,
        description: p.description,
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE_URL },
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: p.stories.map((s, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            url: `${SITE_URL}/signals/${s.id}`,
            name: s.title.length > 110 ? `${s.title.slice(0, 109)}…` : s.title,
          })),
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${SITE_URL}${c.path === '/' ? '' : c.path}` })),
      },
    ],
  }
}

/** Questions and answers in plain text, for search engines and AI assistants (schema.org FAQPage; K2a) */
export function faqJsonLd(items: ReadonlyArray<{ q: string; text: string }>): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(i => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.text } })),
  }
}

/**
 * JSON-LD as script text: "<" written as < so a headline can't close the
 * script tag (as Next's JSON-LD guide advises)
 */
export function jsonLdText(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
