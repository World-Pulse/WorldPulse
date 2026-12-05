/**
 * Entity API — Phase 1.6.3
 *
 * Knowledge graph entity endpoints.
 *
 * GET /api/v1/entities/:id/timeline  — Chronological signal appearances + trend
 * GET /api/v1/entities/:id           — Entity detail with edges and metadata
 *
 * @module routes/entities
 */

import type { FastifyPluginAsync } from 'fastify'
import { db } from '../db/postgres'
import { redis } from '../db/redis'
import { reportCounts } from '../lib/entity-links'
import { longQuery } from '../lib/long-query'
import { logger } from '../lib/logger'

const CACHE_TTL = 120
/** The timeline's page of reports, at most; and the other entities shown with each, at most */
export const TIMELINE_MAX = 100
export const CO_ENTITIES_SHOWN = 5
/** The page's co-entities are read in one query under this limit; past it the page answers without them */
export const CO_ENTITY_SECONDS = 4
/**
 * A page of an entity's reports, newest first, from the links table (Dec 2, 2026: lib/entity-links.ts): its index
 * on (entity_id, signal_at DESC) is read in order, and only the page's reports are looked up. Until then the page
 * looked up every report in the entity's list (Russia's, Donald Trump's and the United States' held 12,000 to 34,000
 * on Nov 21) or read a month of every report, under PAGE_SECONDS.
 */
export const PAGE_SECONDS = 10
const PAGE_COLUMNS = ['id', 'title', 'category', 'severity', 'location_name', 'reliability_score', 'source_count', 'published_at', 'created_at']
  .map(c => `s.${c}`).join(', ')
/** entity_nodes' columns these routes read (not the old list of reports, which can be over a megabyte a row) */
const ENTITY_COLUMNS = ['id', 'canonical_name', 'type', 'aliases', 'mention_count', 'first_seen', 'last_seen', 'metadata']

type Row = Record<string, any>

/** A page of the entity's reports, newest first */
export async function reportPage(entityId: string, limit: number, offset: number): Promise<Row[]> {
  const result = await longQuery(PAGE_SECONDS, trx => trx.raw(`
    SELECT ${PAGE_COLUMNS}
      FROM entity_signals es
      JOIN signals s ON s.id = es.signal_id
     WHERE es.entity_id = ?
     ORDER BY es.signal_at DESC, es.signal_id DESC
     LIMIT ? OFFSET ?
  `, [entityId, limit, offset])) as { rows?: Row[] }
  return result.rows ?? []
}

type CoEntity = { id: string; name: string; type: string }

/**
 * The other entities naming each of a page's reports: one query for the page, the most-named first, at most
 * CO_ENTITIES_SHOWN a report, from the links table's index on signal_id (Dec 2, 2026; it read every entity's list of
 * reports). Null when it gives up.
 */
export async function coEntitiesOf(entityId: string, reportIds: string[]): Promise<Map<string, CoEntity[]> | null> {
  const out = new Map<string, CoEntity[]>()
  const ids = reportIds.filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
  if (ids.length === 0) return out
  try {
    const result = await longQuery(CO_ENTITY_SECONDS, trx => trx.raw(`
      SELECT es.signal_id::text AS sid, n.id, n.canonical_name AS name, n.type
        FROM entity_signals es
        JOIN entity_nodes n ON n.id = es.entity_id
       WHERE es.signal_id = ANY(?::uuid[]) AND es.entity_id <> ?
       ORDER BY n.mention_count DESC, n.canonical_name
    `, [ids, entityId])) as { rows?: Array<{ sid: string; id: string; name: string; type: string }> }
    for (const r of result.rows ?? []) {
      const list = out.get(r.sid) ?? []
      if (list.length < CO_ENTITIES_SHOWN && !list.some(e => e.id === r.id)) list.push({ id: r.id, name: r.name, type: r.type })
      out.set(r.sid, list)
    }
    return out
  } catch (err) {
    logger.warn({ err, entity: entityId, reports: ids.length }, 'Entity timeline: co-entities gave up, page shown without them')
    return null
  }
}

