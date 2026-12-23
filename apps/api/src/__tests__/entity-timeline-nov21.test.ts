/**
 * GET /api/v1/entities/:id/timeline (Nov 21, 2026): a big entity's page answered 500. First (Tokyo's, of 772 reports)
 * each of its 100 reports had its own query for the other entities naming it, reading every entity's report list as
 * text; then (Russia's, Donald Trump's and the United States', of 12,000 to 34,000) looking every report up by id to
 * sort them ran past the 5-second limit. Since Dec 2, 2026 the page reads the links table (lib/entity-links.ts): the
 * entity's reports in its index on (entity_id, signal_at DESC), only the page's looked up, and each report's other
 * entities in its index on signal_id, one query for the page, under its own limit; the page still answers when a part
 * gives up.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const ENTITY = {
  id: 'tokyo1', canonical_name: 'Tokyo', type: 'location', mention_count: 772,
  first_seen: '2026-04-01T00:00:00Z', last_seen: '2026-11-21T19:00:00Z', metadata: { trend: 'rising' },
}
const first = vi.fn(async () => ENTITY as Record<string, unknown> | undefined)
const select = vi.fn(() => ({ where: vi.fn(() => ({ first })) }))
const countRaw = vi.fn(async () => ({ rows: [{ id: 'tokyo1', n: 800 }] }))
vi.mock('../db/postgres', () => ({ db: Object.assign(vi.fn(() => ({ select })), { raw: (sql: string, b: unknown[]) => countRaw(sql, b) }) }))
vi.mock('../db/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../lib/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))
// the page's query and the co-entities' run under longQuery
const pageRaw = vi.fn()
const coRaw = vi.fn()
const seconds: number[] = []
vi.mock('../lib/long-query', () => ({
  longQuery: vi.fn(async (s: number, run: (trx: unknown) => unknown) => {
    seconds.push(s)
    return run({ raw: (sql: string, b: unknown[]) => (/es\.signal_id = ANY/.test(sql) ? coRaw(sql, b) : pageRaw(sql, b)) })
  }),
}))

import { registerEntityRoutes, CO_ENTITY_SECONDS, CO_ENTITIES_SHOWN, TIMELINE_MAX, PAGE_SECONDS } from '../routes/entities'
import { redis } from '../db/redis'

const uuid = (n: number) => `6f1c2a3b-0000-4000-8000-${String(n).padStart(12, '0')}`
const report = (n: number, at: string) => ({
  id: uuid(n), title: `Report ${n}`, category: 'geopolitics', severity: 'low', location_name: 'Tokyo',
  reliability_score: 0.7, source_count: 1, published_at: at, created_at: at,
})

async function app() {
  const a = Fastify()
  await a.register(registerEntityRoutes, { prefix: '/api/v1/entities' })
  return a
}

beforeEach(() => {
  pageRaw.mockReset(); coRaw.mockReset(); first.mockClear(); select.mockClear(); vi.mocked(redis.setex).mockClear(); seconds.length = 0
  countRaw.mockClear(); countRaw.mockResolvedValue({ rows: [{ id: 'tokyo1', n: 800 }] })
  coRaw.mockResolvedValue({ rows: [] })
})

describe("an entity's timeline", () => {
  it("reads the page from the links table newest first, and the co-entities in one query, at most 5 a report", async () => {
    pageRaw.mockResolvedValueOnce({ rows: [report(2, '2026-11-21T18:00:00Z'), report(1, '2026-11-21T17:00:00Z')] })
    coRaw.mockResolvedValueOnce({
      rows: [
        ...Array.from({ length: 7 }, (_, i) => ({ sid: uuid(2), id: `e${i}`, name: `Entity ${i}`, type: 'person' })),
        { sid: uuid(1), id: 'japan', name: 'Japan', type: 'location' },
        { sid: uuid(1), id: 'japan', name: 'Japan', type: 'location' },
      ],
    })
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/entities/tokyo1/timeline?limit=2' })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.total).toBe(800)
    expect(body.timeline.map((t: { signal_id: string }) => t.signal_id)).toEqual([uuid(2), uuid(1)])
    expect(body.timeline[0].co_entities).toHaveLength(CO_ENTITIES_SHOWN)
    expect(body.timeline[1].co_entities).toEqual([{ id: 'japan', name: 'Japan', type: 'location' }])
    expect(body.co_entities_unavailable).toBeUndefined()
    // the entity row without its old list of reports
    expect(select.mock.calls[0]![0]).not.toContain('signal_ids')
    // the count, then the page: the links table's index in order, only the page's reports looked up
    expect(String(countRaw.mock.calls[0]![0])).toMatch(/FROM entity_signals WHERE entity_id = ANY/)
    expect(pageRaw).toHaveBeenCalledTimes(1)
    const [sql, params] = pageRaw.mock.calls[0] as [string, unknown[]]
    expect(sql).toMatch(/FROM entity_signals es\s+JOIN signals s ON s\.id = es\.signal_id\s+WHERE es\.entity_id = \?\s+ORDER BY es\.signal_at DESC, es\.signal_id DESC\s+LIMIT \? OFFSET \?/)
    expect(params).toEqual(['tokyo1', 2, 0])
    expect(seconds).toEqual([PAGE_SECONDS, CO_ENTITY_SECONDS])
    // the co-entities: one query on the reports' ids, the entity itself left out
    const [coSql, coParams] = coRaw.mock.calls[0] as [string, unknown[]]
    expect(coSql).not.toMatch(/signal_ids|LIKE/)
    expect(coParams).toEqual([[uuid(2), uuid(1)], 'tokyo1'])
  })

  it('still answers, without co-entities, when their query gives up; 503, not 500, when the page itself does', async () => {
    pageRaw.mockResolvedValueOnce({ rows: [report(5, '2026-11-21T18:00:00Z')] })
    coRaw.mockRejectedValueOnce(new Error('canceling statement due to statement timeout'))
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/entities/tokyo1/timeline' })
    expect(res.statusCode).toBe(200)
    expect(res.json().timeline[0].co_entities).toEqual([])
    expect(res.json().co_entities_unavailable).toBe(true)
    expect(vi.mocked(redis.setex).mock.calls.at(-1)?.[1]).toBe(30)
    pageRaw.mockRejectedValueOnce(new Error('canceling statement due to statement timeout'))
    expect((await (await app()).inject({ method: 'GET', url: '/api/v1/entities/tokyo1/timeline' })).statusCode).toBe(503)
  })

  it('keeps the page within bounds: at most 100 reports, no negative offset', async () => {
    pageRaw.mockResolvedValue({ rows: [] })
    await (await app()).inject({ method: 'GET', url: '/api/v1/entities/tokyo1/timeline?limit=5000&offset=-20' })
    expect((pageRaw.mock.calls[0] as [string, unknown[]])[1]).toEqual(['tokyo1', TIMELINE_MAX, 0])
    expect(coRaw).not.toHaveBeenCalled()
  })

  it('answers an entity no report names with an empty timeline, and an unknown one 404', async () => {
    countRaw.mockResolvedValueOnce({ rows: [] })
    const empty = await (await app()).inject({ method: 'GET', url: '/api/v1/entities/tokyo1/timeline' })
    expect(empty.statusCode).toBe(200)
    expect(empty.json()).toMatchObject({ timeline: [], total: 0 })
    expect(pageRaw).not.toHaveBeenCalled()
    first.mockResolvedValueOnce(undefined)
    expect((await (await app()).inject({ method: 'GET', url: '/api/v1/entities/nope/timeline' })).statusCode).toBe(404)
  })
})
