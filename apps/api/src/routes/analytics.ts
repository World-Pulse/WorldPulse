import type { FastifyPluginAsync } from 'fastify'
import https from 'node:https'
import { db } from '../db/postgres'
import { recentReportIds } from '../lib/entity-links'
import { redis } from '../db/redis'
import { authenticate } from '../middleware/auth'
import { loadEngine } from '../lib/engine-loader'
import { internalCallHeaders } from '../lib/internal-call'
import { rateLimitKey } from '../lib/rate-limit-options'
import { trendingEntityRows, KG_TYPE_FOR_API, type KgTrendingItem } from '../lib/trending-entities'
import { staleWhileRevalidate } from '../lib/swr-cache'
import { longQuery } from '../lib/long-query'
import { sendError } from '../lib/errors'

const THREAT_INDEX_TTL      = 120  // 2 min cache
const MARKETS_CACHE_TTL     = 300  // 5 min cache — respects Yahoo Finance rate limits
const ESCALATION_CACHE_TTL  = 300  // 5 min cache

// ─── ESCALATION INDEX HELPERS ─────────────────────────────────────────────
// Exported for unit-testing in escalation-index.test.ts

export type EscalationLevel = 'Critical' | 'High' | 'Elevated' | 'Moderate' | 'Calm'

export interface SeverityCounts {
  critical: number
  high:     number
  medium:   number
  low:      number
  info:     number
}

/**
 * Compute a 0-100 escalation score from signal counts.
 * volumeRatio  — ratio of current-window signal count vs previous same-length window (capped at 3)
 * severityCounts — breakdown by severity level in the current window
 */
export function computeEscalationScore(
  currentCount: number,
  previousCount: number,
  severityCounts: SeverityCounts,
): number {
  const total = currentCount
  if (total === 0) return 0

  // Volume score: ratio capped at 3x → maps to 0-40 points
  const safePrev     = previousCount > 0 ? previousCount : 1
  const volumeRatio  = Math.min(3, currentCount / safePrev)
  const volumePoints = (volumeRatio / 3) * 40

  // Severity score: weighted average → maps to 0-60 points
  const weighted =
    (severityCounts.critical ?? 0) * 4 +
    (severityCounts.high     ?? 0) * 3 +
    (severityCounts.medium   ?? 0) * 2 +
    (severityCounts.low      ?? 0) * 1
  const maxPossible  = total * 4
  const severityScore = maxPossible > 0 ? weighted / maxPossible : 0
  const severityPoints = severityScore * 60

  return Math.min(100, Math.max(0, Math.round(volumePoints + severityPoints)))
}

export function escalationLevel(score: number): EscalationLevel {
  if (score >= 80) return 'Critical'
  if (score >= 60) return 'High'
  if (score >= 40) return 'Elevated'
  if (score >= 20) return 'Moderate'
  return 'Calm'
}

export function escalationColor(level: EscalationLevel): string {
  const map: Record<EscalationLevel, string> = {
    Critical: '#ff3b5c',
    High:     '#ff6b35',
    Elevated: '#f5a623',
    Moderate: '#00d4ff',
    Calm:     '#00e676',
  }
  return map[level]
}

export function escalationTrend(
  currentScore: number,
  previousScore: number,
): 'rising' | 'stable' | 'falling' {
  if (currentScore > previousScore + 5) return 'rising'
  if (currentScore < previousScore - 5) return 'falling'
  return 'stable'
}

export function parseWindowHours(window: string): number {
  if (window === '48h') return 48
  if (window === '7d')  return 168
  return 24  // default: 24h
}

/** GET /signal-volume's count: its own time limit, kept 10 minutes and served up to a day while remade */
export const SIGNAL_VOLUME_QUERY_SECONDS = 30
export const SIGNAL_VOLUME_KEEP = { freshSeconds: 600, staleSeconds: 24 * 3_600, lockSeconds: 2 * SIGNAL_VOLUME_QUERY_SECONDS }

/** The last `days` UTC days, oldest first, each with its count from `rows` ({date, count}) or 0 */
export function dailyVolume(rows: Array<{ date: unknown; count: unknown }>, days: number, now = new Date()): Array<{ date: string; count: number }> {
  const dayMap = new Map<string, number>()
  for (const row of rows) {
    const dateStr = typeof row.date === 'string' ? row.date.slice(0, 10) : new Date(row.date as Date).toISOString().slice(0, 10)
    dayMap.set(dateStr, Number(row.count))
  }
  const volume: Array<{ date: string; count: number }> = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now)
    d.setUTCDate(d.getUTCDate() - i)
    const key = d.toISOString().slice(0, 10)
    volume.push({ date: key, count: dayMap.get(key) ?? 0 })
  }
  return volume
}

// Market instruments tracked — core set (sidebar widget)
const MARKET_TICKERS = [
  { symbol: '^VIX',    name: 'VIX',    type: 'volatility' },
  { symbol: '^GSPC',   name: 'S&P 500', type: 'equity'    },
  { symbol: '^IXIC',   name: 'NASDAQ',  type: 'equity'    },
  { symbol: '^FTSE',   name: 'FTSE 100', type: 'equity'   },
  { symbol: '^N225',   name: 'Nikkei',  type: 'equity'    },
  { symbol: 'BTC-USD', name: 'BTC',     type: 'crypto'    },
  { symbol: 'GC=F',    name: 'Gold',    type: 'commodity' },
  { symbol: 'CL=F',    name: 'WTI Oil', type: 'commodity' },
  { symbol: 'EURUSD=X', name: 'EUR/USD', type: 'fx'       },
]