export const registerEntityRoutes: FastifyPluginAsync = async (app) => {

  app.addHook('onRoute', (routeOptions) => {
    routeOptions.schema ??= {}
    routeOptions.schema.tags = routeOptions.schema.tags ?? ['entities']
  })

  // ─── Entity detail ───────────────────────────────────────────
  app.get('/:id', {
    schema: {
      summary: 'Entity Detail',
      description: 'Entity with edges, metadata, importance score, and trend',
      params: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      },
    },
  }, async (req, reply) => {
    const { id } = req.params as { id: string }

    const entity = await db('entity_nodes').select(ENTITY_COLUMNS).where('id', id).first()
    if (!entity) {
      return reply.status(404).send({ success: false, error: 'Entity not found' })
    }

    // Get edges (both directions)
    const edges = await db('entity_edges')
      .where('source_entity_id', id)
      .orWhere('target_entity_id', id)
      .select('id', 'source_entity_id', 'target_entity_id', 'predicate', 'weight', 'first_seen', 'last_seen')
      .orderBy('weight', 'desc')
      .limit(50)

    // Enrich edges with entity names
    const entityIds = new Set<string>()
    for (const e of edges) {
      entityIds.add(e.source_entity_id)
      entityIds.add(e.target_entity_id)
    }
    entityIds.delete(id)

    const relatedEntities = entityIds.size > 0
      ? await db('entity_nodes')
          .whereIn('id', [...entityIds])
          .select('id', 'canonical_name', 'type', 'mention_count')
      : []

    const entityMap = new Map(relatedEntities.map((e: any) => [e.id, e]))

    const enrichedEdges = edges.map((e: any) => {
      const otherId = e.source_entity_id === id ? e.target_entity_id : e.source_entity_id
      const other = entityMap.get(otherId)
      return {
        ...e,
        direction: e.source_entity_id === id ? 'outgoing' : 'incoming',
        related_entity: other ? {
          id: other.id,
          name: other.canonical_name,
          type: other.type,
          mention_count: other.mention_count,
        } : null,
      }
    })

    const metadata = typeof entity.metadata === 'string'
      ? JSON.parse(entity.metadata) : entity.metadata ?? {}
    const aliases = Array.isArray(entity.aliases)
      ? entity.aliases : JSON.parse(entity.aliases ?? '[]')

    return reply.send({
      success: true,
      entity: {
        id: entity.id,
        canonical_name: entity.canonical_name,
        type: entity.type,
        aliases,
        mention_count: entity.mention_count,
        first_seen: entity.first_seen,
        last_seen: entity.last_seen,
        importance_score: metadata.importance_score ?? null,
        trend: metadata.trend ?? null,
        recent_7d: metadata.recent_7d ?? null,
        previous_7d: metadata.previous_7d ?? null,
        weighted_degree: metadata.weighted_degree ?? null,
        edge_count: metadata.edge_count ?? null,
      },
      edges: enrichedEdges,
    })
  })

  // ─── Entity timeline ─────────────────────────────────────────
  app.get('/:id/timeline', {
    schema: {
      summary: 'Entity Timeline',
      description: 'Chronological signal appearances, co-occurrence events, and trend data',
      params: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      },
      querystring: {
        type: 'object',
        properties: {
          limit: { type: 'number', default: 50 },
          offset: { type: 'number', default: 0 },
        },
      },
    },
  }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const query = req.query as { limit?: number; offset?: number }
    const limit = Math.min(Math.max(Math.trunc(Number(query.limit) || 50), 1), TIMELINE_MAX)
    const offset = Math.max(Math.trunc(Number(query.offset) || 0), 0)

    const cacheKey = `entity:timeline:${id}:${limit}:${offset}`
    const cached = await redis.get(cacheKey).catch(() => null)
    if (cached) return reply.header('X-Cache-Hit', 'true').send(JSON.parse(cached))

    const entity = await db('entity_nodes').select(ENTITY_COLUMNS).where('id', id).first()
    if (!entity) {
      return reply.status(404).send({ success: false, error: 'Entity not found' })
    }

    // How many reports name it (the links table, lib/entity-links.ts)
    const total = (await reportCounts(db, [id])).get(id) ?? 0

    if (total === 0) {
      return reply.send({
        success: true,
        entity: { id: entity.id, name: entity.canonical_name, type: entity.type },
        timeline: [],
        total: 0,
        trend: null,
      })
    }

    // The page of its reports, newest first
    let signals: Row[]
    try {
      signals = await reportPage(id, limit, offset)
    } catch (err) {
      logger.warn({ err, entity: id, reports: total }, 'Entity timeline: the reports could not be read in time')
      return reply.status(503).send({ success: false, error: 'The timeline could not be read in time; try again in a minute' })
    }

    // The other entities naming each, in one query; the page still answers when it gives up
    const coEntities = await coEntitiesOf(id, signals.map(s => String(s.id).toLowerCase()))

    const timelineEntries = signals.map(signal => ({
      signal_id: signal.id,
      title: signal.title,
      category: signal.category,
      severity: signal.severity,
      location: signal.location_name,
      reliability: signal.reliability_score,
      source_count: signal.source_count,
      published_at: signal.published_at,
      co_entities: coEntities?.get(String(signal.id).toLowerCase()) ?? [],
    }))

    // Trend data from metadata
    const metadata = typeof entity.metadata === 'string'
      ? JSON.parse(entity.metadata) : entity.metadata ?? {}

    const result = {
      success: true,
      entity: {
        id: entity.id,
        name: entity.canonical_name,
        type: entity.type,
        mention_count: entity.mention_count,
        first_seen: entity.first_seen,
        last_seen: entity.last_seen,
      },
      timeline: timelineEntries,
      total,
      trend: metadata.trend ?? null,
      importance_score: metadata.importance_score ?? null,
      ...(coEntities ? {} : { co_entities_unavailable: true }),
    }

    // (a page without its co-entities is kept a shorter while: the next one may be whole)
    await redis.setex(cacheKey, coEntities ? CACHE_TTL : 30, JSON.stringify(result)).catch(() => {})
    return reply.send(result)
  })
}
