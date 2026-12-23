import type { FastifyInstance, FastifyPluginAsync } from 'fastify'
import { redis } from '../db/redis'
import { logger } from '../lib/logger'
import { sendError } from '../lib/errors'
// Each story's WorldPulse Count and the line to cite it by, in the feeds (Dec 11, 2026)
import { COUNT_NAME, COUNT_METHOD_URL, CREDIT } from '../lib/story-citation'
import { internalCallHeaders } from '../lib/internal-call'
import { signalsHaveStoryIds } from '../lib/stories'
import { staleWhileRevalidate } from '../lib/swr-cache'
import { longQuery } from '../lib/long-query'
import { isSignalCategory, signalCategories } from '../lib/categories'

// ─── Constants ─────────────────────────────────────────────────────────────

const RSS_CACHE_TTL = 120 // seconds
const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200
const QUERY_SECONDS = 25
// `||`: compose passes an unset variable as "" (feeds linked to worldpulse.io, not ours, until Oct 11, 2026)
const SITE_URL = process.env.SITE_URL || 'https://world-pulse.io'
const API_URL = process.env.API_URL || 'https://api.world-pulse.io'

// The categories feeds are offered for: the database's own list
// (lib/categories.ts; plan 0o, Oct 20, 2026). The fixed list here had 10
// names no signal has and refused 9 that signals do have.

// ─── Helpers ───────────────────────────────────────────────────────────────

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

interface SignalRow {
  id: string
  title: string
  summary: string | null
  category: string
  severity: string
  reliability_score: number | null
  location_name: string | null
  country_code: string | null
  source_url: string | null
  source_count: number | null
  created_at: string | Date
  updated_at: string | Date | null
  /** The report the row is (the feed's id is its story's): the one its count is asked by */
  report_id?: string | null
  /** Its story's WorldPulse Count, with when it was counted and the line to cite it by (Dec 11, 2026) */
  count?: FeedCount | null
}

/**
 * A story's WorldPulse Count in the feeds (Dec 11, 2026; Devon, 12:17 PM: "Ok to proceed" to a citation line in the
 * feeds, worded as a request; "credit required" waits for the attorney). Until then the feeds gave only the report's
 * own source_count, with no time and no citation. The count is GET /stories/outlets's, as the story pages get it, so
 * the feed, the page and the API say the same number with the same time; its link carries the feed's tag, as the
 * item's own link does, so an open from a quoted citation is counted as come from the feeds.
 */
export interface FeedCount {
  outlets: number
  countries: number | null
  verified: boolean
  /** When it was counted (ISO) */
  asOf: string
  /** "WorldPulse Count: 12 outlets in 5 countries (verified), as of Dec 11, 2026, 17:30 UTC. Source: WorldPulse, <link>" */
  text: string
  url: string
  /** Every count the story has had, with when */
  history: string | null
}

/** Feed links carry ?utm_source=rss (Oct 17, 2026): a story page's link from the API is tagged the same way */
function feedLink(url: string): string {
  if (!url.startsWith(`${SITE_URL}/signals/`) || /[?&]utm_source=/.test(url)) return url
  return `${url}${url.includes('?') ? '&' : '?'}utm_source=rss`
}