// Extended set — additional instruments for the /finance page
const EXTENDED_TICKERS = [
  { symbol: '^DJI',     name: 'Dow Jones',  type: 'equity'    },
  { symbol: '^RUT',     name: 'Russell 2K',  type: 'equity'    },
  { symbol: '^STOXX50E', name: 'Euro Stoxx', type: 'equity'   },
  { symbol: '^HSI',     name: 'Hang Seng',  type: 'equity'    },
  { symbol: 'ETH-USD',  name: 'ETH',        type: 'crypto'    },
  { symbol: 'SOL-USD',  name: 'SOL',        type: 'crypto'    },
  { symbol: 'SI=F',     name: 'Silver',     type: 'commodity' },
  { symbol: 'NG=F',     name: 'Nat Gas',    type: 'commodity' },
  { symbol: 'HG=F',     name: 'Copper',     type: 'commodity' },
  { symbol: 'GBPUSD=X', name: 'GBP/USD',   type: 'fx'        },
  { symbol: 'JPY=X',    name: 'USD/JPY',   type: 'fx'         },
  { symbol: '^TNX',     name: '10Y Yield',  type: 'bond'      },
  { symbol: 'DX-Y.NYB', name: 'DXY',       type: 'fx'         },
]

function fetchYahooQuote(symbol: string): Promise<{ price: number; changePercent: number; prevClose: number } | null> {
  return new Promise(resolve => {
    const encoded = encodeURIComponent(symbol)
    const opts = {
      hostname: 'query1.finance.yahoo.com',
      path:     `/v8/finance/chart/${encoded}?interval=1d&range=1d`,
      headers:  { 'User-Agent': 'Mozilla/5.0 WorldPulse/1.0' },
      timeout:  5000,
    }
    const req = https.get(opts, res => {
      let body = ''
      res.on('data', (chunk: Buffer) => { body += chunk.toString() })
      res.on('end', () => {
        try {
          const json = JSON.parse(body)
          const meta = json?.chart?.result?.[0]?.meta
          if (!meta) return resolve(null)
          const price   = meta.regularMarketPrice ?? meta.previousClose
          const prev    = meta.chartPreviousClose ?? meta.previousClose ?? meta.regularMarketPrice
          const change  = prev && price ? ((price - prev) / prev) * 100 : 0
          resolve({ price: Number(price.toFixed(4)), changePercent: Number(change.toFixed(2)), prevClose: Number(prev?.toFixed(4) ?? 0) })
        } catch { resolve(null) }
      })
    })
    req.on('error', () => resolve(null))
    req.on('timeout', () => { req.destroy(); resolve(null) })
  })
}

