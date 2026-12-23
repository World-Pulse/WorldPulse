import { scoreOf } from '../lib/score'
import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { db } from '../db/postgres'
import { redis } from '../db/redis'
import { meili, setupSearchIndexes, indexSignal, indexPost } from '../lib/search'
import { logSearchQuery } from '../lib/search-analytics'
import { searchEntities } from '../lib/opensanctions'
import { sanitizeString } from '../utils/sanitize'
import { recordSearchLatency, maybeLogPercentiles } from '../lib/search-latency'
import { searchByMeaning } from '../lib/fingerprint-search'
import { sendError } from '../lib/errors'
import { staleWhileRevalidate } from '../lib/swr-cache'
import { longQuery } from '../lib/long-query'

/** Wrap a Meilisearch promise with a 150ms timeout.
 *  Resolves with { result, partial: false } on success,
 *  or { result: null, partial: true } on timeout. */
async function withMeiliTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 150,
): Promise<{ result: T | null; partial: boolean }> {
  return Promise.race([
    promise.then(result => ({ result, partial: false as const })),
    new Promise<{ result: null; partial: true }>(resolve =>
      setTimeout(() => resolve({ result: null, partial: true }), timeoutMs),
    ),
  ])
}

/** How long Meilisearch answers alone before Postgres starts too, and how long it may take in all (plan V3g) */
export const MEILI_ALONE_MS = 500
export const MEILI_MAX_MS = 1_500

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/**
 * The main search's reports (plan V3g, Oct 21, 2026): Meilisearch first; if
 * it hasn't answered after aloneMs, Postgres's full-text search starts too,
 * and the first useful answer wins, Meilisearch's for up to maxMs. Until Oct
 * 21 Meilisearch had 150 ms and was then dropped: a broad search ("ukraine",
 * "sudan") came back from Postgres every time, "partial", without the
 * category and severity counts, in about 1.5 s, and wasn't kept, so the next
 * one did it all again. When Meilisearch fails, Postgres answers.
 *
 * Dec 7, 2026: Postgres's answer wins first only with rows. A failed one (an
 * error comes back at once) or an empty one waits for Meilisearch, and is
 * used only when Meilisearch fails or runs out of time: a search whose
 * Postgres part failed in 0.3 s had come back empty, "partial", every time,
 * though Meilisearch had the reports. And Meilisearch now answers alone for
 * 500 ms: live that evening it answered in 0.2 to 0.9 s, and Postgres,
 * started at 150 ms, won about one search in three (each one more full-text
 * scan on the busiest part of the server).
 */
export type SearchAnswer<M, F> = { from: 'meili'; value: M } | { from: 'postgres'; value: F }

const isUseful = <M, F>(a: SearchAnswer<M, F> | null): a is SearchAnswer<M, F> =>
  a !== null && !(a.from === 'postgres' && Array.isArray(a.value) && a.value.length === 0)

export async function firstAnswer<M, F>(
  meiliSearch: Promise<M>,
  fallback: () => Promise<F>,
  aloneMs = MEILI_ALONE_MS,
  maxMs = MEILI_MAX_MS,
): Promise<SearchAnswer<M, F>> {
  const meili: Promise<SearchAnswer<M, F> | null> = meiliSearch.then(value => ({ from: 'meili' as const, value }), () => null)
  const early = await Promise.race([meili, sleep(aloneMs).then(() => 'slow' as const)])
  if (early !== 'slow' && early !== null) return early
  const pg: Promise<SearchAnswer<M, F> | null> = fallback().then(value => ({ from: 'postgres' as const, value }), () => null)
  if (early === null) {
    const answer = await pg
    if (answer) return answer
    throw new Error('search: Meilisearch and Postgres both failed')
  }
  const meiliInTime: Promise<SearchAnswer<M, F> | null> =
    Promise.race([meili, sleep(Math.max(0, maxMs - aloneMs)).then(() => null)])
  const viaMeili = meiliInTime.then(async answer => answer ?? (await pg))
  const viaPg = pg.then(async answer => (isUseful(answer) ? answer : (await meiliInTime) ?? answer))
  const answer = await Promise.race([viaMeili, viaPg])
  if (answer) return answer
  throw new Error('search: Meilisearch and Postgres both failed')
}

