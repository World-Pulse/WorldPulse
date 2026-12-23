/**
 * The links table's lasting "complete" mark (Dec 2, 2026: pipeline/entity-links.ts). The copy's runOnce mark in Redis
 * expires after 30 days; without a mark in the database a scraper started after that would rewrite the lists again
 * and copy them a second time.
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
    del: vi.fn(async () => 1),
    on: vi.fn(),
  },
}))
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

type Links = typeof import('../entity-links')
async function fresh(): Promise<Links> {
  vi.resetModules()
  return import('../entity-links')
}
const sqls = () => query.mock.calls.map(c => String(c[0]))

beforeEach(() => {
  query.mockReset(); redisStore.clear()
  query.mockImplementation(async (sql: string) => ({ rows: /obj_description/.test(sql) ? [{ c: null }] : [], rowCount: 0 }))
})

describe('whether the links table holds every entity\'s reports', () => {
  it('is read from the table\'s own mark, with no Redis mark needed', async () => {
    const links = await fresh()
    await links.ensureEntityLinksTable()
    query.mockImplementation(async (sql: string) => ({ rows: /obj_description/.test(sql) ? [{ c: 'complete since 2026-12-02T16:57:45.607Z' }] : [] }))
    expect(await links.linksAuthoritative(Date.now() + 120_000)).toBe(true)
  })

  it('marks the table when only the Redis mark says the copy is done (the copy of Dec 2 finished before the mark)', async () => {
    const links = await fresh()
    await links.ensureEntityLinksTable()
    redisStore.set(links.BACKFILL_DONE_KEY, '2026-12-02T16:57:45Z')
    expect(await links.linksAuthoritative(Date.now() + 120_000)).toBe(true)
    expect(sqls().some(s => /^COMMENT ON TABLE entity_signals IS 'complete since 20\d\d-/.test(s))).toBe(true)
  })

  it('stays false while neither mark is there', async () => {
    const links = await fresh()
    await links.ensureEntityLinksTable()
    expect(await links.linksAuthoritative(Date.now() + 120_000)).toBe(false)
    expect(sqls().some(s => /COMMENT ON TABLE/.test(s))).toBe(false)
  })
})

describe('the copy of the lists', () => {
  const deps = (links: Links, complete: boolean) => {
    const copied: unknown[] = []
    const marked: number[] = []
    return {
      copied, marked,
      deps: {
        ...links.backfillDeps,
        nextEntities: async (after: string) => (after === '' ? [{ id: 'a', n: 3 }] : []),
        copySlice: async (parts: unknown[]) => { copied.push(parts); return 3 },
        countEntities: async () => 1,
        countLinks: async () => 3,
        getCursor: async () => null,
        setCursor: async () => {},
        saveProgress: async () => {},
        loadProgress: async () => null,
        pause: async () => {},
        isComplete: async () => complete,
        markComplete: async () => { marked.push(1) },
      },
    }
  }

  it('copies nothing once the table carries its mark', async () => {
    const links = await fresh()
    const f = deps(links, true)
    expect(await links.backfillEntityLinks(f.deps)).toMatchObject({ done: true, ids_read: 0, links_added: 0 })
    expect(f.copied).toHaveLength(0)
    expect(f.marked).toHaveLength(0)
  })

  it('gives the table its mark when a copy finishes', async () => {
    const links = await fresh()
    const f = deps(links, false)
    expect(await links.backfillEntityLinks(f.deps)).toMatchObject({ done: true, ids_read: 3 })
    expect(f.marked).toHaveLength(1)
  })
})