export const registerAnalyticsRoutes: FastifyPluginAsync = async (app) => {

  app.addHook('onRoute', (routeOptions) => {
    routeOptions.schema ??= {}
    routeOptions.schema.tags = routeOptions.schema.tags ?? ['analytics']
  })

  // ─── GLOBAL THREAT INDEX ─────────────────────────────────
  // GET /api/v1/analytics/threat-index
  // Computes live global threat level from recent signal severity distribution.
  app.get('/threat-index', {
    schema: {
      summary: 'Global Threat Index',
      description: 'Live composite threat level based on recent signal severity distribution',
      querystring: {
        type: 'object',
        properties: {
          window: { type: 'string', enum: ['1h', '6h', '24h'], default: '6h' },
        },
      },
    },
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { window = '6h' } = req.query as { window?: string }
    const cacheKey = `analytics:threat-index:${window}`
    const cached = await redis.get(cacheKey).catch(() => null)
    if (cached) return reply.header('X-Cache-Hit', 'true').send(JSON.parse(cached))

    const hours = window === '1h' ? 1 : window === '24h' ? 24 : 6
    const since = new Date(Date.now() - hours * 3600 * 1000).toISOString()

    const rows = await db('signals')
      .where('status', 'verified')
      .where('created_at', '>=', since)
      .select('severity')
      .count('* as count')
      .groupBy('severity')

    const counts: Record<string, number> = {}
    let total = 0
    for (const r of rows as Array<{ severity: string; count: string }>) {
      counts[r.severity] = Number(r.count)
      total += Number(r.count)
    }

    if (total === 0) {
      const empty = { level: 1, label: 'Minimal', description: 'No recent verified signals', color: '#00e676', total_signals: 0, window, distribution: {}, generated_at: new Date().toISOString() }
      await redis.setex(cacheKey, THREAT_INDEX_TTL, JSON.stringify(empty)).catch(() => {})
      return reply.send(empty)
    }

    // Weighted score: critical×5 + high×3 + medium×1.5 + low×0.5
    const weighted =
      (counts.critical ?? 0) * 5 +
      (counts.high     ?? 0) * 3 +
      (counts.medium   ?? 0) * 1.5 +
      (counts.low      ?? 0) * 0.5 +
      (counts.info     ?? 0) * 0.1

    // Normalise to a 1–5 threat level
    // Anchor: 100 weighted score = level 5, 0 = level 1
    const maxExpected = total * 5  // if all signals were critical
    const ratio = weighted / maxExpected
    const rawLevel = 1 + ratio * 4  // 1.0 – 5.0
    const level = Math.min(5, Math.max(1, Math.round(rawLevel)))

    const LEVEL_META: Record<number, { label: string; color: string; description: string }> = {
      1: { label: 'Minimal',  color: '#00e676', description: 'Low global activity — no significant emerging threats' },
      2: { label: 'Elevated', color: '#ffd700', description: 'Moderate signal activity — some elevated events detected' },
      3: { label: 'High',     color: '#f5a623', description: 'Elevated global threat — multiple high-severity events active' },
      4: { label: 'Severe',   color: '#ff6b35', description: 'Severe threat environment — critical events detected in multiple regions' },
      5: { label: 'Critical', color: '#ff3b5c', description: 'Critical global situation — multiple ongoing critical-severity events' },
    }

    const meta = LEVEL_META[level]!
    const result = {
      level,
      label:       meta.label,
      description: meta.description,
      color:       meta.color,
      total_signals: total,
      window,
      distribution: {
        critical: counts.critical ?? 0,
        high:     counts.high     ?? 0,
        medium:   counts.medium   ?? 0,
        low:      counts.low      ?? 0,
        info:     counts.info     ?? 0,
      },
      weighted_score:    Math.round(weighted),
      generated_at: new Date().toISOString(),
    }

    await redis.setex(cacheKey, THREAT_INDEX_TTL, JSON.stringify(result)).catch(() => {})
    return reply.send(result)
  })

  // ─── MARKET TICKER ────────────────────────────────────────
  // GET /api/v1/analytics/markets
  // Returns live prices for key market indicators (equities, crypto, commodities, FX).
  app.get('/markets', {
    schema: {
      summary: 'Market Ticker',
      description: 'Live prices for VIX, S&P 500, NASDAQ, FTSE 100, Nikkei, Bitcoin, Gold, WTI Oil, EUR/USD from Yahoo Finance',
    },
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const extended = (req.query as Record<string, string>).extended === 'true'
    const cacheKey = extended ? 'analytics:markets:extended' : 'analytics:markets'
    const cached = await redis.get(cacheKey).catch(() => null)
    if (cached) return reply.header('X-Cache-Hit', 'true').send(JSON.parse(cached))

    const instruments = extended ? [...MARKET_TICKERS, ...EXTENDED_TICKERS] : MARKET_TICKERS

    // Fetch all quotes in parallel — tolerate partial failures
    const results = await Promise.allSettled(
      instruments.map(async t => {
        const quote = await fetchYahooQuote(t.symbol)
        return { ...t, ...(quote ?? { price: null, changePercent: null, prevClose: null }) }
      })
    )

    const tickers = results.map((r, i) => {
      if (r.status === 'fulfilled') return r.value
      return { ...instruments[i]!, price: null, changePercent: null, prevClose: null }
    })

    const result = { tickers, generated_at: new Date().toISOString() }
    await redis.setex(cacheKey, MARKETS_CACHE_TTL, JSON.stringify(result)).catch(() => {})
    return reply.send(result)
  })

  // ─── GDELT ESCALATION INDEX ──────────────────────────────
  // GET /api/v1/analytics/escalation-index
  // Computes a 0-100 conflict escalation score from GDELT/conflict signals.
  // Directly counters WorldMonitor's GDELT tone/volume timeline feature (PR Mar 22 2026).
  app.get('/escalation-index', {
    schema: {
      summary: 'GDELT Escalation Index',
      description: 'Composite 0-100 conflict escalation score derived from GDELT/conflict signal volume and severity trends',
      querystring: {
        type: 'object',
        properties: {
          window: { type: 'string', enum: ['24h', '48h', '7d'], default: '24h' },
        },
      },
    },
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { window: rawWindow = '24h' } = req.query as { window?: string }
    // Validate and normalise window param
    const windowParam = (['24h', '48h', '7d'] as const).includes(rawWindow as '24h' | '48h' | '7d')
      ? (rawWindow as '24h' | '48h' | '7d')
      : '24h'

    // Kept and remade in the background with 30 seconds for its counts (Nov 22, 2026: the home page's escalation
    // score answered 500 when its counts went past the pool's 5 s on the busy server)
    try {
      return reply.send(await staleWhileRevalidate(`analytics:escalation:v2:${windowParam}`, { freshSeconds: ESCALATION_CACHE_TTL, staleSeconds: 6 * 3_600, lockSeconds: 60 }, () => escalationIndex(windowParam)))
    } catch {
      return sendError(reply, 503, 'SERVICE_UNAVAILABLE', 'The escalation index could not be worked out just now; try again in a minute')
    }
  })

  /** The 0-100 escalation score of one window, from conflict and GDELT reports */
  async function escalationIndex(windowParam: '24h' | '48h' | '7d') {
    const hours = parseWindowHours(windowParam)
    const nowMs = Date.now()
    const windowStart  = new Date(nowMs - hours * 3600 * 1000).toISOString()
    const prevStart    = new Date(nowMs - hours * 2 * 3600 * 1000).toISOString()

    // Query current window: conflict/gdelt signals with severity breakdown
    const [currentRows, prevCountRows, topRegionRows, prevScoreRows] = await longQuery(30, trx => Promise.all([
      // Current window: severity breakdown
      trx('signals')
        .where('created_at', '>=', windowStart)
        .where(builder => {
          builder
            .where('category', 'conflict')
            .orWhereRaw("tags @> ARRAY['gdelt']::text[]")
        })
        .select('severity')
        .count('* as count')
        .groupBy('severity') as Promise<Array<{ severity: string; count: string }>>,

      // Previous same-length window: total count only
      trx('signals')
        .where('created_at', '>=', prevStart)
        .where('created_at', '<', windowStart)
        .where(builder => {
          builder
            .where('category', 'conflict')
            .orWhereRaw("tags @> ARRAY['gdelt']::text[]")
        })
        .count('* as count')
        .first() as Promise<{ count: string } | undefined>,

      // Top regions by signal count in current window
      trx('signals')
        .where('created_at', '>=', windowStart)
        .whereNotNull('location_name')
        .where(builder => {
          builder
            .where('category', 'conflict')
            .orWhereRaw("tags @> ARRAY['gdelt']::text[]")
        })
        .select('location_name')
        .count('* as count')
        .groupBy('location_name')
        .orderByRaw('count DESC')
        .limit(5) as unknown as Promise<Array<{ location_name: string; count: string }>>,

      // Previous 6h window for trend comparison (always 6h lookback)
      trx('signals')
        .where('created_at', '>=', new Date(nowMs - 12 * 3600 * 1000).toISOString())
        .where('created_at', '<', new Date(nowMs - 6 * 3600 * 1000).toISOString())
        .where(builder => {
          builder
            .where('category', 'conflict')
            .orWhereRaw("tags @> ARRAY['gdelt']::text[]")
        })
        .select('severity')
        .count('* as count')
        .groupBy('severity') as Promise<Array<{ severity: string; count: string }>>,
    ]))

    // Assemble severity counts for current window
    const severityCounts: SeverityCounts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
    let currentTotal = 0
    for (const r of currentRows) {
      const sev = r.severity as keyof SeverityCounts
      if (sev in severityCounts) severityCounts[sev] = Number(r.count)
      currentTotal += Number(r.count)
    }

    const previousTotal = Number((prevCountRows as { count: string } | undefined)?.count ?? 0)

    // Compute current score
    const score = computeEscalationScore(currentTotal, previousTotal, severityCounts)
    const level = escalationLevel(score)
    const color = escalationColor(level)

    // Compute previous 6h score for trend
    const prev6hCounts: SeverityCounts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
    let prev6hTotal = 0
    for (const r of prevScoreRows) {
      const sev = r.severity as keyof SeverityCounts
      if (sev in prev6hCounts) prev6hCounts[sev] = Number(r.count)
      prev6hTotal += Number(r.count)
    }
    // Prev6h score: use half the previous total as "previous" for that 6h window
    const prev6hScore = computeEscalationScore(prev6hTotal, Math.floor(prev6hTotal / 2), prev6hCounts)
    const trend = escalationTrend(score, prev6hScore)

    const top_regions = topRegionRows
      .map(r => ({ name: r.location_name, count: Number(r.count) }))

    // Enrich with statistical baseline context when available
    let baseline_context: {
      avg_30d: number
      stddev_30d: number
      z_score: number
      statistically_significant: boolean
    } | null = null

    try {
      // the hosted build's engine keeps the 30-day baselines (none in the open-source edition)
      const engine = await loadEngine()
      const stats = engine ? await engine.baselineStats('conflict', 'global', 'all') : null
      if (stats) {
        baseline_context = {
          avg_30d: stats.avg_30d,
          stddev_30d: stats.stddev_30d,
          z_score: stats.z_score_30d,
          statistically_significant: Math.abs(stats.z_score_30d) >= 2.0,
        }
      }
    } catch { /* baselines not yet available — skip */ }

    const result = {
      score,
      level,
      level_color:    color,
      trend,
      window:         windowParam,
      current_count:  currentTotal,
      previous_count: previousTotal,
      severity_breakdown: severityCounts,
      top_regions,
      baseline_context,
      generated_at: new Date().toISOString(),
    }
    return result
  }

  // ─── PERSONAL ANALYTICS ──────────────────────────────────
  // GET /api/v1/analytics/me
  app.get('/me', { preHandler: [authenticate] }, async (req, reply) => {
    const userId = req.user!.id

    const [
      postStats,
      signalStats,
      followStats,
      postsByDay,
      topPosts,
    ] = await Promise.all([
      // Total posts, total likes/boosts/replies received
      db('posts as p')
        .where('p.author_id', userId)
        .whereNull('p.deleted_at')
        .select(
          db.raw('COUNT(*) as total_posts'),
          db.raw('COALESCE(SUM(p.like_count), 0) as total_likes_received'),
          db.raw('COALESCE(SUM(p.boost_count), 0) as total_boosts_received'),
          db.raw('COALESCE(SUM(p.reply_count), 0) as total_replies_received'),
          db.raw('COALESCE(SUM(p.view_count), 0) as total_views'),
        )
        .first(),

      // Signal contributions
      db.raw(`
        SELECT
          COUNT(DISTINCT vl.signal_id) FILTER (
            WHERE EXISTS (SELECT 1 FROM signals s WHERE s.id = vl.signal_id AND s.id IN (
              SELECT signal_id FROM posts WHERE author_id = ? AND signal_id IS NOT NULL
            ))
          ) as signals_submitted,
          COUNT(DISTINCT vl.signal_id) FILTER (
            WHERE vl.actor_id = ? AND vl.result = 'confirmed'
          ) as signals_verified
        FROM verification_log vl
        WHERE vl.actor_id = ?
      `, [userId, userId, userId]).then(r => r.rows[0]),

      // Follow counts from users table
      db('users')
        .where('id', userId)
        .select('follower_count', 'following_count', 'signal_count')
        .first(),

      // Posts per day for last 30 days
      db.raw(`
        SELECT
          DATE_TRUNC('day', created_at AT TIME ZONE 'UTC') as day,
          COUNT(*) as count
        FROM posts
        WHERE author_id = ?
          AND deleted_at IS NULL
          AND created_at >= NOW() - INTERVAL '30 days'
        GROUP BY day
        ORDER BY day ASC
      `, [userId]).then(r => r.rows),

      // Top 5 posts by engagement (likes + boosts + replies)
      db('posts as p')
        .where('p.author_id', userId)
        .whereNull('p.deleted_at')
        .whereNull('p.parent_id')
        .select([
          'p.id',
          'p.content',
          'p.post_type',
          'p.like_count',
          'p.boost_count',
          'p.reply_count',
          'p.view_count',
          'p.created_at',
          db.raw('(p.like_count + p.boost_count + p.reply_count) as engagement_total'),
        ])
        .orderByRaw('(p.like_count + p.boost_count + p.reply_count) DESC')
        .limit(5),
    ])

    // Build posts-per-day map filling in zeroes for missing days
    const dayMap = new Map<string, number>()
    for (const row of postsByDay as Array<{ day: Date; count: string }>) {
      dayMap.set(row.day.toISOString().slice(0, 10), Number(row.count))
    }
    const postsPerDay: Array<{ date: string; count: number }> = []
    for (let i = 29; i >= 0; i--) {
      const d = new Date()
      d.setUTCDate(d.getUTCDate() - i)
      const key = d.toISOString().slice(0, 10)
      postsPerDay.push({ date: key, count: dayMap.get(key) ?? 0 })
    }

    const ps = postStats as Record<string, string>
    const ss = signalStats as Record<string, string>
    const fs = followStats as Record<string, number>

    const totalLikes    = Number(ps?.total_likes_received ?? 0)
    const totalBoosts   = Number(ps?.total_boosts_received ?? 0)
    const totalViews    = Number(ps?.total_views ?? 0)
    const engagementRate = totalViews > 0
      ? ((totalLikes + totalBoosts) / totalViews)
      : 0

    const signalsSubmitted = Number(ss?.signals_submitted ?? 0)
    const signalsVerified  = Number(ss?.signals_verified  ?? 0)
    const verificationRate = signalsSubmitted > 0
      ? (signalsVerified / signalsSubmitted)
      : 0

    return reply.send({
      success: true,
      data: {
        overview: {
          totalPosts:           Number(ps?.total_posts ?? 0),
          totalLikesReceived:   totalLikes,
          totalBoostsReceived:  totalBoosts,
          totalRepliesReceived: Number(ps?.total_replies_received ?? 0),
          totalViews,
          followerCount:        Number(fs?.follower_count  ?? 0),
          followingCount:       Number(fs?.following_count ?? 0),
          signalCount:          Number(fs?.signal_count    ?? 0),
          engagementRate:       parseFloat(engagementRate.toFixed(4)),
        },
        signals: {
          submitted:        signalsSubmitted,
          verified:         signalsVerified,
          verificationRate: parseFloat(verificationRate.toFixed(4)),
        },
        postsPerDay,
        topPosts: (topPosts as Array<{
          id: string
          content: string
          post_type: string
          like_count: number
          boost_count: number
          reply_count: number
          view_count: number
          created_at: Date
          engagement_total: number
        }>).map(p => ({
          id:              p.id,
          content:         p.content.slice(0, 200),
          postType:        p.post_type,
          likeCount:       Number(p.like_count),
          boostCount:      Number(p.boost_count),
          replyCount:      Number(p.reply_count),
          viewCount:       Number(p.view_count),
          engagementTotal: Number(p.engagement_total),
          createdAt:       p.created_at.toISOString(),
        })),
      },
    })
  })

  // ─── TRENDING ENTITIES ────────────────────────────────────────────────────
  // GET /api/v1/analytics/trending-entities
  // Extracts the most-mentioned entities (countries, orgs, topics) from
  // recent signal titles + tags and returns frequency + severity breakdown.
  // Competitive with GDELT entity tracking and WorldMonitor geopolitical intel.
  app.get('/trending-entities', {
    schema: {
      summary: 'Trending entities across recent signals',
      description: 'Top entities (countries, organisations, topics, actors) extracted from signal titles and tags within the chosen time window, ranked by frequency with severity breakdown.',
      querystring: {
        type: 'object',
        properties: {
          window: { type: 'string', enum: ['1h', '6h', '24h', '48h', '7d'], default: '24h' },
          limit:  { type: 'integer', minimum: 5, maximum: 50, default: 20 },
          type:   { type: 'string', enum: ['all', 'country', 'org', 'topic', 'actor'], default: 'all' },
        },
      },
    },
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { window = '24h', limit = 20, type = 'all' } = req.query as {
      window?: string
      limit?:  number
      type?:   string
    }
    const safeLimit = Math.min(50, Math.max(5, Number(limit)))

    const cacheKey = `analytics:trending-entities:${window}:${safeLimit}:${type}`
    const cached = await redis.get(cacheKey).catch(() => null)
    if (cached) return reply.header('X-Cache-Hit', 'true').send(JSON.parse(cached))

    const hours =
      window === '1h'  ? 1  :
      window === '6h'  ? 6  :
      window === '48h' ? 48 :
      window === '7d'  ? 168 :
      24

    const since = new Date(Date.now() - hours * 3600_000)

    // ═══════════════════════════════════════════════════════════════════════════
    // STRATEGY: Knowledge Graph first, tag-based fallback
    //
    // The entity_nodes table is populated by the scraper pipeline's NER engine
    // (rule-based for all signals, LLM for high/critical). When it has enough
    // data, we query it directly — this gives real named entities (people, orgs,
    // locations) rather than raw tags. If the table is empty or too sparse, we
    // fall back to the blocklisted tag-counting approach.
    // ═══════════════════════════════════════════════════════════════════════════

    // Map entity_nodes.type → API entity type for frontend compatibility
    const KG_TYPE_MAP: Record<string, string> = {
      person:        'actor',
      organisation:  'org',
      location:      'country',
      event:         'topic',
      weapon_system: 'topic',
      legislation:   'topic',
      commodity:     'topic',
      technology:    'topic',
    }

    let useKnowledgeGraph = false
    try {
      const [{ count: kgCount }] = await db('entity_nodes')
        .where('last_seen', '>=', since)
        .count('* as count')
      useKnowledgeGraph = Number(kgCount) >= 10
    } catch {
      // entity_nodes table may not exist yet — fall through to tag-based
    }

    if (useKnowledgeGraph) {
      // ── Knowledge Graph path ──────────────────────────────────────────────
      // The entities named in the most reports inside the window, counted in
      // the window: GET /knowledge-graph/trending, kept in Redis and remade in
      // the background (lib/trending-entities.ts). Until Oct 20, 2026 this
      // listed the entities seen in the window by their all-time count, so the
      // home page's "24h" box showed UN with 7,212 while about 8,100 reports
      // came in that day.
      const kgType = KG_TYPE_FOR_API[type]
      let trending: KgTrendingItem[] = []
      try {
        const res = await app.inject({
          method: 'GET',
          url: `/api/v1/knowledge-graph/trending?window_hours=${hours}&limit=${Math.min(100, safeLimit * 3)}&lean=1${kgType ? `&type=${kgType}` : ''}`,
          headers: internalCallHeaders(rateLimitKey(req)),
        })
        if (res.statusCode === 200) trending = (res.json() as { trending?: KgTrendingItem[] }).trending ?? []
      } catch { /* the tag-based count below */ }

      const wanted = trendingEntityRows(trending, type, safeLimit)
      if (wanted.length > 0) {
        // Severity, categories and countries from each entity's newest reports in the window
        // (each entity's newest 50 in the window, from the links table: lib/entity-links.ts, Dec 2, 2026; the last 50
        // of the old list were the 50 highest ids, the list being kept in id order)
        const idsOf = await recentReportIds(db, wanted.map(w => w.id), 50, since)
        const allSignalIds = new Set<string>()
        for (const sids of idsOf.values()) for (const sid of sids) allSignalIds.add(sid)
        const signalMeta = new Map<string, { severity: string; category: string; country_code: string | null }>()
        if (allSignalIds.size > 0) {
          const metaRows = await db('signals')
            .select('id', 'severity', 'category', 'country_code')
            .whereIn('id', [...allSignalIds].slice(0, 500))
            .where('created_at', '>=', since)
          for (const m of metaRows) {
            signalMeta.set(String(m.id), {
              severity:     String(m.severity || 'info'),
              category:     String(m.category || ''),
              country_code: m.country_code ? String(m.country_code) : null,
            })
          }
        }

        const topEntities = wanted.map(w => {
          const severity = { critical: 0, high: 0, medium: 0, low: 0, info: 0 }
          const categories: Record<string, number> = {}
          const countries: Record<string, number> = {}
          for (const sid of idsOf.get(w.id) ?? []) {
            const meta = signalMeta.get(sid)
            if (!meta) continue
            const sev = meta.severity as keyof typeof severity
            if (sev in severity) severity[sev]++
            if (meta.category) categories[meta.category] = (categories[meta.category] ?? 0) + 1
            if (meta.country_code) countries[meta.country_code] = (countries[meta.country_code] ?? 0) + 1
          }
          return {
            entity:     w.name,
            type:       KG_TYPE_MAP[w.kgType] || 'topic',
            count:      w.count,
            severity,
            source:     'knowledge_graph',
            top_categories: Object.entries(categories)
              .sort(([, a], [, b]) => b - a)
              .slice(0, 3)
              .map(([name, count]) => ({ name, count })),
            top_countries: Object.entries(countries)
              .sort(([, a], [, b]) => b - a)
              .slice(0, 5)
              .map(([code, count]) => ({ code, count })),
          }
        })

        // Count total signals analyzed for this window (same query the fallback uses)
        const [{ count: totalSignalsInWindow }] = await db('signals')
          .where('created_at', '>=', since)
          .whereIn('status', ['verified', 'pending'])
          .count('* as count')

        const result = {
          success:     true,
          window,
          source:      'knowledge_graph',
          total_signals_analyzed:   Number(totalSignalsInWindow),
          total_entities_in_window: trending.length,
          unique_entities:          topEntities.length,
          entities:                 topEntities,
          generated_at:             new Date().toISOString(),
        }

        await redis.setex(cacheKey, 300, JSON.stringify(result)).catch(() => {})
        return reply.send(result)
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // FALLBACK: Tag-based entity extraction with system tag blocklist
    // Used when the knowledge graph hasn't accumulated enough data yet.
    // ═══════════════════════════════════════════════════════════════════════════

    const rows = await db('signals')
      .select('title', 'severity', 'country_code', 'tags', 'category')
      .where('created_at', '>=', since)
      .whereIn('status', ['verified', 'pending'])
      .orderBy('created_at', 'desc')
      .limit(2000)

    interface EntityBucket {
      entity:    string
      type:      'country' | 'org' | 'topic' | 'actor'
      count:     number
      severity:  { critical: number; high: number; medium: number; low: number; info: number }
      categories: Record<string, number>
      countries:  Record<string, number>
    }

    const entityMap = new Map<string, EntityBucket>()

    function bump(
      raw:      string,
      eType:    EntityBucket['type'],
      severity: string,
      category: string | null,
      country:  string | null,
    ): void {
      const key = raw.toLowerCase().trim()
      if (key.length < 2) return
      if (!entityMap.has(key)) {
        entityMap.set(key, {
          entity:     raw.trim(),
          type:       eType,
          count:      0,
          severity:   { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
          categories: {},
          countries:  {},
        })
      }
      const b = entityMap.get(key)!
      b.count++
      const sev = (severity ?? 'info') as keyof EntityBucket['severity']
      if (sev in b.severity) b.severity[sev]++
      if (category) b.categories[category] = (b.categories[category] ?? 0) + 1
      if (country)  b.countries[country]   = (b.countries[country]  ?? 0) + 1
    }

    // ── System tag blocklist ─────────────────────────────────────────────────
    const SYSTEM_TAG_BLOCKLIST = new Set([
      'osint', 'rss', 'news', 'gdelt', 'firms', 'acled', 'iaea', 'usgs',
      'safecast', 'reliefweb', 'noaa', 'nws', 'otx', 'ofac', 'who', 'unhcr',
      'interpol', 'cisa', 'celestrak', 'gpsjam', 'adsb', 'ais', 'comtrade',
      'alienvault', 'gvp', 'asn', 'viirs', 'nasa', 'copernicus', 'cems',
      'critical', 'high', 'medium', 'low', 'info',
      'conflict', 'climate', 'economy', 'technology', 'health', 'elections',
      'culture', 'humanitarian', 'science', 'security', 'breaking',
      'geopolitics', 'politics',
      'trade', 'market', 'alert', 'warning', 'outage', 'fire',
      'weather', 'seismic', 'earthquake', 'tsunami', 'volcanic', 'volcano',
      'nuclear', 'radiation', 'power', 'internet', 'connectivity',
      'aviation', 'incidents', 'maritime', 'distress', 'displacement',
      'refugee', 'disease-outbreak', 'public-health', 'environmental',
      'cybersecurity', 'threat', 'sanctions', 'law-enforcement', 'red-notice',
      'satellite', 'space', 'spaceweather', 'geomagnetic', 'gps', 'jamming',
      'electronic-warfare', 'infrastructure', 'patent', 'patent-intel',
      'travel-advisory', 'us-state-department',
      'en',
    ])

    const SYSTEM_TAG_PATTERNS: RegExp[] = [
      /^cameo-\d+$/,
      /^level-[1-4]$/,
      /^squawk-\d+$/,
      /^status-\d+$/,
      /^hs-\d+$/,
      /^[a-z]{2}$/,
      /^[a-z]+-[a-z]+-[a-z]+(-[a-z]+)*-rss$/,
    ]

    const COUNTRY_PATTERNS: Array<[RegExp, string]> = [
      [/\brussia\b|\brussian\b/i,          'Russia'      ],
      [/\bukraine\b|\bukrainian\b/i,        'Ukraine'     ],
      [/\bchina\b|\bchinese\b/i,            'China'       ],
      [/\bunited states\b|\busa\b|\bus\b/i, 'United States'],
      [/\bisrael\b|\bisraeli\b/i,           'Israel'      ],
      [/\biran\b|\biranian\b/i,             'Iran'        ],
      [/\bnorth korea\b/i,                  'North Korea' ],
      [/\bsouth korea\b/i,                  'South Korea' ],
      [/\bgaza\b/i,                         'Gaza'        ],
      [/\bwashington\b/i,                   'United States'],
      [/\bbeijing\b/i,                      'China'       ],
      [/\bkremlin\b|\bmoscow\b/i,           'Russia'      ],
      [/\bkyiv\b|\bkiev\b/i,               'Ukraine'      ],
      [/\btehran\b/i,                       'Iran'        ],
      [/\bpyongyang\b/i,                    'North Korea' ],
      [/\bindian?\b/i,                      'India'       ],
      [/\bpakistan\b|\bpakistani\b/i,       'Pakistan'    ],
      [/\bsyria\b|\bsyrian\b/i,             'Syria'       ],
      [/\bifran\b|\bafghan\b/i,             'Afghanistan' ],
      [/\bturkey\b|\bturkish\b/i,           'Turkey'      ],
      [/\bsaudi\b/i,                        'Saudi Arabia'],
      [/\bmyanmar\b|\bburma\b/i,            'Myanmar'     ],
    ]

    const ORG_PATTERNS: Array<[RegExp, string]> = [
      [/\bnato\b/i,      'NATO'   ],
      [/\bun\b|\bunited nations\b/i, 'UN'],
      [/\bwho\b|\bworld health org\b/i, 'WHO'],
      [/\bimf\b/i,       'IMF'    ],
      [/\bworld bank\b/i,'World Bank'],
      [/\bfbi\b/i,       'FBI'    ],
      [/\bcia\b/i,       'CIA'    ],
      [/\bopec\b/i,      'OPEC'   ],
      [/\bwto\b/i,       'WTO'    ],
      [/\bcdc\b/i,       'CDC'    ],
      [/\bfda\b/i,       'FDA'    ],
      [/\bgoogle\b/i,    'Google' ],
      [/\bmeta\b/i,      'Meta'   ],
      [/\bapple\b/i,     'Apple'  ],
      [/\bmicrosoft\b/i, 'Microsoft'],
      [/\bopenai\b/i,    'OpenAI' ],
      [/\banth?ropic\b/i,'Anthropic'],
    ]

    for (const row of rows) {
      const sev  = (row.severity as string) ?? 'info'
      const cat  = (row.category as string | null) ?? null
      const cc   = (row.country_code as string | null) ?? null
      const title = (row.title as string) ?? ''

      const tags = Array.isArray(row.tags) ? row.tags as string[] : []
      for (const tag of tags) {
        if (typeof tag === 'string' && tag.length >= 2 && !SYSTEM_TAG_BLOCKLIST.has(tag) && !SYSTEM_TAG_PATTERNS.some(p => p.test(tag))) {
          bump(tag, 'topic', sev, cat, cc)
        }
      }

      for (const [pattern, name] of COUNTRY_PATTERNS) {
        if (pattern.test(title)) bump(name, 'country', sev, cat, cc)
      }

      for (const [pattern, name] of ORG_PATTERNS) {
        if (pattern.test(title)) bump(name, 'org', sev, cat, cc)
      }

      if (cc && cc.length === 2) bump(cc.toUpperCase(), 'country', sev, cat, cc)
    }

    let entities = [...entityMap.values()]
    if (type !== 'all') entities = entities.filter(e => e.type === type)

    entities.sort((a, b) => b.count - a.count)
    const topEntities = entities.slice(0, safeLimit).map(e => ({
      entity:     e.entity,
      type:       e.type,
      count:      e.count,
      severity:   e.severity,
      source:     'tag_extraction',
      top_categories: Object.entries(e.categories)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 3)
        .map(([name, count]) => ({ name, count })),
      top_countries: Object.entries(e.countries)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 5)
        .map(([code, count]) => ({ code, count })),
    }))

    const result = {
      success:     true,
      window,
      source:      'tag_extraction',
      total_signals_analyzed: rows.length,
      unique_entities:        entities.length,
      entities:               topEntities,
      generated_at:           new Date().toISOString(),
    }

    await redis.setex(cacheKey, 300, JSON.stringify(result)).catch(() => {})
    return reply.send(result)
  })

  // ─── SIGNAL VOLUME (daily counts) ──────────────────────────
  // GET /api/v1/analytics/signal-volume?days=7
  // Returns daily signal counts for the last N days — powers the HUD sparkline.
  app.get('/signal-volume', {
    schema: {
      summary: 'Signal Volume Over Time',
      description: 'Daily signal counts for the last N days, used for sparklines and trend charts',
      querystring: {
        type: 'object',
        properties: {
          days: { type: 'integer', minimum: 1, maximum: 90, default: 7 },
        },
      },
    },
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { days = 7 } = req.query as { days?: number }
    const safeDays = Math.min(90, Math.max(1, Number(days)))

    // Oct 26, 2026: a week of reports (about 10,000 a day now) crossed the
    // pool's 5 seconds and the count answered 500 every time, so nothing was
    // kept and every visit asked again. Kept in Redis and remade off the
    // request path by one process at a time, with its own time limit
    // (lib/swr-cache.ts, lib/long-query.ts); a failed remake keeps the copy
    const result = await staleWhileRevalidate(`analytics:signal-volume:v2:${safeDays}`, SIGNAL_VOLUME_KEEP, async () => {
      const rows = await longQuery(SIGNAL_VOLUME_QUERY_SECONDS, trx => trx.raw(`
        SELECT
          DATE_TRUNC('day', created_at AT TIME ZONE 'UTC')::date AS date,
          COUNT(*) AS count
        FROM signals
        WHERE created_at >= NOW() - INTERVAL '${safeDays} days'
          AND status IN ('verified', 'pending')
        GROUP BY date
        ORDER BY date ASC
      `))
      return { success: true, days: safeDays, volume: dailyVolume(rows.rows, safeDays), generated_at: new Date().toISOString() }
    })
    return reply.send(result)
  })

  // ─── CATEGORY BREAKDOWN ───────────────────────────────────
  // GET /api/v1/analytics/category-breakdown?window=24h
  // Returns signal counts grouped by category — powers the HUD heatmap.
  app.get('/category-breakdown', {
    schema: {
      summary: 'Signal Category Breakdown',
      description: 'Signal counts grouped by category within a time window',
      querystring: {
        type: 'object',
        properties: {
          window: { type: 'string', enum: ['1h', '6h', '24h', '7d'], default: '24h' },
        },
      },
    },
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const { window = '24h' } = req.query as { window?: string }

    const hours = window === '1h' ? 1 : window === '6h' ? 6 : window === '7d' ? 168 : 24
    // The window counted, not the one asked for (one kept answer per window)
    const counted = hours === 1 ? '1h' : hours === 6 ? '6h' : hours === 168 ? '7d' : '24h'
    // Kept and remade in the background, each count with up to 20 seconds
    // (plan R3, Oct 21, 2026: the 7-day count read a week of reports on every
    // miss, ran into the 5-second limit and answered 500). The day's and the
    // week's counts are kept 12 hours past fresh (Nov 22, 2026; was 6): asked a
    // few times a day, 6 to 10 hours apart, the first ask after a long gap
    // found nothing kept, counted while it waited and answered 500 when the
    // database was busy; kept, it gets the last count at once while a new one is made.
    const result = await staleWhileRevalidate(`analytics:category-breakdown:v2:${hours}`,
      { freshSeconds: hours >= 168 ? 1800 : 120, staleSeconds: (hours >= 24 ? 12 : 6) * 3600, lockSeconds: 60 },
      async () => {
        const since = new Date(Date.now() - hours * 3600 * 1000).toISOString()
        const rows = await longQuery(20, trx => trx('signals')
          .select('category')
          .count('* as count')
          .where('created_at', '>=', since)
          .whereIn('status', ['verified', 'pending'])
          .whereNotNull('category')
          .groupBy('category')
          .orderByRaw('count DESC'))
        const categories = (rows as Array<{ category: string; count: string }>).map(r => ({
          category: r.category,
          count: Number(r.count),
        }))
        return { success: true, window: counted, categories, generated_at: new Date().toISOString() }
      })
    return reply.send(result)
  })

  // The engine's pages (baselines, anomalies, threads, patterns, health and the
  // rest) come with the hosted build's engine: lib/engine-loader.ts
}