/**
 * A search's from and to (Dec 7, 2026): a day (YYYY-MM-DD; "to" then means
 * the end of that day) or a moment (ISO 8601, e.g. 2026-12-05T10:00:00Z).
 * Until now "to" took only a day: a moment became an invalid date, which
 * Meilisearch's part left out (the bound was ignored) and Postgres's part
 * failed on (the search came back empty).
 */
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/
export function searchDates(from?: string, to?: string): { from?: Date; to?: Date } | { error: string } {
  const read = (v: string, end: boolean): Date | null => {
    const d = DAY_ONLY.test(v) ? new Date(`${v}T${end ? '23:59:59.999' : '00:00:00.000'}Z`) : new Date(v)
    return isNaN(d.getTime()) ? null : d
  }
  const out: { from?: Date; to?: Date } = {}
  if (from) {
    const d = read(from, false)
    if (!d) return { error: 'from must be a day (YYYY-MM-DD) or a moment (ISO 8601)' }
    out.from = d
  }
  if (to) {
    const d = read(to, true)
    if (!d) return { error: 'to must be a day (YYYY-MM-DD) or a moment (ISO 8601)' }
    out.to = d
  }
  if (out.from && out.to && out.from > out.to) return { error: 'from must come before to' }
  return out
}

/**
 * The tags of the last 7 days' reports, most used first, for autocomplete
 * (plan V3g, Oct 20, 2026). Autocomplete matched tags by turning every
 * report's tags into text and scanning the whole table (ILIKE '%q%') while
 * the caller waited: it took 5.4 s, past the database's 5-second limit, and
 * then returned no tags; and when it did answer it gave any tag of a matching
 * report, not tags that match. Now the list is read off the request path,
 * kept an hour and served up to a day old (empty until the first one is made).
 */
const TAG_LIST_SWR = { freshSeconds: 3_600, staleSeconds: 86_400, lockSeconds: 120 }
const TAG_LIST_SIZE = 3_000

export interface CountedTag { tag: string; n: number }

async function recentTags(): Promise<CountedTag[]> {
  return staleWhileRevalidate('search:tags:v1', TAG_LIST_SWR, async () => {
    const result = await longQuery(30, trx => trx.raw(
      `SELECT tag, count(*)::int AS n
         FROM signals, unnest(tags) AS tag
        WHERE created_at >= now() - interval '7 days'
        GROUP BY tag ORDER BY n DESC LIMIT ?`,
      [TAG_LIST_SIZE],
    )) as { rows?: Array<{ tag?: unknown; n?: unknown }> }
    return (result.rows ?? [])
      .filter((r): r is { tag: string; n: unknown } => typeof r.tag === 'string' && r.tag.length > 0 && r.tag.length <= 60)
      .map(r => ({ tag: r.tag, n: Number(r.n) || 0 }))
  }, async () => [])
}

/**
 * The search's "Tags" pills: tags that appear with the query's tag in the
 * last 7 days, most used first. Oct 21, 2026: counted over all time, a tag a
 * busy country's outlets put on every report ("nigeria") matched so many
 * reports that the count ran past the 5-second limit even through the tag
 * index (5.35 s, then no tags), and every "All" search, the page's default,
 * waited for it. The 7-day window keeps the count small, a 2-second limit of
 * its own keeps a slow count from holding the page (no tags then), and the
 * tags every news report carries are left out: "news", "rss", its severity
 * and its outlet's two-letter country code matched every result and told the
 * reader nothing ("#rss · 775" for "ukraine").
 */
export const RELATED_TAG_SECONDS = 2

