/**
 * Knowledge Graph API Routes
 *
 * Exposes the WorldPulse Entity-Relationship Knowledge Graph — AI-extracted
 * entities and their connections across all ingested signals.
 *
 * Directly counters GDELT 5.0's Gemini-powered knowledge graphs by providing
 * open, queryable, real-time entity intelligence.
 *
 * Endpoints:
 *   GET /api/v1/knowledge-graph/entities          — Search/list entities
 *   GET /api/v1/knowledge-graph/entities/:id       — Get entity detail + signals
 *   GET /api/v1/knowledge-graph/entities/:id/graph — Get entity neighborhood graph
 *   GET /api/v1/knowledge-graph/edges              — List/filter relationships
 *   GET /api/v1/knowledge-graph/trending           — Trending entities (spike detection)
 *   GET /api/v1/knowledge-graph/stats              — Graph statistics
 *   GET /api/v1/knowledge-graph/directory          — Who's in the news: most named in 7 days, by kind
 *
 * @module routes/knowledge-graph
 */

import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify'
import type { Knex } from 'knex'
import { db } from '../db/postgres'
import { redis } from '../db/redis'
import { entityProfile, sharedStories } from '../lib/entity-profile'
import { entityDirectory } from '../lib/entity-directory'
import { staleWhileRevalidate } from '../lib/swr-cache'
import { longQuery } from '../lib/long-query'
import { NODE_COLUMNS, withReportIds, recentReportIds } from '../lib/entity-links'

/** Seconds the trending and sitemap passes may take: kept, and remade off the request path (lib/long-query.ts) */
const KG_QUERY_SECONDS = 60

// ─── TYPES ─────────────────────────────────────────────────────────────────────

type EntityType = 'person' | 'organisation' | 'location' | 'event' | 'weapon_system' | 'legislation' | 'commodity' | 'technology'

interface EntityNode {
  id: string
  type: EntityType
  canonical_name: string
  aliases: string[]
  first_seen: string
  last_seen: string
  mention_count: number
  /** Its newest 100 report ids (the links table, lib/entity-links.ts); [] in lean answers */
  signal_ids: string[]
  /** How many reports name it in all (Dec 2, 2026); absent in lean answers */
  report_count?: number
  metadata: Record<string, unknown>
}

interface EntityEdge {
  id: string
  source_entity_id: string
  target_entity_id: string
  predicate: string
  weight: number
  signal_ids: string[]
  first_seen: string
  last_seen: string
}

interface GraphResponse {
  nodes: EntityNode[]
  edges: EntityEdge[]
  meta: { node_count: number; edge_count: number; center_entity?: string }
}

// ─── VALID ENTITY TYPES ────────────────────────────────────────────────────────

const VALID_ENTITY_TYPES: EntityType[] = [
  'person', 'organisation', 'location', 'event',
  'weapon_system', 'legislation', 'commodity', 'technology',
]

const VALID_PREDICATES = [
  'leads', 'member_of', 'located_in', 'sanctions', 'allied_with', 'opposes',
  'caused_by', 'resulted_in', 'supplies', 'funds', 'attacks', 'defends',
  'negotiates_with', 'signed', 'deployed_to', 'manufactures', 'regulates',
  'employs', 'successor_of', 'predecessor_of',
] as const

const VALID_SORT_FIELDS = ['mention_count', 'last_seen', 'first_seen', 'canonical_name'] as const

// ─── HELPERS ───────────────────────────────────────────────────────────────────

function mapNodeRow(row: any): EntityNode {
  return {
    id: row.id,
    type: row.type,
    canonical_name: row.canonical_name,
    aliases: row.aliases ?? [],
    first_seen: row.first_seen,
    last_seen: row.last_seen,
    mention_count: Number(row.mention_count),
    signal_ids: row.signal_ids ?? [],
    ...(row.report_count !== undefined ? { report_count: Number(row.report_count) || 0 } : {}),
    metadata: row.metadata ?? {},
  }
}

