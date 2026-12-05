/**
 * The links table (Dec 1, 2026: pipeline/entity-links.ts): one row per report and name instead of one ever-growing list
 * per entity rewritten at every mention. Step A: the table, every new mention written to it, the lists copied in once.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const query = vi.fn()
const redisStore = new Map<string, string>()
vi.mock('../../lib/postgres', () => ({
  db: Object.assign(vi.fn(), { raw: vi.fn() }),
  pgPool: { query: (...a: unknown[]) => query(...a), connect: vi.fn() },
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

import {
  sliceLists, backfillEntityLinks, linkMention, ensureEntityLinksTable, entityLinksReady, ENTITY_LINKS_DDL,
  type BackfillDeps, type BackfillProgress, type SlicePart,
} from '../entity-links'
import { coOccurrenceRanWithin } from '../entity-graph'

const REPORT = '0a1b2c3d-0000-4000-8000-000000000001'

beforeEach(() => { query.mockReset(); redisStore.clear() })

describe('slices of the lists', () => {
  it('cuts a big list into several and lets small ones share a slice; empty lists need none', () => {
    expect(sliceLists([{ id: 'us', n: 9000 }, { id: 'chad', n: 10 }, { id: 'none', n: 0 }, { id: 'peru', n: 3995 }], 4000)).toEqual([
      [{ id: 'us', from: 1, to: 4000 }],
      [{ id: 'us', from: 4001, to: 8000 }],
      [{ id: 'us', from: 8001, to: 9000 }, { id: 'chad', from: 1, to: 10 }, { id: 'peru', from: 1, to: 2990 }],
      [{ id: 'peru', from: 2991, to: 3995 }],
    ])
    expect(sliceLists([{ id: 'none', n: 0 }])).toEqual([])
  })

  it('covers every id exactly once', () => {
    const entities = Array.from({ length: 40 }, (_, i) => ({ id: `e${i}`, n: (i * 997) % 5000 }))
    const seen = new Map<string, number>()
    for (const slice of sliceLists(entities, 1000)) {
      expect(slice.reduce((n, p) => n + p.to - p.from + 1, 0)).toBeLessThanOrEqual(1000)
      for (const p of slice) seen.set(p.id, (seen.get(p.id) ?? 0) + p.to - p.from + 1)
    }
    for (const e of entities) expect(seen.get(e.id) ?? 0).toBe(e.n)
  })
})

/** Fake dependencies: `entities` in id order, slices failing while `failing` says so */
function fakeDeps(entities: Array<{ id: string; n: number }>, failing: (parts: SlicePart[], tries: number) => boolean = () => false) {
  let cursor: string | null = null
  let saved: BackfillProgress | null = null
  const copied: SlicePart[][] = []
  const tries = new Map<string, number>()
  const pauses: number[] = []
  const deps: BackfillDeps = {
    nextEntities: async (after, limit) => entities.filter(e => e.id > after).slice(0, limit),
    copySlice: async parts => {
      const key = JSON.stringify(parts)
      const n = (tries.get(key) ?? 0) + 1
      tries.set(key, n)
      if (failing(parts, n)) throw new Error('canceling statement due to statement timeout')
      copied.push(parts)
      return parts.reduce((sum, p) => sum + p.to - p.from + 1, 0)
    },
    countEntities: async () => entities.length,
    countLinks: async () => 12345,
    getCursor: async () => cursor,
    setCursor: async c => { cursor = c },
    saveProgress: async p => { saved = JSON.parse(JSON.stringify(p)) },
    loadProgress: async () => saved,
    pause: async ms => { pauses.push(ms) },
    now: () => 1_000_000,
  }
  return { deps, copied, pauses, get cursor() { return cursor }, get saved() { return saved }, set saved(p) { saved = p } }
}