export function relatedTagsQuery(q: string, limit: number): { sql: string; bindings: Array<string | number> } {
  return {
    sql: `SELECT tag, COUNT(*) AS count
            FROM signals, unnest(tags) AS tag
           WHERE tags @> ARRAY[?]::text[]
             AND created_at >= now() - interval '7 days'
             AND tag NOT IN ('news', 'rss', 'critical', 'high', 'medium', 'low', 'info')
             AND tag !~ '^[a-z]{2}$'
           GROUP BY tag
           ORDER BY count DESC
           LIMIT ?`,
    bindings: [q.trim().toLowerCase(), limit],
  }
}

/** Tags that start with the query first, then tags that contain it, each most used first */
export function matchTags(tags: CountedTag[], q: string, limit = 5): string[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  const starts: string[] = []
  const contains: string[] = []
  for (const { tag } of tags) {
    const t = tag.toLowerCase()
    if (t.startsWith(needle)) starts.push(tag)
    else if (contains.length < limit && t.includes(needle)) contains.push(tag)
    if (starts.length >= limit) break
  }
  return [...starts, ...contains].slice(0, limit)
}

/** Autocomplete's own wait for Meilisearch: type-ahead must answer quickly */
const AUTOCOMPLETE_MEILI_MS = 1_000

// ─── Query param schemas ──────────────────────────────────────────────────────


/** Adds lat/lng to signal results (in place) from their stored points; a failure leaves them without */
async function addSignalPoints(signals: Array<Record<string, unknown>> | undefined): Promise<void> {
  const ids = (signals ?? []).map(sig => String(sig.id ?? '')).filter(Boolean)
  if (ids.length === 0) return
  try {
    const rows = await db('signals')
      .select('id', db.raw('ST_Y(location::geometry) AS lat'), db.raw('ST_X(location::geometry) AS lng'))
      .whereIn('id', ids)
      .whereNotNull('location') as Array<{ id: unknown; lat: unknown; lng: unknown }>
    const byId = new Map(rows.map(r => [String(r.id), r]))
    for (const sig of signals ?? []) {
      const point = byId.get(String(sig.id))
      const lat = Number(point?.lat)
      const lng = Number(point?.lng)
      if (point && Number.isFinite(lat) && Number.isFinite(lng)) { sig.lat = lat; sig.lng = lng }
    }
  } catch { /* results without map links */ }
}

export const SearchQuerySchema = z.object({
  q:           z.string().trim().min(2, 'Query must be at least 2 characters').max(500),
  type:        z.enum(['all', 'signals', 'posts', 'users', 'tags']).default('all'),
  limit:       z.coerce.number().int().min(1).max(50).default(20),
  page:        z.coerce.number().int().min(0).default(0),
  category:    z.string().trim().max(200).optional(),
  severity:    z.string().trim().max(100).optional(),
  country:     z.string().trim().max(2).toUpperCase().optional(),
  from:        z.string().trim().max(30).optional(),
  to:          z.string().trim().max(30).optional(),
  source:      z.string().trim().max(200).optional(),
  language:    z.string().trim().max(10).optional(),
  sort:        z.enum(['newest', 'oldest', 'discussed', 'boosted']).default('newest'),
  reliability: z.coerce.number().min(0).max(100).optional(),
  tier:        z.enum(['FLASH', 'PRIORITY', 'ROUTINE']).optional(),
})

export const EntityQuerySchema = z.object({
  q:      z.string().trim().min(2, 'Query must be at least 2 characters').max(200),
  schema: z.string().trim().max(50).optional(),
  limit:  z.coerce.number().int().min(1).max(20).default(10),
})

export const AutocompleteQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
})

const SEARCH_CACHE_TTL = 60 // seconds — cache search results per unique query+filters

export { setupSearchIndexes, indexSignal, indexPost }

