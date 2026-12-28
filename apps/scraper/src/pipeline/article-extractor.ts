/**
 * Article Text Extractor
 *
 * Fetches the source article URL and extracts the headline + main body text
 * using Cheerio. Used by GDELT and other OSINT pipelines to get real article
 * content for AI summarization instead of relying on raw event codes.
 *
 * Design constraints:
 *   - 8s timeout per fetch (GDELT processes 50 events/cycle, can't block)
 *   - Strips nav, footer, sidebar, ads, scripts, styles
 *   - Returns max 3000 chars of body text (enough for LLM summary)
 *   - Redis cache: 6h TTL per URL to avoid refetching
 *   - Never throws — returns null on any failure
 *   - Site rules first (Dec 24, 2026; lib/site-rules.ts): no request to a site on the no-fetch list,
 *     a page its robots.txt closes to us, or a site whose robots.txt can't be read; each redirect to
 *     another address gets the same check, and a page that reserves text and data mining
 *     (tdm-reservation: 1) is dropped. A skipped page is null, which already means no report.
 */

import * as cheerio from 'cheerio'
import { logger } from '../lib/logger'
import { mayFetch, READER_USER_AGENT, setSiteRulesRedis, type SkipReason } from '../lib/site-rules'

const log = logger.child({ module: 'article-extractor' })

// Redis instance is passed in to avoid circular imports
type ExtractorRedis = {
  get: (k: string) => Promise<string | null>
  setex: (k: string, ttl: number, v: string) => Promise<string>
  hincrby?: (k: string, f: string, n: number) => Promise<number>
  expire?: (k: string, s: number) => Promise<number>
}
let _redis: ExtractorRedis | null = null

export function setArticleExtractorRedis(r: ExtractorRedis | null) { _redis = r; setSiteRulesRedis(r) }

const MAX_REDIRECTS = 5
export type ArticleSkip = SkipReason | 'tdm'
/**
 * Skipped pages, a pair of Redis hashes per UTC day kept 31 days: article:skips:YYYYMMDD (by reason) and
 * article:skips:sites:YYYYMMDD (field "site|reason", the listed domain or the page's host without www.).
 * scripts/ops-status.sh reads them into logs/article-skips.txt and scripts/server_daily.py publishes them in
 * /server-daily.json (article_skips). The day's totals are also logged once a day.
 */
const SKIP_KEEP_S = 31 * 86400
let skipDay = ''
const skipCounts: Record<string, number> = {}
function siteOf(url: string): string {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, '') } catch { return '?' }
}
function noteSkip(reason: ArticleSkip, url: string, domain?: string): void {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  if (day !== skipDay) {
    if (skipDay && Object.keys(skipCounts).length) log.info({ day: skipDay, skipped: { ...skipCounts } }, 'article pages skipped by site rules')
    skipDay = day
    for (const k of Object.keys(skipCounts)) delete skipCounts[k]
  }
  skipCounts[reason] = (skipCounts[reason] ?? 0) + 1
  log.debug({ url, reason }, 'article page skipped by site rules')
  const r = _redis
  if (r?.hincrby) {
    const byReason = `article:skips:${day}`
    const bySite = `article:skips:sites:${day}`
    const site = (domain ?? siteOf(url)).replace(/\|/g, '')
    void Promise.all([r.hincrby(byReason, reason, 1), r.hincrby(bySite, `${site}|${reason}`, 1)])
      .then(() => Promise.all([r.expire?.(byReason, SKIP_KEEP_S), r.expire?.(bySite, SKIP_KEEP_S)]))
      .catch(() => undefined)
  }
}

export interface ArticleContent {
  title:   string
  body:    string       // cleaned article text, max 3000 chars
  excerpt: string       // first ~200 chars for quick preview
}

const FETCH_TIMEOUT_MS = 8_000
const CACHE_TTL_S      = 6 * 3600  // 6 hours
const MAX_BODY_CHARS   = 3000
const MAX_EXCERPT      = 200

// Elements to strip before extracting text
const STRIP_SELECTORS = [
  'script', 'style', 'noscript', 'iframe', 'svg',
  'nav', 'header', 'footer',
  '.nav', '.navbar', '.header', '.footer', '.sidebar', '.ad', '.ads',
  '.advertisement', '.social-share', '.share-buttons', '.related-articles',
  '.comments', '.comment-section', '#comments',
  '.cookie-banner', '.popup', '.modal', '.newsletter',
  '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
].join(', ')

// Content selectors in priority order (most specific first)
const CONTENT_SELECTORS = [
  'article .entry-content',
  'article .post-content',
  'article .article-body',
  'article .story-body',
  '.article-content',
  '.post-content',
  '.story-content',
  '.entry-content',
  '[itemprop="articleBody"]',
  '[data-component="text-block"]',
  'article',
  '.article',
  '.story',
  'main',
  '#content',
  '.content',
]