describe('the copy of the lists', () => {
  it('copies every list, pauses after each slice, and says it is done with the table size', async () => {
    const f = fakeDeps([{ id: 'a', n: 5 }, { id: 'b', n: 0 }, { id: 'c', n: 7 }])
    const p = await backfillEntityLinks(f.deps)
    expect(p).toMatchObject({ done: true, entities_done: 3, entities_total: 3, ids_read: 12, links_added: 12, failed_slices: 0, table_rows: 12345 })
    expect(f.pauses.every(ms => ms >= 500)).toBe(true)
    expect(f.pauses.length).toBe(f.copied.length)
    expect(f.cursor).toBe('c')
  })

  it('carries on after the last page done when the scraper restarted mid-way', async () => {
    const entities = Array.from({ length: 1200 }, (_, i) => ({ id: `e${String(i).padStart(5, '0')}`, n: 2 }))
    const f = fakeDeps(entities)
    // the first 500 were done before the restart
    await f.deps.setCursor('e00499')
    f.saved = { started_at: 'x', updated_at: 'x', entities_done: 500, entities_total: 1200, ids_read: 1000, links_added: 1000, slices: 1, failed_slices: 0, done: false }
    const p = await backfillEntityLinks(f.deps)
    expect(f.copied.flat().some(part => part.id <= 'e00499')).toBe(false)
    expect(p).toMatchObject({ done: true, entities_done: 1200, ids_read: 2400 })
  })

  it('tries a slice that gave up once more at the end, then counts it and goes on', async () => {
    const f = fakeDeps([{ id: 'a', n: 3 }, { id: 'b', n: 3 }], (parts, tries) => parts.some(p => p.id === 'a') && tries <= 1)
    expect(await backfillEntityLinks(f.deps)).toMatchObject({ done: true, failed_slices: 0, links_added: 6 })
    const g = fakeDeps([{ id: 'a', n: 3 }], () => true)
    expect(await backfillEntityLinks(g.deps)).toMatchObject({ done: true, failed_slices: 1, links_added: 0 })
  })
})

describe('a new mention', () => {
  it('is written only once the table exists, and only for a report id', async () => {
    await linkMention('e1', REPORT, '2026-12-01T12:00:00.000Z')
    expect(query).not.toHaveBeenCalled()
    query.mockResolvedValue({ rows: [], rowCount: 0 })
    expect(await ensureEntityLinksTable()).toBe(true)
    expect(entityLinksReady()).toBe(true)
    expect(query.mock.calls.map(c => String(c[0]))).toEqual(ENTITY_LINKS_DDL)
    query.mockClear()
    await linkMention('e1', 'not-a-report', '2026-12-01T12:00:00.000Z')
    expect(query).not.toHaveBeenCalled()
    await linkMention('e1', REPORT, '2026-12-01T12:00:00.000Z')
    expect(String(query.mock.calls[0]![0])).toMatch(/INSERT INTO entity_signals[\s\S]*ON CONFLICT DO NOTHING/)
    expect(query.mock.calls[0]![1]).toEqual(['e1', REPORT, '2026-12-01T12:00:00.000Z'])
  })

  it("a failed write doesn't fail the mention", async () => {
    query.mockResolvedValue({ rows: [] })
    await ensureEntityLinksTable()
    query.mockRejectedValueOnce(new Error('deadlock detected'))
    await expect(linkMention('e1', REPORT, '2026-12-01T12:00:00.000Z')).resolves.toBeUndefined()
  })
})

describe("the co-occurrence build at the scraper's start", () => {
  it('is left to the 4-hourly run when one ran within 4 hours', async () => {
    const now = Date.parse('2026-12-01T22:00:00Z')
    expect(await coOccurrenceRanWithin(4 * 3_600_000, now)).toBe(false)
    redisStore.set('kg:entity-edges:stats', JSON.stringify({ lastRun: '2026-12-01T19:30:00Z' }))
    expect(await coOccurrenceRanWithin(4 * 3_600_000, now)).toBe(true)
    redisStore.set('kg:entity-edges:stats', JSON.stringify({ lastRun: '2026-12-01T17:30:00Z' }))
    expect(await coOccurrenceRanWithin(4 * 3_600_000, now)).toBe(false)
    redisStore.set('kg:entity-edges:stats', 'not json')
    expect(await coOccurrenceRanWithin(4 * 3_600_000, now)).toBe(false)
  })
})