/** A story's count as GET /stories/outlets gives it, with its citation's link tagged; null without a citation */
export function feedCount(v: unknown): FeedCount | null {
  const s = (v ?? {}) as { outlets?: unknown; countries?: unknown; verified?: unknown; citation?: unknown }
  const c = (s.citation ?? {}) as { text?: unknown; url?: unknown; asOf?: unknown; history?: unknown }
  const outlets = Number(s.outlets)
  if (!Number.isInteger(outlets) || outlets <= 0) return null
  if (typeof c.text !== 'string' || !c.text.startsWith(`${COUNT_NAME}: `)) return null
  if (typeof c.url !== 'string' || !/^https:\/\//.test(c.url) || typeof c.asOf !== 'string' || !Number.isFinite(Date.parse(c.asOf))) return null
  const url = feedLink(c.url)
  const countries = Number(s.countries)
  return {
    outlets,
    countries: Number.isInteger(countries) && countries > 0 ? countries : null,
    verified: s.verified === true,
    asOf: new Date(c.asOf).toISOString(),
    text: c.text.split(c.url).join(url),
    url,
    history: typeof c.history === 'string' && /^https:\/\//.test(c.history) ? c.history : null,
  }
}

/** The line under an item's summary that asks for the count to be cited with its time (as the AI tools' "Cite as") */
const citeLine = (count: FeedCount) => `Cite as: ${count.text}`

function signalToAtomEntry(signal: SignalRow): string {
  const published = new Date(signal.created_at).toISOString()
  const updated = signal.updated_at
    ? new Date(signal.updated_at).toISOString()
    : published
  const link = `${SITE_URL}/signals/${signal.id}?utm_source=rss`
  const reliability = signal.reliability_score != null
    ? ` | Reliability: ${(signal.reliability_score * 100).toFixed(0)}%`
    : ''
  const location = signal.location_name
    ? ` | ${escapeXml(signal.location_name)}`
    : ''
  const summary = signal.summary
    ? escapeXml(signal.summary)
    : `${escapeXml(signal.category)} signal — severity: ${escapeXml(signal.severity)}${reliability}${location}`
  const count = signal.count ?? null
  const wp = `xmlns:wp="${SITE_URL}/ns/1.0"`

  return `  <entry>
    <id>urn:worldpulse:signal:${escapeXml(signal.id)}</id>
    <title>${escapeXml(signal.title)}</title>
    <summary type="text">${summary}</summary>
    ${count ? `<content type="text">${summary}\n\n${escapeXml(citeLine(count))}</content>` : ''}
    <link href="${escapeXml(link)}" rel="alternate" type="text/html"/>
    <published>${published}</published>
    <updated>${updated}</updated>
    <category term="${escapeXml(signal.category)}"/>
    <category term="severity:${escapeXml(signal.severity)}"/>
    ${signal.reliability_score != null ? `<category term="reliability:${(signal.reliability_score * 100).toFixed(0)}"/>` : ''}
    ${signal.source_url ? `<link href="${escapeXml(signal.source_url)}" rel="via" title="Original source"/>` : ''}
    <wp:severity xmlns:wp="${SITE_URL}/ns/1.0">${escapeXml(signal.severity)}</wp:severity>
    ${signal.reliability_score != null ? `<wp:reliability xmlns:wp="${SITE_URL}/ns/1.0">${signal.reliability_score.toFixed(3)}</wp:reliability>` : ''}
    ${signal.location_name ? `<wp:location xmlns:wp="${SITE_URL}/ns/1.0">${escapeXml(signal.location_name)}</wp:location>` : ''}
    ${signal.country_code ? `<wp:country xmlns:wp="${SITE_URL}/ns/1.0">${escapeXml(signal.country_code)}</wp:country>` : ''}
    ${signal.source_count != null ? `<wp:sourceCount xmlns:wp="${SITE_URL}/ns/1.0">${signal.source_count}</wp:sourceCount>` : ''}
    ${count ? `<wp:worldpulseCount ${wp} outlets="${count.outlets}"${count.countries ? ` countries="${count.countries}"` : ''} verified="${count.verified}" asOf="${count.asOf}" method="${escapeXml(COUNT_METHOD_URL)}"${count.history ? ` history="${escapeXml(count.history)}"` : ''}>${count.outlets}</wp:worldpulseCount>` : ''}
    ${count ? `<wp:citation ${wp}>${escapeXml(count.text)}</wp:citation>` : ''}
  </entry>`
}

function signalToJsonItem(signal: SignalRow): Record<string, unknown> {
  const link = `${SITE_URL}/signals/${signal.id}?utm_source=rss`
  const summary = signal.summary ?? `${signal.category} signal — severity: ${signal.severity}`
  const count = signal.count ?? null
  return {
    id: `urn:worldpulse:signal:${signal.id}`,
    url: link,
    title: signal.title,
    summary,
    // JSON Feed 1.1 asks every item for content: the summary, and the line to cite its WorldPulse Count by (Dec 11, 2026)
    content_text: count ? `${summary}\n\n${citeLine(count)}` : summary,
    date_published: new Date(signal.created_at).toISOString(),
    date_modified: signal.updated_at
      ? new Date(signal.updated_at).toISOString()
      : new Date(signal.created_at).toISOString(),
    tags: [
      signal.category,
      `severity:${signal.severity}`,
      ...(signal.reliability_score != null ? [`reliability:${(signal.reliability_score * 100).toFixed(0)}`] : []),
      ...(signal.country_code ? [signal.country_code] : []),
    ],
    _worldpulse: {
      severity: signal.severity,
      reliability_score: signal.reliability_score,
      location_name: signal.location_name,
      country_code: signal.country_code,
      source_count: signal.source_count,
      source_url: signal.source_url,
      // its story's WorldPulse Count, with when it was counted, how, and every count it has had (Dec 11, 2026)
      worldpulse_count: count
        ? { outlets: count.outlets, countries: count.countries, verified: count.verified, as_of: count.asOf, method: COUNT_METHOD_URL, history: count.history }
        : null,
      citation: count ? { text: count.text, url: count.url, as_of: count.asOf, history: count.history, method: COUNT_METHOD_URL, credit: CREDIT } : null,
    },
  }
}

/**
 * The newest verified stories, one row per story. The table has no source_url
 * or updated_at column (the feeds answered 500 on both until Oct 17, 2026):
 * the first original link and last_updated stand in. A story is the signals
 * sharing a story_id; its row is the most reliable report, and its id is the
 * story's id, so the link opens the story's page.
 */
async function fetchSignals(app: FastifyInstance, opts: {
  category?: string
  severity?: string
  minReliability?: number
  limit: number
}): Promise<SignalRow[]> {
  // v2 (Dec 11, 2026): the rows carry their story's WorldPulse Count
  const cacheKey = `rss:rows:v2:${opts.category ?? 'all'}:${opts.severity ?? 'all'}:${opts.minReliability ?? '0'}:${opts.limit}`
  return staleWhileRevalidate(cacheKey, { freshSeconds: RSS_CACHE_TTL, staleSeconds: 6 * 3_600, lockSeconds: 2 * QUERY_SECONDS },
    async () => withCounts(app, await queryStories(opts)))
}

/** Reports one GET /stories/outlets may ask about */
const COUNT_IDS = 60
/** The longest a feed waits for its counts: past it, the feed goes out without them, as before Dec 11 */
const COUNT_WAIT_MS = 10_000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Each row with its story's WorldPulse Count (Dec 11, 2026), asked of GET /stories/outlets by the row's report, as
 * the story pages ask it: a count kept in the last 2 minutes is reused, and the feed's own asks are counted under
 * one key ("feeds"). A count that can't be had leaves its row without one.
 */
async function withCounts(app: FastifyInstance, rows: SignalRow[]): Promise<SignalRow[]> {
  const ids = [...new Set(rows.map(r => String(r.report_id ?? '').toLowerCase()).filter(id => UUID_RE.test(id)))]
  if (ids.length === 0) return rows
  const counts = new Map<string, FeedCount>()
  // (never throws: an ask still running when the wait ends must not fail later with no one to catch it)
  const ask = async (chunk: string[]): Promise<void> => {
    try {
      const res = await app.inject({ method: 'GET', url: `/api/v1/stories/outlets?ids=${chunk.join(',')}`, headers: internalCallHeaders('feeds') })
      if (res.statusCode !== 200) return
      const stories = (res.json() as { data?: { stories?: Record<string, unknown> } }).data?.stories ?? {}
      for (const [id, v] of Object.entries(stories)) {
        const count = feedCount(v)
        if (count) counts.set(id.toLowerCase(), count)
      }
    } catch (err) {
      logger.warn({ err }, 'The feed could not get its stories\' counts')
    }
  }
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += COUNT_IDS) chunks.push(ids.slice(i, i + COUNT_IDS))
  let timer: NodeJS.Timeout | undefined
  await Promise.race([
    Promise.all(chunks.map(ask)),
    new Promise<void>(resolve => { timer = setTimeout(resolve, COUNT_WAIT_MS) }),
  ])
  if (timer) clearTimeout(timer)
  return rows.map(r => ({ ...r, count: counts.get(String(r.report_id ?? '').toLowerCase()) ?? null }))
}

