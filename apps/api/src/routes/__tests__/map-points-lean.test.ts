/**
 * GET /api/v1/signals/map/points with lean=1 (plan M15, Oct 11, 2026): the
 * World Map's points. With 500 newest-first points, "24 hours" showed about
 * 3 hours; lean points are lighter, up to 3,000, important ones first.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const h = vi.hoisted(() => ({
  calls: [] as Array<{ method: string; args: unknown[] }>,
  rows: [] as unknown[],
  /** statement time limits set for one transaction (lib/long-query.ts) */
  limits: [] as string[],
  kept: null as string | null,
  setex: [] as Array<{ key: string; seconds: number }>,
}))

vi.mock('../../db/redis', () => ({
  redis: {
    get: vi.fn(async () => h.kept),
    setex: vi.fn(async (key: string, seconds: number) => { h.setex.push({ key, seconds }); return 'OK' }),
    set: vi.fn(async () => 'OK'),
    del: vi.fn(async () => 1),
  },
}))
vi.mock('../../middleware/auth', () => ({
  authenticate: (_req: unknown, _rep: unknown, done: () => void) => done(),
  optionalAuth: (_req: unknown, _rep: unknown, done: () => void) => done(),
}))
vi.mock('../../db/postgres', () => {
  function builder() {
    const b: Record<string, unknown> = {}
    for (const m of ['whereNotNull', 'whereIn', 'where', 'whereRaw', 'select', 'orderBy', 'orderByRaw', 'limit']) {
      b[m] = (...args: unknown[]) => { h.calls.push({ method: m, args }); return b }
    }
    b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(h.rows).then(res, rej)
    return b
  }
  const raw = vi.fn((sql: string) => {
    if (/^SET LOCAL statement_timeout/.test(sql)) { h.limits.push(sql); return Promise.resolve({ rows: [] }) }
    return { toString: () => sql, sql }
  })
  const db = Object.assign(vi.fn(() => builder()), {
    raw,
    transaction: vi.fn(async (fn: (trx: unknown) => unknown) => fn(Object.assign(vi.fn(() => builder()), { raw }))),
  })
  return { db }
})

import { registerSignalRoutes, warmWorldMap, startWorldMapWarmer, stopWorldMapWarmer, WORLD_MAP_WARM_MS } from '../signals'
import { redis } from '../../db/redis'

async function app() {
  const server = Fastify({ logger: false })
  await server.register(registerSignalRoutes, { prefix: '/api/v1/signals' })
  return server
}

const selected = () => {
  const select = h.calls.find(c => c.method === 'select')
  return (select?.args[0] as unknown[]).map(c => (typeof c === 'string' ? c : String((c as { sql: string }).sql)))
}

describe('GET /api/v1/signals/map/points', () => {
  beforeEach(() => { h.calls.length = 0; h.rows = [{ id: 'a', lat: 1, lng: 2 }]; h.limits.length = 0; h.kept = null; h.setex.length = 0 })

  it('lean: up to 3,000 light points, critical/high/verified first', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24&limit=3000&lean=1' })
    expect(res.statusCode).toBe(200)
    const cols = selected()
    expect(cols).not.toContain('summary')
    expect(cols).toContain('original_urls[1:1] AS original_urls')
    const ordering = h.calls.filter(c => c.method === 'orderByRaw' || c.method === 'orderBy')
    expect(String(ordering[0].args[0])).toMatch(/severity IN \('critical', 'high'\) OR status = 'verified'/)
    expect(ordering[1].args).toEqual(['created_at', 'desc'])
    expect(h.calls.find(c => c.method === 'limit')?.args[0]).toBe(3000)
  })

  it('without lean: as before (summary, all links, 500 newest)', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24' })
    expect(res.statusCode).toBe(200)
    expect(selected()).toContain('summary')
    expect(h.calls.some(c => c.method === 'orderByRaw')).toBe(false)
    expect(h.calls.find(c => c.method === 'limit')?.args[0]).toBe(500)
  })

  it("leaves out GDELT events titled only with the event label and place (\"Consultation in Moscow\")", async () => {
    await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24&limit=3000&lean=1' })
    const raw = h.calls.find(c => c.method === 'whereRaw' && /gdelt/.test(String(c.args[0])))
    expect(String(raw?.args[0])).toBe("NOT (tags @> ARRAY['gdelt']::text[] AND title ~ ?)")
    const re = new RegExp(String((raw?.args[1] as string[])[0]))
    expect(re.test('Consultation in Moscow, Moskva, Russia')).toBe(true)
    expect(re.test('Armed conflict in Khartoum, Sudan')).toBe(true)
    expect(re.test('Riyadh airport attacked again, evacuated as explosions rock Saudi capital')).toBe(false)
  })

  // Oct 16, 2026: the World Map's first load took 4.6 s against the pool's 5-second limit
  it('makes the points with their own time limit and keeps them', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24&limit=3000&lean=1' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toEqual([{ id: 'a', lat: 1, lng: 2 }])
    expect(res.json().meta.total).toBe(1)
    expect(h.limits.map(s => s.split(';')[0])).toEqual(["SET LOCAL statement_timeout = '30s'"])
    expect(h.setex[0].key).toBe('signals:map:v2:all:all:24:3000:lean')
    expect(h.setex[0].seconds).toBeGreaterThan(15 * 60)
  })

  // Nov 30, 2026, 11:52 AM ET: after a quiet quarter of an hour the World Map's points had expired, and the next
  // visitor's map answered 500 (the query ran past its 30 seconds), then took 30 s
  it("serves the World Map's first load for hours while the next is made; a topic's or a boxed view's for 15 minutes", async () => {
    await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24&limit=3000&lean=1' })
    expect(h.setex[0].seconds).toBe(45 + 6 * 3_600)
    h.setex.length = 0
    await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24&bbox=10,10,20,20' })
    expect(h.setex[0].key).toBe('signals:map:v2:all:all:24:10,10,20,20:500')
    expect(h.setex[0].seconds).toBe(45 + 15 * 60)
    // a topic's or a severity's points vary far more: 15 minutes too
    h.setex.length = 0
    await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24&limit=3000&lean=1&category=conflict' })
    expect(h.setex[0].seconds).toBe(45 + 15 * 60)
  })

  it('serves what is kept at once, two hours old, and makes the next behind it', async () => {
    h.kept = JSON.stringify({ at: Date.now() - 2 * 3_600_000, value: { success: true, data: [{ id: 'old' }], meta: { total: 1, hours: 24, bbox: null, generated_at: 'x' } } })
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24&limit=3000&lean=1' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toEqual([{ id: 'old' }])
  })

  it('serves what is kept at once, without asking the database', async () => {
    h.kept = JSON.stringify({ at: Date.now() - 5_000, value: { success: true, data: [{ id: 'kept' }], meta: { total: 1, hours: 24, bbox: null, generated_at: 'x' } } })
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24&limit=3000&lean=1' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toEqual([{ id: 'kept' }])
    expect(h.calls).toHaveLength(0)
  })

  it('refuses a bad bounding box before anything is asked or kept', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?bbox=10,10,5,5' })
    expect(res.statusCode).toBe(400)
    expect(h.calls).toHaveLength(0)
    expect(h.setex).toHaveLength(0)
  })

  it('refuses more than 3,000', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?limit=5000&lean=1' })
    expect(res.statusCode).toBe(400)
  })
})

