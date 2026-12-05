/**
 * The site's source count holds feeds taken out of the list (Dec 4, 2026): Money.pl and AMI English came out on Dec 3
 * and "sources read" stayed at 1,453, because a source joins scraper:health:index when it first reports and nothing
 * took it out. noteRemovedFeeds counts them for /ops-status.json, and prunes them once PRUNE_REMOVED_FEEDS is on.
 */
import { describe, it, expect, vi } from 'vitest'
import type Redis from 'ioredis'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { noteRemovedFeeds, REMOVED_FEED_IDS, NEWS_SOURCE_REGISTRY, REMOVED_FEEDS_KEY, REGISTRY_IDS_KEY, REMOVED_NOTE_KEY,
  PRUNE_REMOVED_FEEDS } = await import('../news-rss')

function fakeRedis() {
  const sets = new Map<string, Set<string>>()
  const strings = new Map<string, string>()
  const hashes = new Map<string, Record<string, string>>()
  const set = (k: string) => { if (!sets.has(k)) sets.set(k, new Set()); return sets.get(k)! }
  return {
    sets, strings, hashes,
    smembers: async (k: string) => [...(sets.get(k) ?? [])],
    sismember: async (k: string, m: string) => (sets.get(k)?.has(m) ? 1 : 0),
    sadd: async (k: string, ...m: string[]) => { const s = set(k); const n = s.size; m.forEach(x => s.add(x)); return s.size - n },
    srem: async (k: string, ...m: string[]) => { const s = set(k); let n = 0; m.forEach(x => { if (s.delete(x)) n++ }); return n },
    del: async (...keys: string[]) => {
      let n = 0
      for (const k of keys) if (sets.delete(k) || strings.delete(k) || hashes.delete(k)) n++
      return n
    },
    set: async (k: string, v: string) => { strings.set(k, v); return 'OK' },
  }
}

describe('feeds no longer listed, in the site\'s source count (Dec 4, 2026)', () => {
  it('lists none that is still read, and the ones taken out on Dec 3', () => {
    const live = new Set(NEWS_SOURCE_REGISTRY.map(s => s.id))
    expect(REMOVED_FEED_IDS.filter(id => live.has(id))).toEqual([])
    expect(REMOVED_FEED_IDS).toContain('money-pl')
    expect(REMOVED_FEED_IDS).toContain('ami-mauritania-en')
    expect(new Set(REMOVED_FEED_IDS).size).toBe(REMOVED_FEED_IDS.length)
  })

  it('counts the removed feeds the site still holds, without touching them, while pruning is off', async () => {
    const r = fakeRedis()
    await r.sadd('scraper:health:index', 'kept-feed', 'money-pl', 'ami-mauritania-en', 'usgs')
    r.hashes.set('scraper:health:money-pl', { last_seen: '2026-12-01T00:00:00Z' })
    const out = await noteRemovedFeeds(r as unknown as Redis, ['kept-feed'], false, new Date('2026-12-04T13:00:00Z'))
    expect(out.counted).toBe(2)
    expect(out.pruned).toBe(0)
    expect(out.removed).toBe(REMOVED_FEED_IDS.length)
    expect(await r.smembers('scraper:health:index')).toHaveLength(4)
    expect(r.hashes.has('scraper:health:money-pl')).toBe(true)
    const note = JSON.parse(r.strings.get(REMOVED_NOTE_KEY)!)
    expect(note).toEqual({ at: '2026-12-04T13:00:00.000Z', removed: REMOVED_FEED_IDS.length, counted: 2, pruned: 0,
      ids: ['ami-mauritania-en', 'money-pl'] })
    expect(await r.smembers(REGISTRY_IDS_KEY)).toEqual(['kept-feed'])
  })

  it('prunes them when asked, and leaves the sources that are not feeds (the data feeds) alone', async () => {
    const r = fakeRedis()
    await r.sadd('scraper:health:index', 'kept-feed', 'money-pl', 'usgs', 'firms')
    r.hashes.set('scraper:health:money-pl', { last_seen: '2026-12-01T00:00:00Z' })
    r.hashes.set('scraper:health:usgs', { last_seen: '2026-12-04T12:00:00Z' })
    const out = await noteRemovedFeeds(r as unknown as Redis, ['kept-feed'], true)
    expect(out).toEqual({ removed: REMOVED_FEED_IDS.length, counted: 0, pruned: 1 })
    expect((await r.smembers('scraper:health:index')).sort()).toEqual(['firms', 'kept-feed', 'usgs'])
    expect(r.hashes.has('scraper:health:money-pl')).toBe(false)
    expect(r.hashes.has('scraper:health:usgs')).toBe(true)
    expect(JSON.parse(r.strings.get(REMOVED_NOTE_KEY)!)).toMatchObject({ counted: 0, pruned: 1, ids: [] })
  })

  it('finds what a later deploy takes out from the list of the start before, and remembers it after', async () => {
    const r = fakeRedis()
    await noteRemovedFeeds(r as unknown as Redis, ['feed-a', 'feed-b'], false)
    await r.sadd('scraper:health:index', 'feed-a', 'feed-b')
    // the next deploy drops feed-b
    expect(await noteRemovedFeeds(r as unknown as Redis, ['feed-a'], false)).toMatchObject({ counted: 1 })
    expect(await r.smembers(REMOVED_FEEDS_KEY)).toContain('feed-b')
    // and the one after still knows it, though the start before no longer listed it
    expect(await noteRemovedFeeds(r as unknown as Redis, ['feed-a', 'feed-c'], true)).toMatchObject({ pruned: 1 })
    expect(await r.smembers('scraper:health:index')).toEqual(['feed-a'])
    // a feed added back is never pruned
    await r.sadd('scraper:health:index', 'feed-b')
    expect(await noteRemovedFeeds(r as unknown as Redis, ['feed-a', 'feed-b'], true)).toMatchObject({ pruned: 0 })
    expect((await r.smembers('scraper:health:index')).sort()).toEqual(['feed-a', 'feed-b'])
  })

  it('prunes at each start from Dec 4, once that day\'s two sweeps had been read (Devon: count only what is still read)', () => {
    expect(PRUNE_REMOVED_FEEDS).toBe(true)
  })

  it('does nothing when the list it is given is empty', async () => {
    const r = fakeRedis()
    await r.sadd('scraper:health:index', 'money-pl')
    expect(await noteRemovedFeeds(r as unknown as Redis, [], true)).toEqual({ removed: 0, counted: 0, pruned: 0 })
    expect(await r.smembers('scraper:health:index')).toEqual(['money-pl'])
  })
})