// ─── ROUTES ──────────────────────────────────────────────────────────────
export const registerSearchRoutes: FastifyPluginAsync = async (app) => {

  app.addHook('onRoute', (routeOptions) => {
    routeOptions.schema ??= {}
    routeOptions.schema.tags = routeOptions.schema.tags ?? ['search']
  })

  // ─── UNIFIED SEARCH ──────────────────────────────────────
  app.get('/', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const reqStart = Date.now()
    const parsed = SearchQuerySchema.safeParse(req.query)
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', parsed.error.errors[0]?.message ?? 'Invalid query parameters')
    }

    const {
      q: rawQ, type, limit, page,
      category, severity, country,
      from, to, source, language,
      sort, reliability, tier,
    } = parsed.data

    const q = sanitizeString(rawQ)
    const dates = searchDates(from, to)
    if ('error' in dates) return sendError(reply, 400, 'VALIDATION_ERROR', dates.error)

    const pageLimit  = limit
    const pageOffset = page * pageLimit

    // Cache-aside: stable key derived from all query parameters
    const cacheKey = `search:${q}:${type}:${page}:${pageLimit}:${category ?? ''}:${severity ?? ''}:${country ?? ''}:${from ?? ''}:${to ?? ''}:${source ?? ''}:${language ?? ''}:${sort}:${reliability ?? ''}:${tier ?? ''}`
    const cachedResult = await redis.get(cacheKey).catch(() => null)
    if (cachedResult) {
      const cacheLatency = Date.now() - reqStart
      recordSearchLatency(cacheLatency)
      void maybeLogPercentiles(req.log as Parameters<typeof maybeLogPercentiles>[0])
      return reply
        .header('X-Cache-Hit', 'true')
        .header('X-Search-Latency-Ms', String(cacheLatency))
        .send(JSON.parse(cachedResult))
    }

    const results: Record<string, unknown[]> = {}
    const facets: Record<string, unknown> = {}
    let partialResults = false
    // Which engine answered the reports, and how long Meilisearch said it took (headers, for V3g's check)
    let searchSource: 'meili' | 'postgres' | null = null
    let meiliMs: number | null = null

    // Build Meilisearch sort expression from sort param
    const signalSort = (() => {
      switch (sort) {
        case 'oldest':    return ['createdAt:asc']
        case 'discussed': return ['postCount:desc']
        case 'newest':
        default:          return ['createdAt:desc']
      }
    })()

    const postSort = (() => {
      switch (sort) {
        case 'oldest':    return ['createdAt:asc']
        case 'discussed': return ['replyCount:desc']
        case 'boosted':   return ['boostCount:desc']
        case 'newest':
        default:          return ['createdAt:desc']
      }
    })()

    const searchPromises: Promise<void>[] = []

    // ── Signals ──────────────────────────────────────────────
    if (type === 'all' || type === 'signals') {
      const filters: string[] = ['status = "verified"']

      if (category) {
        const cats = category.split(',').map(c => c.trim()).filter(Boolean)
        if (cats.length === 1)      filters.push(`category = "${cats[0]}"`)
        else if (cats.length > 1)   filters.push(`(${cats.map(c => `category = "${c}"`).join(' OR ')})`)
      }

      if (severity) {
        const sevs = severity.split(',').map(s => s.trim()).filter(Boolean)
        if (sevs.length === 1)     filters.push(`severity = "${sevs[0]}"`)
        else if (sevs.length > 1)  filters.push(`(${sevs.map(s => `severity = "${s}"`).join(' OR ')})`)
      }

      if (country)     filters.push(`countryCode = "${country.toUpperCase()}"`)
      if (language)    filters.push(`language = "${language}"`)

      if (dates.from) filters.push(`createdAt >= ${Math.floor(dates.from.getTime() / 1000)}`)
      if (dates.to)   filters.push(`createdAt <= ${Math.floor(dates.to.getTime() / 1000)}`)

      // Reliability: 0–100 input → 0.0–1.0 Meilisearch value
      if (reliability !== undefined) {
        const minRel = Math.min(1, Math.max(0, Number(reliability) / 100))
        filters.push(`reliabilityScore >= ${minRel}`)
      }

      if (tier) filters.push(`alertTier = "${tier}"`)

      // Postgres full-text search, when Meilisearch is slow or fails: its rows
      const signalsFts = (): Promise<unknown[]> =>
        db('signals')
          .whereRaw(
            `to_tsvector('english', coalesce(title,'') || ' ' || coalesce(summary,'')) @@ plainto_tsquery('english', ?)`,
            [q],
          )
          .where('status', 'verified')
          .modify(qb => {
            if (category) {
              const cats = category.split(',').map(c => c.trim()).filter(Boolean)
              qb.whereIn('category', cats)
            }
            if (severity) {
              const sevs = severity.split(',').map(s => s.trim()).filter(Boolean)
              qb.whereIn('severity', sevs)
            }
            if (country)  qb.where('country_code', country.toUpperCase())
            if (language) qb.where('language', language)
            if (dates.from) qb.where('created_at', '>=', dates.from)
            if (dates.to)   qb.where('created_at', '<=', dates.to)
            if (reliability !== undefined) {
              qb.where('reliability_score', '>=', Number(reliability) / 100)
            }
          })
          .select([
            'id', 'title', 'summary', 'category', 'severity', 'status',
            'reliability_score as reliabilityScore',
            'location_name as locationName',
            'country_code as countryCode',
            'tags', 'language',
            'view_count as viewCount',
            'created_at as createdAt',
          ])
          .orderBy(
            sort === 'oldest' ? 'created_at' : sort === 'discussed' ? 'post_count' : 'created_at',
            sort === 'oldest' ? 'asc' : 'desc',
          )
          .limit(type === 'all' ? 5 : pageLimit)
          .offset(type === 'all' ? 0 : pageOffset)
          .then(rows => rows as unknown[])
          .catch(() => [] as unknown[])

      searchPromises.push(
        firstAnswer(
          meili.index('signals').search(q, {
            limit:  type === 'all' ? 5 : pageLimit,
            offset: type === 'all' ? 0 : pageOffset,
            filter: filters.join(' AND '),
            sort:   signalSort,
            facets: type !== 'all' ? ['category', 'severity'] : undefined,
          }),
          signalsFts,
        ).then(answer => {
          if (answer.from === 'postgres') {
            // Meilisearch too slow or failing: Postgres's answer, without the counts
            partialResults = true
            searchSource = 'postgres'
            results.signals = answer.value
            return
          }
          const r = answer.value
          searchSource = 'meili'
          meiliMs = typeof r.processingTimeMs === 'number' ? r.processingTimeMs : null
          results.signals = r.hits
          if (r.facetDistribution) {
            facets.category = r.facetDistribution['category'] ?? {}
            facets.severity = r.facetDistribution['severity'] ?? {}
          }
        }).catch(() => { results.signals = [] }),
      )
    }

    // ── Posts ─────────────────────────────────────────────────
    if (type === 'all' || type === 'posts') {
      const postFilters: string[] = []
      if (language) postFilters.push(`language = "${language}"`)
      if (source)   postFilters.push(`sourceName = "${source}"`)

      searchPromises.push(
        meili.index('posts')
          .search(q, {
            limit:  type === 'all' ? 5 : pageLimit,
            offset: type === 'all' ? 0 : pageOffset,
            filter: postFilters.length > 0 ? postFilters.join(' AND ') : undefined,
            sort:   postSort,
          })
          .then(r => { results.posts = r.hits })
          .catch(() => { results.posts = [] })
      )
    }

    // ── Users ─────────────────────────────────────────────────
    if (type === 'all' || type === 'users') {
      searchPromises.push(
        meili.index('users')
          .search(q, {
            limit:  type === 'all' ? 3 : pageLimit,
            offset: type === 'all' ? 0 : pageOffset,
            sort:   ['followerCount:desc'],
          })
          .then(r => { results.users = r.hits })
          .catch(() => { results.users = [] })
      )
    }

    // ── Tags ──────────────────────────────────────────────────
    // Tags seen with the query's tag (relatedTagsQuery). tags @> uses
    // idx_signals_tags (GIN); "? = ANY(tags)" can't, so it read the whole
    // table and ran into the 5-second limit (found Oct 20, 2026).
    if (type === 'all' || type === 'tags') {
      const { sql, bindings } = relatedTagsQuery(q, type === 'all' ? 5 : pageLimit)
      searchPromises.push(
        longQuery(RELATED_TAG_SECONDS, trx => trx.raw(sql, bindings))
          .then(r => { results.tags = (r as { rows?: { tag: string; count: string }[] }).rows ?? [] })
          .catch(() => { results.tags = [] })
      )
    }

    await Promise.allSettled(searchPromises)

    // Each signal's point, for the result's "View on map" link: the search
    // index doesn't keep coordinates, so the link never showed
    await addSignalPoints(results.signals as Array<Record<string, unknown>> | undefined)

    const totalResults = Object.values(results).reduce((s, a) => s + a.length, 0)

    // ── Analytics (fire-and-forget) ───────────────────────────
    logSearchQuery({
      query:       q,
      searchType:  type,
      resultCount: totalResults,
      zeroResults: totalResults === 0,
    })

    const searchLatencyMs = Date.now() - reqStart

    // Record latency and periodically log percentiles
    recordSearchLatency(searchLatencyMs)
    void maybeLogPercentiles(req.log as Parameters<typeof maybeLogPercentiles>[0])

    const responseBody = {
      success: true,
      data: {
        query:   q,
        type,
        page:    Number(page),
        limit:   pageLimit,
        filters: { category, severity, country, from, to, source, language, sort, reliability, tier },
        results,
        facets,
        total:   totalResults,
        // Gate 3: surface partial flag when Meilisearch timed out and FTS was used
        ...(partialResults ? { partial: true, partial_reason: 'meilisearch_timeout' } : {}),
      },
    }

    // Cache the assembled response — skip caching partial/zero-result pages to
    // avoid polluting Redis with transient degraded states.
    if (totalResults > 0 && !partialResults) {
      redis.setex(cacheKey, SEARCH_CACHE_TTL, JSON.stringify(responseBody)).catch(() => {})
    }

    if (searchSource) reply.header('X-Search-Source', searchSource)
    if (meiliMs !== null) reply.header('X-Meili-Ms', String(meiliMs))
    return reply
      .header('X-Search-Latency-Ms', String(searchLatencyMs))
      .send(responseBody)
  })

  // ─── ENTITY / SANCTIONS SEARCH ───────────────────────────
  /**
   * GET /api/v1/search/entities?q=&schema=&limit=
   *
   * Searches 100+ global sanctions lists via OpenSanctions:
   *   OFAC SDN, EU FSF, UN Security Council, UK HMT, Interpol Red Notices,
   *   World Bank Debarment, FBI Most Wanted, and 90+ more.
   *
   * Schema filter values: Person | Company | Organization | Vessel | Aircraft
   * Rate-limited: 20 req/min per IP.
   */
  app.get('/entities', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: {
      tags:        ['search'],
      summary:     'Search sanctioned entities across 100+ global sanctions lists',
      querystring: {
        type: 'object',
        properties: {
          q:      { type: 'string',  description: 'Search query (name, alias, identifier)' },
          schema: { type: 'string',  description: 'Entity type: Person | Company | Organization | Vessel | Aircraft' },
          limit:  { type: 'integer', description: 'Max results (1–20, default 10)' },
        },
        required: ['q'],
      },
    },
  }, async (req, reply) => {
    const parsed = EntityQuerySchema.safeParse(req.query)
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', parsed.error.errors[0]?.message ?? 'Invalid query parameters')
    }

    const { q: rawQ, schema, limit } = parsed.data
    const q = sanitizeString(rawQ)

    try {
      const { entities, total } = await searchEntities(q, limit, schema)

      return reply.send({
        success: true,
        data: {
          query:    q,
          schema:   schema ?? null,
          limit,
          total,
          entities,
          source:   'opensanctions',
          datasets: 'default',
          note:     'Results from OpenSanctions — 100+ global sanctions and watchlists',
        },
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error'
      req.log.error({ err, q }, 'OpenSanctions entity search failed')
      return sendError(reply, 503, 'SERVICE_UNAVAILABLE', `Sanctions database temporarily unavailable: ${msg}`)
    }
  })

  // ─── AUTOCOMPLETE ─────────────────────────────────────────
  app.get('/autocomplete', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const parsed = AutocompleteQuerySchema.safeParse(req.query)
    if (!parsed.success) return reply.send({ success: true, data: [] })
    const q = sanitizeString(parsed.data.q, 200)
    if (q.length < 1) return reply.send({ success: true, data: [] })

    const [signals, users, tags] = await Promise.allSettled([
      withMeiliTimeout(meili.index('signals').search(q, {
        limit: 3,
        attributesToRetrieve: ['id', 'title', 'category'],
      }), AUTOCOMPLETE_MEILI_MS),
      withMeiliTimeout(meili.index('users').search(q, {
        limit: 3,
        attributesToRetrieve: ['id', 'handle', 'displayName', 'avatarUrl', 'verified'],
      }), AUTOCOMPLETE_MEILI_MS),
      recentTags(),
    ])

    return reply.send({
      success: true,
      data: {
        signals: signals.status === 'fulfilled' ? signals.value.result?.hits ?? [] : [],
        users:   users.status   === 'fulfilled' ? users.value.result?.hits ?? []   : [],
        tags:    tags.status    === 'fulfilled' ? matchTags(tags.value, q) : [],
      },
    })
  })

  // ─── SEMANTIC SEARCH ─────────────────────────────────────────────────────
  // GET /api/v1/search/semantic?q=...&limit=10&category=...
  //
  // Search by meaning: the question's in-house fingerprint against every
  // report's (lib/fingerprint-search.ts), then the matching rows from
  // PostgreSQL. Answers semantic: false while the model isn't available.
  app.get('/semantic', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const parsed = z.object({
      q:        z.string().trim().min(2, 'Query must be at least 2 characters').max(500),
      limit:    z.coerce.number().int().min(1).max(50).default(10),
      category: z.string().trim().max(200).optional(),
    }).safeParse(req.query)

    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', parsed.error.errors[0]?.message ?? 'Invalid query parameters')
    }

    const { q: rawQ, limit, category } = parsed.data
    const q = sanitizeString(rawQ)

    const matches = await searchByMeaning(q, { limit, category })
    if (matches === null) {
      return reply.send({
        success:  true,
        results:  [],
        semantic: false,
        partial:  true,
        message:  'Semantic search is starting up; try again in a few minutes',
      })
    }
    if (matches.length === 0) {
      return reply.send({ success: true, results: [], semantic: true, partial: false })
    }

    const ids = matches.map(m => m.id)
    const signals = await db('signals')
      .select(
        'id', 'title', 'summary', 'category', 'severity', 'status',
        'reliability_score', 'location_name', 'country_code', 'tags',
        'created_at', 'alert_tier',
      )
      .whereIn('id', ids)
      .catch(() => [] as Record<string, unknown>[])

    // In order of closeness in meaning
    const scoreMap = new Map(matches.map(m => [String(m.id), m.score]))
    const sorted = (signals as Record<string, unknown>[])
      .slice()
      .sort((a, b) => (scoreMap.get(String(b.id)) ?? 0) - (scoreMap.get(String(a.id)) ?? 0))

    return reply.send({
      success:  true,
      results:  sorted.map(s => ({
        id:              s.id,
        title:           s.title,
        summary:         s.summary,
        category:        s.category,
        severity:        s.severity,
        status:          s.status,
        reliabilityScore: scoreOf(s.reliability_score),
        locationName:    s.location_name,
        countryCode:     s.country_code,
        tags:            s.tags ?? [],
        createdAt:       s.created_at ? (s.created_at as Date).toISOString() : null,
        alertTier:       s.alert_tier,
        score:           scoreMap.get(String(s.id)) ?? 0,
      })),
      semantic: true,
      partial:  false,
    })
  })
}