// Dec 1, 2026: kept 6 hours, the World Map's first load still lapsed on a quiet day, and the next visitor's map ran
// the query while waiting (30 s on Nov 30, or a 500 past it): it is made ahead of visitors
describe("the World Map's warmer", () => {
  beforeEach(() => { h.calls.length = 0; h.rows = [{ id: 'a', lat: 1, lng: 2 }]; h.limits.length = 0; h.kept = null; h.setex.length = 0 })
  const keptAt = (msAgo: number) => JSON.stringify({ at: Date.now() - msAgo, value: { success: true, data: [{ id: 'old' }], meta: { total: 1, hours: 24, bbox: null, generated_at: 'x' } } })

  it("makes the map's own first ask when nothing is kept, under the key the map and its share picture read", async () => {
    expect(await warmWorldMap()).toBe(true)
    expect(h.setex).toHaveLength(1)
    expect(h.setex[0].key).toBe('signals:map:v2:all:all:24:3000:lean')
    expect(h.setex[0].seconds).toBe(45 + 6 * 3_600)
    // the same points the map asks for: lean, important ones first, 3,000, with their own time limit
    expect(h.calls.find(c => c.method === 'limit')?.args[0]).toBe(3000)
    expect(String(h.calls.find(c => c.method === 'orderByRaw')?.args[0])).toMatch(/severity IN \('critical', 'high'\)/)
    expect(h.limits.map(s => s.split(';')[0])).toEqual(["SET LOCAL statement_timeout = '30s'"])
    // and the map's own ask now finds them kept
    h.kept = keptAt(1_000)
    h.calls.length = 0
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/signals/map/points?hours=24&limit=3000&lean=1' })
    expect(res.statusCode).toBe(200)
    expect(h.calls).toHaveLength(0)
  })

  it('leaves them while visitors keep them newer than 20 minutes', async () => {
    h.kept = keptAt(19 * 60_000)
    expect(await warmWorldMap()).toBe(false)
    expect(h.calls).toHaveLength(0)
    expect(h.setex).toHaveLength(0)
  })

  it('makes them again once older than 20 minutes', async () => {
    h.kept = keptAt(21 * 60_000)
    expect(await warmWorldMap()).toBe(true)
    expect(h.setex[0].key).toBe('signals:map:v2:all:all:24:3000:lean')
  })

  it('leaves them to the process already making them', async () => {
    vi.mocked(redis.set).mockResolvedValueOnce(null as never)
    expect(await warmWorldMap()).toBe(false)
    expect(h.calls).toHaveLength(0)
  })

  it('looks three minutes after the API starts, then every 30 minutes', async () => {
    vi.useFakeTimers()
    try {
      startWorldMapWarmer()
      await vi.advanceTimersByTimeAsync(179_000)
      expect(h.setex).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(h.setex).toHaveLength(1)
      // this test's Redis keeps nothing, so the next look makes them again
      await vi.advanceTimersByTimeAsync(WORLD_MAP_WARM_MS)
      expect(h.setex).toHaveLength(2)
    } finally {
      stopWorldMapWarmer()
      vi.useRealTimers()
    }
  })
})