/**
 * The feeds answered 500 on Oct 20, 2026 (G16 slice 1 was live, the home page
 * and /llms.txt link to them): sorting 14 days of whole rows for DISTINCT ON
 * is the slow part, so the stories are picked from narrow rows (ids only) and
 * only the picked rows are read in full, under a longer limit than the pool's 5 s.
 */
async function queryStories(opts: {
  category?: string
  severity?: string
  minReliability?: number
  limit: number
}): Promise<SignalRow[]> {
  const key = (await signalsHaveStoryIds()) ? 'COALESCE(story_id, id)' : 'id'
  const where = [`status = 'verified'`, `created_at > NOW() - INTERVAL '14 days'`]
  const params: Array<string | number> = []
  if (opts.category) { where.push('category = ?'); params.push(opts.category) }
  if (opts.severity) { where.push('severity = ?'); params.push(opts.severity) }
  if (opts.minReliability != null) { where.push('reliability_score >= ?'); params.push(opts.minReliability) }
  params.push(opts.limit)

  const result = await longQuery(QUERY_SECONDS, trx => trx.raw(
    `SELECT picked.story::text AS id, picked.pick::text AS report_id, s.title, s.summary, s.category::text AS category, s.severity::text AS severity,
            s.reliability_score, s.location_name, s.country_code, s.original_urls[1] AS source_url,
            s.source_count, s.created_at, s.last_updated AS updated_at
       FROM (
         SELECT DISTINCT ON (${key}) id AS pick, ${key} AS story
           FROM signals
          WHERE ${where.join(' AND ')}
          ORDER BY ${key}, reliability_score DESC, created_at DESC
       ) picked
       JOIN signals s ON s.id = picked.pick
      ORDER BY s.created_at DESC
      LIMIT ?`,
    params,
  ))
  const rows = (result as { rows?: Array<Record<string, unknown>> }).rows ?? []
  return rows.map(r => ({
    ...r,
    // DECIMAL columns come back from pg as strings
    reliability_score: r.reliability_score == null ? null : Number(r.reliability_score),
  })) as unknown as SignalRow[]
}

