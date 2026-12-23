/**
 * Entities and links in Redis (Nov 30, 2026): each mention of an entity wrote its whole node to Redis (kg:node:<id>,
 * with its list of reports: Russia's is over 11,000 ids), and each link its whole edge (kg:edge:<id>), which nothing
 * reads. Now a mention drops the API's out-of-date copy of the node, and links aren't written to Redis at all.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const query = vi.fn()
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: (...a: unknown[]) => query(...a) } }))
vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), set: vi.fn(async () => 'OK'), setex: vi.fn(async () => 'OK'), del: vi.fn(async () => 1), on: vi.fn() } }))
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { entityId, upsertEntityNode, upsertEntityEdge } from '../entity-graph'
import { redis } from '../../lib/redis'

const BIG = Array.from({ length: 11_000 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`)

beforeEach(() => { query.mockReset(); vi.mocked(redis.setex).mockClear(); vi.mocked(redis.del).mockClear() })

describe("an entity's mention", () => {
  it("drops the API's copy of the node instead of writing it whole", async () => {
    const id = entityId('location', 'Russia')
    query.mockResolvedValueOnce({ rows: [{ id, type: 'location', canonical_name: 'Russia' }] })
    const node = await upsertEntityNode({ name: 'Russia', type: 'location', salience: 0.9 }, BIG[0]!, '2026-11-30T12:00:00.000Z')
    expect(node).toEqual({ id, type: 'location', canonical_name: 'Russia' })
    expect(redis.del).toHaveBeenCalledWith(`kg:node:${id}`)
    expect(vi.mocked(redis.setex).mock.calls.filter(c => String(c[0]).startsWith('kg:node:'))).toEqual([])
  })

  it("doesn't ask the database for the list of reports back (Dec 1, 2026)", async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'x', type: 'location', canonical_name: 'Chad' }] })
    await upsertEntityNode({ name: 'Chad', type: 'location', salience: 0.5 }, BIG[1]!, '2026-11-30T12:00:00.000Z')
    const sql = String(query.mock.calls[0]![0])
    expect(sql).toMatch(/RETURNING id, type, canonical_name\s*$/)
    expect(sql).not.toMatch(/RETURNING \*/)
  })

  it("a link isn't written to Redis (nothing reads it)", async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'e1', source_entity_id: 'a', target_entity_id: 'b', predicate: 'meets', weight: 0.6, signal_ids: BIG.slice(0, 3), first_seen: 'x', last_seen: 'y' }] })
    await upsertEntityEdge({ subject: 'Putin', predicate: 'meets', object: 'Xi', confidence: 0.8 }, 'person', 'person', BIG[0]!, '2026-11-30T12:00:00.000Z')
    expect(redis.setex).not.toHaveBeenCalled()
  })
})