/**
 * Fetch and extract article text from a URL.
 * Returns null on any failure — never throws.
 */
export async function extractArticle(url: string): Promise<ArticleContent | null> {
  if (!url || !url.startsWith('http')) return null

  // Site rules before anything, a cached copy included
  const first = await mayFetch(url)
  if (!first.ok) { noteSkip(first.reason, url, first.domain); return null }

  // Cache check
  if (_redis) {
    const cacheKey = `article:${hashUrl(url)}`
    const cached = await _redis.get(cacheKey).catch(() => null)
    if (cached) {
      try { return JSON.parse(cached) as ArticleContent }
      catch { /* corrupted cache, refetch */ }
    }
  }

  try {
    // Each address, the first and every redirect, passes the site's rules before it is requested
    let at = url
    let res: Response | null = null
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (hop > 0) {
        const verdict = await mayFetch(at)
        if (!verdict.ok) { noteSkip(verdict.reason, at, verdict.domain); return null }
      }
      res = await fetch(at, {
        headers: {
          'User-Agent': READER_USER_AGENT,
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!next) break
      at = new URL(next, at).toString()
      res = null
    }
    if (!res) return null

    // A page that reserves text and data mining (TDM Reservation Protocol) is dropped
    if ((res.headers.get('tdm-reservation') ?? '').trim() === '1') { noteSkip('tdm', at); return null }

    if (!res.ok) {
      log.debug({ url, status: res.status }, 'article fetch failed')
      return null
    }

    const contentType = res.headers.get('content-type') ?? ''
    if (!contentType.includes('html')) {
      log.debug({ url, contentType }, 'not HTML, skipping')
      return null
    }

    const html = await res.text()
    const result = parseArticleHtml(html, url)

    // Cache the result
    if (result && _redis) {
      const cacheKey = `article:${hashUrl(url)}`
      await _redis.setex(cacheKey, CACHE_TTL_S, JSON.stringify(result)).catch(() => {})
    }

    return result
  } catch (err) {
    log.debug({ url, err: (err as Error).message }, 'article extraction failed')
    return null
  }
}

/**
 * Parse HTML and extract article title + body text.
 */
function parseArticleHtml(html: string, url: string): ArticleContent | null {
  const $ = cheerio.load(html)

  // Extract title: prefer og:title > article h1 > page title
  const ogTitle   = $('meta[property="og:title"]').attr('content')?.trim()
  const articleH1 = $('article h1').first().text().trim()
  const pageTitle = $('title').text().trim()
  const title = ogTitle || articleH1 || pageTitle || ''

  // Strip noise elements
  $(STRIP_SELECTORS).remove()

  // Find article body using priority content selectors
  let bodyText = ''
  for (const sel of CONTENT_SELECTORS) {
    const el = $(sel).first()
    if (el.length) {
      // Get only paragraph text from within the content area
      const paragraphs: string[] = []
      el.find('p').each((_, p) => {
        const text = $(p).text().trim()
        if (text.length > 40) paragraphs.push(text)  // skip tiny fragments
      })
      if (paragraphs.length >= 2) {
        bodyText = paragraphs.join('\n\n')
        break
      }
    }
  }

  // Fallback: grab all <p> tags from body
  if (!bodyText) {
    const allP: string[] = []
    $('body p').each((_, p) => {
      const text = $(p).text().trim()
      if (text.length > 40) allP.push(text)
    })
    bodyText = allP.join('\n\n')
  }

  // Trim to max length
  if (bodyText.length > MAX_BODY_CHARS) {
    bodyText = bodyText.slice(0, MAX_BODY_CHARS)
    // Cut at last sentence boundary
    const lastPeriod = bodyText.lastIndexOf('. ')
    if (lastPeriod > MAX_BODY_CHARS * 0.6) {
      bodyText = bodyText.slice(0, lastPeriod + 1)
    }
  }

  if (!title && !bodyText) return null
  if (bodyText.length < 80) return null  // too short to be useful

  const excerpt = bodyText.slice(0, MAX_EXCERPT).trim()
  const lastSpace = excerpt.lastIndexOf(' ')
  const cleanExcerpt = lastSpace > MAX_EXCERPT * 0.7
    ? excerpt.slice(0, lastSpace) + '...'
    : excerpt + '...'

  return { title, body: bodyText, excerpt: cleanExcerpt }
}

function hashUrl(url: string): string {
  let hash = 0
  for (let i = 0; i < url.length; i++) {
    hash = ((hash << 5) - hash) + url.charCodeAt(i)
    hash = hash & hash
  }
  return Math.abs(hash).toString(36)
}
