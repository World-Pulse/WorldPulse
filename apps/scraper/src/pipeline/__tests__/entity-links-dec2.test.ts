/**
 * The links table, step B (Dec 2, 2026: pipeline/entity-links.ts): once the copy of the lists is done, a mention no
 * longer rewrites the entity's list, the co-occurrence build reads the table, and the lists' index is dropped once.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'

const query = vi.fn()
const clientQuery = vi.fn()
const release = vi.fn()
const redisStore = new Map<string, string>()
vi.mock('../../lib/postgres', () => ({
  db: Object.assign(vi.fn(), { raw: vi.fn() }),
  pgPool: { query: (...a: unknown[]) => query(...a), connect: vi.fn(async () => ({ query: (...a: unknown[]) => clientQuery(...a), release })) },
}))
vi.mock('../../lib/redis', () => ({
  redis: {
    get: vi.fn(async (k: string) => redisStore.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => { redisStore.set(k, v); return 'OK' }),
    setex: vi.fn(async () => 'OK'),
    del: vi.fn(async () => 1),
    on: vi.fn(),
  },
}))
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { ensureEntityLinksTable, linksAuthoritative, retireEntityLists, BACKFILL_DONE_KEY, LIST_INDEX } from '../entity-links'
import { upsertEntityNode, linkEntityToReports, buildCoOccurrenceEdges } from '../entity-graph'
import { redis } from '../../lib/redis'

const REPORT = '0a1b2c3d-0000-4000-8000-000000000001'
const REPORT2 = '0a1b2c3d-0000-4000-8000-000000000002'

const T0 = Date.parse('2026-12-02T03:00:00Z')
vi.useFakeTimers({ toFake: ['Date'] })
vi.setSystemTime(T0)
afterAll(() => { vi.useRealTimers() })

beforeEach(() => { query.mockReset(); clientQuery.mockReset(); release.mockReset(); query.mockResolvedValue({ rows: [], rowCount: 0 }) })

describe('before the copy is done', () => {
  it("isn't authoritative, so a mention still rewrites the list as well", async () => {
    await ensureEntityLinksTable()
    expect(await linksAuthoritative()).toBe(false)
    query.mockClear()
    query.mockResolvedValueOnce({ rows: [{ id: 'x', type: 'location', canonical_name: 'Chad' }] })
    await upsertEntityNode({ name: 'Chad', type: 'location', salience: 0.5 }, REPORT, '2026-12-02T03:00:00.000Z')
    expect(String(query.mock.calls[0]![0])).toMatch(/signal_ids = \(/)
    expect(String(query.mock.calls[1]![0])).toMatch(/INSERT INTO entity_signals/)
  })

  it('reads the "done" mark at most once a minute', async () => {
    vi.mocked(redis.get).mockClear()
    vi.setSystemTime(T0 + 10_000)
    await linksAuthoritative()
    expect(vi.mocked(redis.get)).not.toHaveBeenCalled()
    vi.setSystemTime(T0 + 61_000)
    await linksAuthoritative()
    expect(vi.mocked(redis.get)).toHaveBeenCalledWith(BACKFILL_DONE_KEY)
  })
})

describe('once the copy is done', () => {
  it('is authoritative from then on', async () => {
    redisStore.set(BACKFILL_DONE_KEY, '2026-12-02T04:00:00Z')
    vi.setSystemTime(T0 + 200_000)
    expect(await linksAuthoritative()).toBe(true)
    redisStore.delete(BACKFILL_DONE_KEY)
    vi.setSystemTime(T0 + 300_000)
    expect(await linksAuthoritative()).toBe(true)
  })

  it('a mention updates the dates, the count and the names, and adds one row: the list is no longer rewritten', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'us', type: 'location', canonical_name: 'United States' }] })
    const node = await upsertEntityNode({ name: 'United States', type: 'location', salience: 0.9 }, REPORT, '2026-12-02T03:00:00.000Z')
    expect(node).toEqual({ id: 'us', type: 'location', canonical_name: 'United States' })
    const [sql, params] = query.mock.calls[0] as [string, unknown[]]
    expect(sql).not.toMatch(/signal_ids =|unnest\(entity_nodes\.signal_ids/)
    expect(sql).toMatch(/VALUES \(\$1, \$2, \$3, \$4, \$5, \$5, 1, '\{\}'::text\[\], \$6\)/)
    expect(sql).toMatch(/RETURNING id, type, canonical_name\s*$/)
    expect(params).toHaveLength(7)
    expect(String(query.mock.calls[1]![0])).toMatch(/INSERT INTO entity_signals/)
    expect(query.mock.calls[1]![1]).toEqual([expect.any(String), REPORT, '2026-12-02T03:00:00.000Z'])
  })

  it('the re-link repairs add rows, and raise the count by the reports new to it', async () => {
    query.mockResolvedValueOnce({ rows: [], rowCount: 1 }).mockResolvedValueOnce({ rows: [] })
    expect(await linkEntityToReports({ name: 'Chad', type: 'location', salience: 0.5 }, [REPORT, REPORT2], '2026-11-20T00:00:00Z', '2026-11-21T00:00:00Z')).toBe(1)
    expect(String(query.mock.calls[0]![0])).toMatch(/INSERT INTO entity_signals[\s\S]*FROM signals s WHERE s\.id = ANY/)
    const [sql, params] = query.mock.calls[1] as [string, unknown[]]
    expect(sql).not.toMatch(/signal_ids =/)
    expect(params[6]).toBe(1)
  })

  it('the co-occurrence build reads the reports naming two or more entities from the table', async () => {
    query.mockResolvedValueOnce({ rows: [{ sid: REPORT, ents: ['a', 'b', 'c'] }, { sid: REPORT2, ents: ['a', 'b'] }] })
    const r = await buildCoOccurrenceEdges()
    expect(String(query.mock.calls[0]![0])).toMatch(/FROM entity_signals GROUP BY signal_id HAVING count\(\*\) > 1/)
    expect(String(query.mock.calls[0]![0])).not.toMatch(/signal_ids/)
    expect(r.pairsProcessed).toBe(3)
  })
})

describe("the lists' index", () => {
  it('is dropped once, concurrently, on its own connection without a time limit', async () => {
    clientQuery.mockImplementation(async (sql: string) => (/FROM pg_class/.test(sql) ? { rows: [{ '?column?': 1 }] } : { rows: [] }))
    expect(await retireEntityLists()).toEqual({ dropped: true })
    const sqls = clientQuery.mock.calls.map(c => String(c[0]))
    expect(sqls[0]).toBe('SET statement_timeout = 0')
    expect(sqls).toContain(`DROP INDEX CONCURRENTLY IF EXISTS ${LIST_INDEX}`)
    expect(release).toHaveBeenCalled()
  })

  it('is left alone when it is already gone', async () => {
    clientQuery.mockResolvedValue({ rows: [] })
    expect(await retireEntityLists()).toEqual({ dropped: false })
    expect(clientQuery.mock.calls.map(c => String(c[0])).some(s => /DROP INDEX/.test(s))).toBe(false)
  })
})