function buildAtomFeed(signals: SignalRow[], opts: { title: string; selfUrl: string }): string {
  const updated = signals.length > 0
    ? new Date(signals[0]!.created_at).toISOString()
    : new Date().toISOString()

  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:wp="${SITE_URL}/ns/1.0">
  <id>${escapeXml(opts.selfUrl)}</id>
  <title>${escapeXml(opts.title)}</title>
  <subtitle>Real-time verified intelligence from the WorldPulse open-source network</subtitle>
  <wp:credit>${escapeXml(CREDIT)}</wp:credit>
  <link href="${escapeXml(opts.selfUrl)}" rel="self" type="application/atom+xml"/>
  <link href="${escapeXml(SITE_URL)}" rel="alternate" type="text/html"/>
  <updated>${updated}</updated>
  <author>
    <name>WorldPulse Intelligence Network</name>
    <uri>${SITE_URL}</uri>
  </author>
  <generator uri="${SITE_URL}" version="1.0.0">WorldPulse</generator>
  <rights>MIT License — ${SITE_URL}</rights>
${signals.map(signalToAtomEntry).join('\n')}
</feed>`
}

function buildJsonFeed(signals: SignalRow[], opts: { title: string; selfUrl: string }): Record<string, unknown> {
  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: opts.title,
    home_page_url: SITE_URL,
    feed_url: opts.selfUrl,
    description: 'Real-time verified intelligence from the WorldPulse open-source network',
    authors: [{ name: 'WorldPulse Intelligence Network', url: SITE_URL }],
    language: 'en',
    items: signals.map(signalToJsonItem),
    _worldpulse: {
      api_version: '1.0.0',
      documentation: `${API_URL}/api/docs`,
      total_items: signals.length,
      // what WorldPulse asks of those who use its counts (each item's citation gives the line; Dec 11, 2026)
      credit: CREDIT,
    },
  }
}

// ─── Cache helpers ─────────────────────────────────────────────────────────

async function cacheGet(key: string): Promise<string | null> {
  try {
    return await redis.get(key)
  } catch {
    return null
  }
}

async function cacheSet(key: string, value: string, ttl: number): Promise<void> {
  try {
    await redis.set(key, value, 'EX', ttl)
  } catch (err) {
    logger.warn({ err, key }, 'RSS cache set failed')
  }
}

// ─── Route Registration ────────────────────────────────────────────────────

export const registerRssRoutes: FastifyPluginAsync = async (app) => {

  // ─── Atom Feed: All Signals ────────────────────────────────────────────
  app.get('/signals.xml', {
    schema: {
      tags: ['rss'],
      summary: 'Atom 1.0 feed of verified signals',
      description: 'Returns an Atom XML feed of the latest verified signals. Supports category, severity, and reliability filters. Cached for 2 minutes. Each entry gives its story\'s WorldPulse Count with when it was counted (wp:worldpulseCount) and the line to cite it by (wp:citation).',
      querystring: {
        type: 'object',
        properties: {
          category:        { type: 'string', description: 'Filter by signal category' },
          severity:        { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info'] },
          min_reliability: { type: 'number', minimum: 0, maximum: 1, description: 'Minimum reliability score (0-1)' },
          limit:           { type: 'number', default: DEFAULT_LIMIT, minimum: 1, maximum: MAX_LIMIT },
        },
        additionalProperties: false,
      },
      response: {
        200: { type: 'string', description: 'Atom XML feed' },
        400: { type: 'object', properties: { success: { type: 'boolean' }, error: { type: 'string' } } },
      },
    },
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { category, severity, min_reliability, limit = DEFAULT_LIMIT } =
      req.query as { category?: string; severity?: string; min_reliability?: number; limit?: number }

    if (category && (await isSignalCategory(category)) === false) {
      return sendError(reply, 400, 'VALIDATION_ERROR', `category must be one of: ${(await signalCategories()).join(', ')}`)
    }

    const cacheKey = `rss:atom:${category ?? 'all'}:${severity ?? 'all'}:${min_reliability ?? '0'}:${limit}`
    const cached = await cacheGet(cacheKey)
    if (cached) {
      return reply
        .header('Content-Type', 'application/atom+xml; charset=utf-8')
        .header('X-Cache', 'HIT')
        .send(cached)
    }

    const signals = await fetchSignals(app, { category, severity, minReliability: min_reliability, limit })
    const selfUrl = `${API_URL}/api/v1/rss/signals.xml`
    const title = category
      ? `WorldPulse Signals — ${category}`
      : 'WorldPulse Signals — All Categories'
    const xml = buildAtomFeed(signals, { title, selfUrl })

    await cacheSet(cacheKey, xml, RSS_CACHE_TTL)

    return reply
      .header('Content-Type', 'application/atom+xml; charset=utf-8')
      .header('X-Cache', 'MISS')
      .send(xml)
  })

  // ─── JSON Feed: All Signals ────────────────────────────────────────────
  app.get('/signals.json', {
    schema: {
      tags: ['rss'],
      summary: 'JSON Feed 1.1 of verified signals',
      description: 'Returns a JSON Feed (https://jsonfeed.org/) of the latest verified signals. Ideal for programmatic consumption and AI agent pipelines. Each item gives its story\'s WorldPulse Count with when it was counted (_worldpulse.worldpulse_count) and the line to cite it by (_worldpulse.citation).',
      querystring: {
        type: 'object',
        properties: {
          category:        { type: 'string', description: 'Filter by signal category' },
          severity:        { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info'] },
          min_reliability: { type: 'number', minimum: 0, maximum: 1, description: 'Minimum reliability score (0-1)' },
          limit:           { type: 'number', default: DEFAULT_LIMIT, minimum: 1, maximum: MAX_LIMIT },
        },
        additionalProperties: false,
      },
    },
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { category, severity, min_reliability, limit = DEFAULT_LIMIT } =
      req.query as { category?: string; severity?: string; min_reliability?: number; limit?: number }

    if (category && (await isSignalCategory(category)) === false) {
      return sendError(reply, 400, 'VALIDATION_ERROR', `category must be one of: ${(await signalCategories()).join(', ')}`)
    }

    const cacheKey = `rss:json:${category ?? 'all'}:${severity ?? 'all'}:${min_reliability ?? '0'}:${limit}`
    const cached = await cacheGet(cacheKey)
    if (cached) {
      return reply
        .header('Content-Type', 'application/feed+json; charset=utf-8')
        .header('X-Cache', 'HIT')
        .send(cached)
    }

    const signals = await fetchSignals(app, { category, severity, minReliability: min_reliability, limit })
    const selfUrl = `${API_URL}/api/v1/rss/signals.json`
    const title = category
      ? `WorldPulse Signals — ${category}`
      : 'WorldPulse Signals — All Categories'
    const feed = buildJsonFeed(signals, { title, selfUrl })
    const body = JSON.stringify(feed)

    await cacheSet(cacheKey, body, RSS_CACHE_TTL)

    return reply
      .header('Content-Type', 'application/feed+json; charset=utf-8')
      .header('X-Cache', 'MISS')
      .send(body)
  })

  // ─── Per-Category Atom Feed ────────────────────────────────────────────
  app.get('/category/:category.xml', {
    schema: {
      tags: ['rss'],
      summary: 'Atom feed for a specific signal category',
      params: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'Signal category slug' },
        },
        required: ['category'],
      },
      querystring: {
        type: 'object',
        properties: {
          severity:        { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info'] },
          min_reliability: { type: 'number', minimum: 0, maximum: 1 },
          limit:           { type: 'number', default: DEFAULT_LIMIT, minimum: 1, maximum: MAX_LIMIT },
        },
        additionalProperties: false,
      },
    },
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { category } = req.params as { category: string }
    const { severity, min_reliability, limit = DEFAULT_LIMIT } =
      req.query as { severity?: string; min_reliability?: number; limit?: number }

    if ((await isSignalCategory(category)) === false) {
      return sendError(reply, 404, 'NOT_FOUND', 'No such category (GET /api/v1/public/categories lists them)')
    }

    const cacheKey = `rss:atom:cat:${category}:${severity ?? 'all'}:${min_reliability ?? '0'}:${limit}`
    const cached = await cacheGet(cacheKey)
    if (cached) {
      return reply
        .header('Content-Type', 'application/atom+xml; charset=utf-8')
        .header('X-Cache', 'HIT')
        .send(cached)
    }

    const signals = await fetchSignals(app, { category, severity, minReliability: min_reliability, limit })
    const selfUrl = `${API_URL}/api/v1/rss/category/${category}.xml`
    const title = `WorldPulse Signals — ${category.charAt(0).toUpperCase() + category.slice(1)}`
    const xml = buildAtomFeed(signals, { title, selfUrl })

    await cacheSet(cacheKey, xml, RSS_CACHE_TTL)

    return reply
      .header('Content-Type', 'application/atom+xml; charset=utf-8')
      .header('X-Cache', 'MISS')
      .send(xml)
  })

  // ─── Per-Category JSON Feed ────────────────────────────────────────────
  app.get('/category/:category.json', {
    schema: {
      tags: ['rss'],
      summary: 'JSON Feed for a specific signal category',
      params: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'Signal category slug' },
        },
        required: ['category'],
      },
      querystring: {
        type: 'object',
        properties: {
          severity:        { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'info'] },
          min_reliability: { type: 'number', minimum: 0, maximum: 1 },
          limit:           { type: 'number', default: DEFAULT_LIMIT, minimum: 1, maximum: MAX_LIMIT },
        },
        additionalProperties: false,
      },
    },
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { category } = req.params as { category: string }
    const { severity, min_reliability, limit = DEFAULT_LIMIT } =
      req.query as { severity?: string; min_reliability?: number; limit?: number }

    if ((await isSignalCategory(category)) === false) {
      return sendError(reply, 404, 'NOT_FOUND', 'No such category (GET /api/v1/public/categories lists them)')
    }

    const cacheKey = `rss:json:cat:${category}:${severity ?? 'all'}:${min_reliability ?? '0'}:${limit}`
    const cached = await cacheGet(cacheKey)
    if (cached) {
      return reply
        .header('Content-Type', 'application/feed+json; charset=utf-8')
        .header('X-Cache', 'HIT')
        .send(cached)
    }

    const signals = await fetchSignals(app, { category, severity, minReliability: min_reliability, limit })
    const selfUrl = `${API_URL}/api/v1/rss/category/${category}.json`
    const title = `WorldPulse Signals — ${category.charAt(0).toUpperCase() + category.slice(1)}`
    const feed = buildJsonFeed(signals, { title, selfUrl })
    const body = JSON.stringify(feed)

    await cacheSet(cacheKey, body, RSS_CACHE_TTL)

    return reply
      .header('Content-Type', 'application/feed+json; charset=utf-8')
      .header('X-Cache', 'MISS')
      .send(body)
  })

  // ─── Feed Discovery (OPML) ────────────────────────────────────────────
  app.get('/opml', {
    schema: {
      tags: ['rss'],
      summary: 'OPML feed list for RSS reader import',
      description: 'Returns an OPML document listing all available WorldPulse feeds for one-click RSS reader import.',
    },
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (_req, reply) => {
    const baseUrl = `${API_URL}/api/v1/rss`
    // every category signals can have, but "other"
    const names = (await signalCategories().catch(() => [] as string[])).filter(c => c !== 'other')
    const categories = names.map(cat =>
      `      <outline text="WorldPulse — ${cat.charAt(0).toUpperCase() + cat.slice(1)}" title="WorldPulse — ${cat.charAt(0).toUpperCase() + cat.slice(1)}" type="rss" xmlUrl="${baseUrl}/category/${cat}.xml" htmlUrl="${SITE_URL}"/>`
    ).join('\n')

    const opml = `<?xml version="1.0" encoding="utf-8"?>
<opml version="2.0">
  <head>
    <title>WorldPulse Intelligence Feeds</title>
    <dateCreated>${new Date().toUTCString()}</dateCreated>
    <ownerName>WorldPulse Intelligence Network</ownerName>
    <docs>${SITE_URL}</docs>
  </head>
  <body>
    <outline text="WorldPulse — All Signals" title="WorldPulse — All Signals" type="rss" xmlUrl="${baseUrl}/signals.xml" htmlUrl="${SITE_URL}"/>
    <outline text="By Category" title="By Category">
${categories}
    </outline>
  </body>
</opml>`

    return reply
      .header('Content-Type', 'text/x-opml; charset=utf-8')
      .send(opml)
  })
}