/** Node rows as answered: lean, without report ids; else with their newest 100 and their count (lib/entity-links.ts) */
async function nodeRows(rows: any[], lean = false): Promise<EntityNode[]> {
  if (lean) return rows.map(r => ({ ...mapNodeRow(r), signal_ids: [] }))
  return (await withReportIds(db, rows as Array<Record<string, unknown>>)).map(mapNodeRow)
}

function mapEdgeRow(row: any): EntityEdge {
  return {
    id: row.id,
    source_entity_id: row.source_entity_id,
    target_entity_id: row.target_entity_id,
    predicate: row.predicate,
    weight: Number(row.weight),
    signal_ids: row.signal_ids ?? [],
    first_seen: row.first_seen,
    last_seen: row.last_seen,
  }
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Entity ids are short hashes (entity-graph.ts entityId); anything else is not one */
const ENTITY_ID_RE = /^[A-Za-z0-9_-]{4,64}$/

/**
 * The signal ids node rows carry, well-formed and lowercase (ids are text in
 * the rows while signals.id is a uuid, so they're compared as uuid[]).
 */
export function signalIdsOf(rows: Array<{ signal_ids?: string[] | null }>): string[] {
  return [...new Set(rows.flatMap(r => r.signal_ids ?? []).filter(id => UUID_RE.test(id)).map(id => id.toLowerCase()))]
}

/**
 * Trending, as a reader means it: named in more reports than just before.
 * Each entity's reports in the window (default 24 hours) against the same
 * length just before it, from the reports' own times. Both are scaled by how
 * many reports the whole graph got in each window, so a quiet stretch in the
 * pipeline (Oct 12, 2026: the disk filled overnight and nothing came in for
 * ten hours) doesn't make everything look like it's spiking afterwards.
 *
 * Until Oct 13 this compared the window with mention_count / days since
 * first_seen. Entity extraction was down from April to October, so
 * mention_count had barely grown and the United States showed a "32.8x spike".
 *
 * change: how many times more than before (null with fewer than 3 reports
 * before: too few to compare); isNew: none before and 5 or more now. Ranked
 * by reports now × change (kept between 0.2 and 5), so a big story and a
 * sudden newcomer can both lead.
 */
export interface TrendCount { id: string; recent: number; previous: number }
export interface TrendScore extends TrendCount { change: number | null; isNew: boolean; score: number }

export function trendScores(counts: TrendCount[]): TrendScore[] {
  const totalRecent = counts.reduce((n, c) => n + c.recent, 0)
  const totalPrevious = counts.reduce((n, c) => n + c.previous, 0)
  const graphGrowth = (totalRecent + 1) / (totalPrevious + 1)
  return counts
    .filter(c => c.recent > 0)
    .map(c => {
      const relative = ((c.recent + 2) / (c.previous + 2)) / graphGrowth
      return {
        ...c,
        change: c.previous >= 3 ? Math.round(relative * 10) / 10 : null,
        isNew: c.previous === 0 && c.recent >= 5,
        score: c.recent * Math.min(5, Math.max(0.2, relative)),
      }
    })
    .sort((a, b) => b.score - a.score || b.recent - a.recent || a.id.localeCompare(b.id))
}

// ─── ROUTE PLUGIN ──────────────────────────────────────────────────────────────

const knowledgeGraphRoutes: FastifyPluginAsync = async (app) => {
  // ── GET /entities ─────────────────────────────────────────────────────
  app.get('/entities', async (req: FastifyRequest, reply: FastifyReply) => {
    const q = req.query as Record<string, string | undefined>
    const search = q.search?.trim()
    const type = q.type as EntityType | undefined
    const sort = (q.sort as string) ?? 'mention_count'
    const order = q.order === 'asc' ? 'ASC' : 'DESC'
    const limit = clamp(parseInt(q.limit ?? '50', 10), 1, 200)
    const offset = clamp(parseInt(q.offset ?? '0', 10), 0, 10000)
    const minMentions = parseInt(q.min_mentions ?? '1', 10)

    // Validate type
    if (type && !VALID_ENTITY_TYPES.includes(type)) {
      return reply.status(400).send({
        error: 'Invalid entity type',
        valid_types: VALID_ENTITY_TYPES,
      })
    }

    // Validate sort
    if (!VALID_SORT_FIELDS.includes(sort as any)) {
      return reply.status(400).send({
        error: 'Invalid sort field',
        valid_fields: VALID_SORT_FIELDS,
      })
    }

    // Cache key
    // lean=1: without signal_ids (a search box doesn't need the thousands of
    // report ids a big entity like the UN carries)
    const lean = q.lean === '1' || q.lean === 'true'
    const cacheKey = `kg:api:entities:${search ?? ''}:${type ?? ''}:${sort}:${order}:${limit}:${offset}:${minMentions}${lean ? ':lean' : ''}`
    const cached = await redis.get(cacheKey)
    if (cached) {
      reply.header('X-Cache', 'HIT')
      return reply.send(JSON.parse(cached))
    }

    // Build query
    const conditions: string[] = ['mention_count >= ?']
    const params: any[] = [minMentions]

    if (type) {
      conditions.push(`type = ?`)
      params.push(type)
    }

    if (search) {
      conditions.push(`(LOWER(canonical_name) LIKE ? OR ? = ANY(aliases))`)
      params.push(`%${search.toLowerCase()}%`, search)
    }

    const where = conditions.join(' AND ')
    const countResult = await db.raw(
      `SELECT COUNT(*) as total FROM entity_nodes WHERE ${where}`,
      params,
    )
    const total = parseInt(countResult.rows[0]?.total ?? '0', 10)

    const dataParams = [...params, limit, offset]
    const dataResult = await db.raw(
      `SELECT ${NODE_COLUMNS} FROM entity_nodes WHERE ${where}
       ORDER BY ${sort} ${order}
       LIMIT ? OFFSET ?`,
      dataParams,
    )

    const response = {
      data: await nodeRows(dataResult.rows, lean),
      pagination: { total, limit, offset, has_more: offset + limit < total },
    }

    await redis.setex(cacheKey, 300, JSON.stringify(response)) // 5 min cache
    reply.header('X-Cache', 'MISS')
    return reply.send(response)
  })

  // ── GET /entities/:id ─────────────────────────────────────────────────
  app.get('/entities/:id', async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string }

    // Check Redis cache first
    const cached = await redis.get(`kg:node:${id}`)
    if (cached) {
      const node = JSON.parse(cached)
      // Also fetch recent signals for this entity
      const signals = await getEntitySignals(id, 10)
      reply.header('X-Cache', 'HIT')
      return reply.send({ entity: node, recent_signals: signals })
    }

    const result = await db.raw(`SELECT ${NODE_COLUMNS} FROM entity_nodes WHERE id = ?`, [id])
    if (result.rows.length === 0) {
      return reply.status(404).send({ error: 'Entity not found' })
    }

    const [entity] = await nodeRows([result.rows[0]])
    const signals = await getEntitySignals(id, 10)

    await redis.setex(`kg:node:${id}`, 600, JSON.stringify(entity))
    return reply.send({ entity, recent_signals: signals })
  })

  // ── GET /entities/:id/profile ─────────────────────────────────────────
  // The entity's page (world-pulse.io/entities/...): activity, stories naming
  // it, newest reports, and who it is named with (lib/entity-profile.ts)
  app.get('/entities/:id/profile', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string }
    if (!ENTITY_ID_RE.test(id)) return reply.status(404).send({ error: 'Entity not found' })
    const profile = await entityProfile(id)
    if (!profile) return reply.status(404).send({ error: 'Entity not found' })
    return reply.send({ success: true, data: profile })
  })

  // ── GET /entities/:id/with/:other ─────────────────────────────────────
  // Why two entities are connected: the stories naming both (last 30 days)
  app.get('/entities/:id/with/:other', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id, other } = req.params as { id: string; other: string }
    if (!ENTITY_ID_RE.test(id) || !ENTITY_ID_RE.test(other) || id === other) {
      return reply.status(404).send({ error: 'Entity not found' })
    }
    const shared = await sharedStories(id, other)
    if (!shared) return reply.status(404).send({ error: 'Entity not found' })
    return reply.send({ success: true, data: shared })
  })

  // ── GET /entities/:id/graph ───────────────────────────────────────────
  app.get('/entities/:id/graph', async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string }
    const q = req.query as Record<string, string | undefined>
    const depth = clamp(parseInt(q.depth ?? '1', 10), 1, 2)
    const limit = clamp(parseInt(q.limit ?? '50', 10), 1, 200)

    // Verify entity exists
    const entityResult = await db.raw(`SELECT ${NODE_COLUMNS} FROM entity_nodes WHERE id = ?`, [id])
    if (entityResult.rows.length === 0) {
      return reply.status(404).send({ error: 'Entity not found' })
    }

    const [centerNode] = await nodeRows([entityResult.rows[0]])

    // Get edges where this entity is source or target
    const edgeResult = await db.raw(
      `SELECT * FROM entity_edges
       WHERE source_entity_id = ? OR target_entity_id = ?
       ORDER BY weight DESC, last_seen DESC
       LIMIT ?`,
      [id, id, limit],
    )

    const edges = edgeResult.rows.map(mapEdgeRow)

    // Collect unique neighbor IDs
    const neighborIds = new Set<string>()
    for (const edge of edges) {
      neighborIds.add(edge.source_entity_id)
      neighborIds.add(edge.target_entity_id)
    }
    neighborIds.delete(id)

    // Fetch neighbor nodes
    const nodes: EntityNode[] = [centerNode]
    if (neighborIds.size > 0) {
      const nodeResult = await db.raw(
        `SELECT ${NODE_COLUMNS} FROM entity_nodes WHERE id = ANY(?) ORDER BY mention_count DESC`,
        [Array.from(neighborIds)],
      )
      nodes.push(...await nodeRows(nodeResult.rows))
    }

    // Depth 2: get inter-neighbor edges
    const allEdges = [...edges]
    if (depth >= 2 && neighborIds.size > 1) {
      const neighborArray = Array.from(neighborIds)
      const interEdges = await db.raw(
        `SELECT * FROM entity_edges
         WHERE source_entity_id = ANY(?) AND target_entity_id = ANY(?)
         ORDER BY weight DESC
         LIMIT ?`,
        [neighborArray, neighborArray, limit],
      )
      allEdges.push(...interEdges.rows.map(mapEdgeRow))
    }

    // Deduplicate edges
    const uniqueEdges = Array.from(
      new Map(allEdges.map(e => [e.id, e])).values(),
    )

    const graph: GraphResponse = {
      nodes,
      edges: uniqueEdges,
      meta: {
        node_count: nodes.length,
        edge_count: uniqueEdges.length,
        center_entity: centerNode.canonical_name,
      },
    }

    return reply.send(graph)
  })

  // ── GET /edges ────────────────────────────────────────────────────────
  app.get('/edges', async (req: FastifyRequest, reply: FastifyReply) => {
    const q = req.query as Record<string, string | undefined>
    const predicate = q.predicate
    const entityId = q.entity_id
    const minWeight = parseFloat(q.min_weight ?? '0')
    const limit = clamp(parseInt(q.limit ?? '50', 10), 1, 200)
    const offset = clamp(parseInt(q.offset ?? '0', 10), 0, 10000)

    if (predicate && !VALID_PREDICATES.includes(predicate as any)) {
      return reply.status(400).send({
        error: 'Invalid predicate',
        valid_predicates: VALID_PREDICATES,
      })
    }

    const conditions: string[] = ['weight >= ?']
    const params: any[] = [minWeight]

    if (predicate) {
      conditions.push(`predicate = ?`)
      params.push(predicate)
    }

    if (entityId) {
      conditions.push(`(source_entity_id = ? OR target_entity_id = ?)`)
      params.push(entityId, entityId)
    }

    const where = conditions.join(' AND ')

    const countResult = await db.raw(
      `SELECT COUNT(*) as total FROM entity_edges WHERE ${where}`,
      params,
    )
    const total = parseInt(countResult.rows[0]?.total ?? '0', 10)

    const dataParams = [...params, limit, offset]
    const dataResult = await db.raw(
      `SELECT e.*,
              sn.canonical_name as source_name, sn.type as source_type,
              tn.canonical_name as target_name, tn.type as target_type
       FROM entity_edges e
       LEFT JOIN entity_nodes sn ON e.source_entity_id = sn.id
       LEFT JOIN entity_nodes tn ON e.target_entity_id = tn.id
       WHERE ${where}
       ORDER BY e.weight DESC, e.last_seen DESC
       LIMIT ? OFFSET ?`,
      dataParams,
    )

    const data = dataResult.rows.map((row: any) => ({
      ...mapEdgeRow(row),
      source_name: row.source_name,
      source_type: row.source_type,
      target_name: row.target_name,
      target_type: row.target_type,
    }))

    return reply.send({
      data,
      pagination: { total, limit, offset, has_more: offset + limit < total },
    })
  })

  // ── GET /trending ─────────────────────────────────────────────────────
  app.get('/trending', async (req: FastifyRequest, reply: FastifyReply) => {
    const q = req.query as Record<string, string | undefined>
    const type = q.type as EntityType | undefined
    const limit = clamp(parseInt(q.limit ?? '20', 10), 1, 100)
    const windowHours = clamp(parseInt(q.window_hours ?? '24', 10), 1, 168)

    if (type && !VALID_ENTITY_TYPES.includes(type)) {
      return reply.status(400).send({
        error: 'Invalid entity type',
        valid_types: VALID_ENTITY_TYPES,
      })
    }

    // lean=1: entities without their signal_ids (the home page's "In the news"
    // row needs names, not ids). Kept and served at once; after 15 minutes one
    // process remakes it in the background (lib/swr-cache.ts): the counts took
    // over 5 seconds by Oct 15, 2026 (17 s), and every request answered 500
    const lean = q.lean === '1' || q.lean === 'true'
    const response = await staleWhileRevalidate(
      `kg:api:trending:v2:${type ?? 'all'}:${windowHours}:${limit}${lean ? ':lean' : ''}`,
      { freshSeconds: 900, staleSeconds: 6 * 3600, lockSeconds: 2 * KG_QUERY_SECONDS },
      () => longQuery(KG_QUERY_SECONDS, trx => trendingEntities(trx, type, windowHours, limit, lean)),
    )
    return reply.send(response)
  })

  /** Entities named more in the window than in the one before it, with their nodes */
  async function trendingEntities(trx: Knex.Transaction, type: EntityType | undefined, windowHours: number, limit: number, lean: boolean) {
    const now = Date.now()
    const windowStart = new Date(now - windowHours * 3600 * 1000).toISOString()
    const previousStart = new Date(now - 2 * windowHours * 3600 * 1000).toISOString()

    // Reports naming each entity seen in the window: in the window, and in the
    // same length before it, counted from the links table's (signal_at,
    // entity_id) index (Dec 2, 2026: lib/entity-links.ts). It unpacked every
    // entity's whole list of reports and matched each id with signals as text:
    // a query of this kind ran 53 seconds at 10:45 PM on Nov 30, its sorts
    // spilling to the disk
    const countParams: unknown[] = [windowStart, windowStart, previousStart, windowStart]
    if (type) countParams.push(type)
    const countResult = await trx.raw(
      `SELECT c.id, c.recent, c.previous
         FROM (SELECT entity_id AS id,
                      count(*) FILTER (WHERE signal_at >= ?)::int AS recent,
                      count(*) FILTER (WHERE signal_at <  ?)::int AS previous
                 FROM entity_signals
                WHERE signal_at >= ?
                GROUP BY entity_id) c
         JOIN entity_nodes n ON n.id = c.id
        WHERE n.last_seen >= ? AND n.mention_count >= 2${type ? ' AND n.type = ?' : ''}`,
      countParams,
    )
    const scores = trendScores(((countResult.rows ?? []) as Array<Record<string, unknown>>).map(r => ({
      id: String(r.id), recent: Number(r.recent) || 0, previous: Number(r.previous) || 0,
    }))).slice(0, limit)

    const rows = scores.length > 0
      ? (await trx.raw(`SELECT ${NODE_COLUMNS} FROM entity_nodes WHERE id = ANY(?)`, [scores.map(t => t.id)])).rows ?? []
      : []
    const nodes = lean
      ? (rows as any[]).map(r => ({ ...mapNodeRow(r), signal_ids: [] }))
      : (await withReportIds(trx, rows as Array<Record<string, unknown>>)).map(mapNodeRow)
    const byId = new Map(nodes.map(n => [String(n.id), n]))
    const trending = scores.flatMap(t => {
      const node = byId.get(t.id)
      if (!node) return []
      return [{
        entity: node,
        recent_mentions: t.recent,
        previous_mentions: t.previous,
        // (the window before, per day; kept for API users of the old field)
        daily_avg: Math.round((t.previous * 24 / windowHours) * 100) / 100,
        spike_ratio: t.change,
        is_new: t.isNew,
      }]
    })

    return { trending, window_hours: windowHours, generated_at: new Date().toISOString() }
  }

  // ── GET /sitemap ──────────────────────────────────────────────────────
  // The entity pages worth a search engine's time (world-pulse.io/sitemap.xml):
  // entities named in 3+ reports in the last 14 days, most named first, at
  // most 1,000. Kept for an hour.
  /** How many entities the sitemap lists (Dec 14, 2026: 1,000 before) */
  const SITEMAP_ENTITIES = 5_000

  app.get('/sitemap', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (_req: FastifyRequest, reply: FastifyReply) => {
    // Kept and remade in the background (over 5 seconds by Oct 15, 2026)
    const response = await staleWhileRevalidate('kg:api:sitemap:v2', { freshSeconds: 3600, staleSeconds: 24 * 3600, lockSeconds: 2 * KG_QUERY_SECONDS },
      () => longQuery(KG_QUERY_SECONDS, entitySitemap))
    return reply.send(response)
  })

  /**
   * Entities named in 3+ reports in 14 days, most named first, at most SITEMAP_ENTITIES of them. 1,000 until Dec 14,
   * 2026, and every one of the 1,000 qualified: entity pages are the AI bots' second-most-read pages (64,413 reads on
   * Dec 5-14, after story pages), and the names around the old cut-off were real places and people (Rimini, Kuwait
   * City, Bart De Wever), so the sitemap now lists five times as many
   */
  async function entitySitemap(trx: Knex.Transaction) {
    const since = new Date(Date.now() - 14 * 86_400_000).toISOString()
    // (the links table, lib/entity-links.ts: Dec 2, 2026)
    const result = await trx.raw(
      `SELECT n.id, n.canonical_name AS name, c.last_report, c.reports
         FROM (SELECT entity_id, max(signal_at) AS last_report, count(*)::int AS reports
                 FROM entity_signals
                WHERE signal_at >= ?
                GROUP BY entity_id
               HAVING count(*) >= 3) c
         JOIN entity_nodes n ON n.id = c.entity_id
        WHERE n.last_seen >= ?
        ORDER BY c.reports DESC, n.id
        LIMIT ?`,
      [since, since, SITEMAP_ENTITIES],
    )
    const entities = ((result.rows ?? []) as Array<Record<string, unknown>>).flatMap(r => {
      const last = new Date(r.last_report as string)
      const name = String(r.name ?? '').trim()
      return name && !Number.isNaN(last.getTime())
        ? [{ id: String(r.id), name, lastReport: last.toISOString(), reports: Number(r.reports) || 0 }]
        : []
    })
    return { success: true, data: { entities, generatedAt: new Date().toISOString() } }
  }

  // ── GET /directory ────────────────────────────────────────────────────
  // world-pulse.io/entities: the people, places and organisations named in
  // the most reports in the last 7 days (lib/entity-directory.ts). Kept 30
  // min, so it has the API-wide limit only: the website's server renders the
  // page from one address, and a tighter limit would fail it on a busy day.
  app.get('/directory', async (_req: FastifyRequest, reply: FastifyReply) => {
    return reply.send({ success: true, data: await entityDirectory() })
  })

  // ── GET /stats ────────────────────────────────────────────────────────
  app.get('/stats', async (req: FastifyRequest, reply: FastifyReply) => {
    const cacheKey = 'kg:api:stats'
    const cached = await redis.get(cacheKey)
    if (cached) {
      reply.header('X-Cache', 'HIT')
      return reply.send(JSON.parse(cached))
    }

    const [nodeStats, edgeStats, typeBreakdown, predicateBreakdown] = await Promise.all([
      db.raw(`SELECT COUNT(*) as total_entities, SUM(mention_count) as total_mentions,
                       MAX(last_seen) as last_updated FROM entity_nodes`),
      db.raw(`SELECT COUNT(*) as total_edges, AVG(weight) as avg_weight FROM entity_edges`),
      db.raw(`SELECT type, COUNT(*) as count FROM entity_nodes GROUP BY type ORDER BY count DESC`),
      db.raw(`SELECT predicate, COUNT(*) as count FROM entity_edges GROUP BY predicate ORDER BY count DESC`),
    ])

    const stats = {
      entities: {
        total: parseInt(nodeStats.rows[0]?.total_entities ?? '0', 10),
        total_mentions: parseInt(nodeStats.rows[0]?.total_mentions ?? '0', 10),
        last_updated: nodeStats.rows[0]?.last_updated,
        by_type: typeBreakdown.rows.reduce((acc: any, row: any) => {
          acc[row.type] = parseInt(row.count, 10)
          return acc
        }, {}),
      },
      edges: {
        total: parseInt(edgeStats.rows[0]?.total_edges ?? '0', 10),
        avg_weight: Number(edgeStats.rows[0]?.avg_weight ?? 0).toFixed(3),
        by_predicate: predicateBreakdown.rows.reduce((acc: any, row: any) => {
          acc[row.predicate] = parseInt(row.count, 10)
          return acc
        }, {}),
      },
      generated_at: new Date().toISOString(),
    }

    await redis.setex(cacheKey, 300, JSON.stringify(stats))
    reply.header('X-Cache', 'MISS')
    return reply.send(stats)
  })
}

// ─── SIGNAL LOOKUP HELPER ──────────────────────────────────────────────────────

async function getEntitySignals(entityId: string, limit: number): Promise<any[]> {
  try {
    // its newest reports, from the links table (lib/entity-links.ts)
    const ids = (await recentReportIds(db, [entityId], Math.max(limit, 1))).get(entityId) ?? []
    if (ids.length === 0) return []
    // (signals has no source_id column, and published_at only on some installs)
    const result = await db.raw(
      `SELECT s.id, s.title, s.category, s.severity, s.status, s.location_name,
              s.created_at AS published_at
       FROM signals s
       WHERE s.id = ANY(?::uuid[])
       ORDER BY s.created_at DESC
       LIMIT ?`,
      [ids, limit],
    )
    return result.rows
  } catch {
    return []
  }
}

export default knowledgeGraphRoutes
