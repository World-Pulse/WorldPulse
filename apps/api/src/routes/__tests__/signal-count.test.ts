/**
 * GET /api/v1/signals/count: besides the totals, the last 24 hours'
 * verified signals, countries and outlets, so the home page's right column
 * shows live figures (plan P7, Oct 11, 2026: "99.9% uptime", "195 nations"
 * and "300+ sources" were typed in, and "Cross-source verified: 100%" was
 * the share of signals not flagged as AI slop).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const h = vi.hoisted(() => ({
  calls: [] as Array<{ method: string; args: unknown[] }>,
  kept: {} as Record<string, string>,
}))

vi.mock('../../db/redis', () => ({ redis: {
  get: vi.fn(async (key: string) => h.kept[key] ?? null),
  setex: vi.fn(async (key: string, _ttl: number, value: string) => { h.kept[key] = value; return 'OK' }),
  set: vi.fn(async () => 'OK'),
  del: vi.fn(async () => 1),
} }))
vi.mock('../../middleware/auth', () => ({
  authenticate: (_req: unknown, _rep: unknown, done: () => void) => done(),
  optionalAuth: (_req: unknown, _rep: unknown, done: () => void) => done(),
}))
vi.mock('../../db/postgres', () => {
  function builder() {
    const own: string[] = []
    let firstRow: unknown = null
    const b: Record<string, unknown> = {}
    for (const m of ['whereIn', 'where', 'whereRaw', 'select', 'groupBy', 'count', 'orderByRaw', 'orderBy', 'limit']) {
      b[m] = (...args: unknown[]) => { own.push(m); h.calls.push({ method: m, args }); return b }
    }
    b.first = (...args: unknown[]) => {
      h.calls.push({ method: 'first', args })
      firstRow = { verified: 413, countries: 152, outlets: 980 }
      return b
    }
    b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
      const value = firstRow
        ?? (own.includes('groupBy') ? [{ severity: 'high', count: '5' }, { severity: 'low', count: '7' }] : [{ count: '6127' }])
      return Promise.resolve(value).then(res, rej)
    }
    return b
  }
  const raw = vi.fn((sql: string, bindings?: unknown[]) => {
    h.calls.push({ method: 'raw', args: [sql] })
    return Object.assign(Promise.resolve(), { toString: () => sql, sql, bindings })
  })
  const db = Object.assign(vi.fn(() => builder()), {
    raw,
    // The counts run in one transaction with their own time limit
    transaction: vi.fn(async (fn: (trx: unknown) => unknown) => fn(Object.assign(vi.fn(() => builder()), { raw }))),
  })
  return { db }
})

import { registerSignalRoutes } from '../signals'
import { COUNTED_CODES } from '../../lib/counted-places'

describe('GET /api/v1/signals/count', () => {
  beforeEach(() => { h.calls.length = 0; h.kept = {} })

  it("adds the last 24 hours' verified signals, countries and outlets", async () => {
    const server = Fastify({ logger: false })
    await server.register(registerSignalRoutes, { prefix: '/api/v1/signals' })
    const res = await server.inject({ method: 'GET', url: '/api/v1/signals/count' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toMatchObject({
      total: 6127, last24h: 6127, lastHour: 6127,
      verified24h: 413, countries24h: 152, outlets24h: 980,
      bySeverity: { high: 5, low: 7 },
    })

    // One query for the day's figures; the outlet is the website of each signal's article
    const first = h.calls.find(c => c.method === 'first')
    const raws = (first?.args ?? []) as Array<{ sql: string; bindings?: unknown[] }>
    expect(raws.map(r => r.sql).join(' ')).toMatch(/FILTER \(WHERE status = 'verified'\).*count\(DISTINCT upper\(country_code\)\) FILTER \(WHERE upper\(country_code\) = ANY\(\?::text\[\]\)\).*original_urls\[1\]/)
    // only the 202 places the coverage map counts, so the day's countries never pass what the site says it covers (Nov 12, 2026)
    expect(raws[1]?.bindings).toEqual([COUNTED_CODES])
    expect(COUNTED_CODES).toHaveLength(202)
    // the address pattern goes to Postgres as a value (a "?" in knex's SQL is a placeholder)
    expect(raws[2]?.bindings).toEqual(['^https?://([^/:?#]+)', '^www\\.'])
  })

  it('counts with longer time limits than the 5-second default, each inside its transaction', async () => {
    const server = Fastify({ logger: false })
    await server.register(registerSignalRoutes, { prefix: '/api/v1/signals' })
    const res = await server.inject({ method: 'GET', url: '/api/v1/signals/count' })
    expect(res.statusCode).toBe(200)
    const limits = h.calls.filter(c => c.method === 'raw' && /SET LOCAL statement_timeout/.test(String(c.args[0])))
      .map(c => String(c.args[0]).match(/'(\d+)s'/)?.[1])
    // the whole-table counts (about 50 s), the day's and hour's counts, and the day's verified, countries and outlets
    expect(limits.sort()).toEqual(['180', '60', '60'])
  })

  it('serves the kept counts at once, without counting again', async () => {
    h.kept['signals:count:all:v1'] = JSON.stringify({ at: Date.now(), value: { total: 9, bySeverity: { high: 2 } } })
    h.kept['signals:count:day:v2'] = JSON.stringify({ at: Date.now(), value: { last24h: 1, lastHour: 0 } })
    h.kept['signals:count:reach:v1'] = JSON.stringify({ at: Date.now(), value: { verified24h: 1, countries24h: 1, outlets24h: 1 } })
    const server = Fastify({ logger: false })
    await server.register(registerSignalRoutes, { prefix: '/api/v1/signals' })
    const res = await server.inject({ method: 'GET', url: '/api/v1/signals/count' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toMatchObject({ total: 9, last24h: 1, verified24h: 1, bySeverity: { high: 2 } })
    expect(h.calls.length).toBe(0)
  })
})

describe('kept longer (Dec 8, 2026: the database spent 2 to 5.5 s on each of these, every minute or more)', () => {
  beforeEach(() => { h.calls.length = 0; h.kept = {} })
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)) }

  it("counts the day's verified reports, countries and outlets every 10 minutes; the day's and hour's counts every minute", async () => {
    const twoMinutesAgo = Date.now() - 2 * 60_000
    h.kept['signals:count:all:v1'] = JSON.stringify({ at: Date.now(), value: { total: 9, bySeverity: { high: 2 } } })
    h.kept['signals:count:day:v2'] = JSON.stringify({ at: twoMinutesAgo, value: { last24h: 1, lastHour: 0 } })
    h.kept['signals:count:reach:v1'] = JSON.stringify({ at: twoMinutesAgo, value: { verified24h: 1, countries24h: 1, outlets24h: 1 } })
    const server = Fastify({ logger: false })
    await server.register(registerSignalRoutes, { prefix: '/api/v1/signals' })
    const res = await server.inject({ method: 'GET', url: '/api/v1/signals/count' })
    expect(res.json().data).toMatchObject({ total: 9, last24h: 1, lastHour: 0, verified24h: 1, countries24h: 1, outlets24h: 1 })
    await flush()
    // the counts are made again in the background; the reach isn't (no .first(): its one-row query)
    expect(h.calls.some(c => c.method === 'count')).toBe(true)
    expect(h.calls.some(c => c.method === 'first')).toBe(false)
    expect(JSON.parse(h.kept['signals:count:day:v2']!).value).toEqual({ last24h: 6127, lastHour: 6127 })
  })

  it('counts every report, and by severity, every 6 hours (Dec 9, 2026: each reads the whole table)', async () => {
    const value = { total: 9, bySeverity: { high: 2 } }
    h.kept['signals:count:all:v1'] = JSON.stringify({ at: Date.now() - 5 * 3_600_000, value })
    h.kept['signals:count:day:v2'] = JSON.stringify({ at: Date.now(), value: { last24h: 1, lastHour: 0 } })
    h.kept['signals:count:reach:v1'] = JSON.stringify({ at: Date.now(), value: { verified24h: 1, countries24h: 1, outlets24h: 1 } })
    const server = Fastify({ logger: false })
    await server.register(registerSignalRoutes, { prefix: '/api/v1/signals' })
    expect((await server.inject({ method: 'GET', url: '/api/v1/signals/count' })).json().data).toMatchObject({ total: 9 })
    await flush()
    expect(h.calls).toEqual([])                                   // 5 hours old: not counted again
    h.kept['signals:count:all:v1'] = JSON.stringify({ at: Date.now() - 7 * 3_600_000, value })
    expect((await server.inject({ method: 'GET', url: '/api/v1/signals/count' })).json().data).toMatchObject({ total: 9 })
    await flush()
    expect(h.calls.some(c => c.method === 'groupBy')).toBe(true)  // 7 hours old: counted again in the background
    expect(JSON.parse(h.kept['signals:count:all:v1']!).value).toEqual({ total: 6127, bySeverity: { high: 5, low: 7 } })
  })

  it("keeps the ticker's headlines 2 minutes: the next request isn't made again", async () => {
    const server = Fastify({ logger: false })
    await server.register(registerSignalRoutes, { prefix: '/api/v1/signals' })
    expect((await server.inject({ method: 'GET', url: '/api/v1/signals/headlines' })).json().success).toBe(true)
    expect(h.calls.filter(c => c.method === 'orderByRaw')).toHaveLength(1)
    expect(h.kept['signals:headlines:v2']).toBeDefined()
    expect((await server.inject({ method: 'GET', url: '/api/v1/signals/headlines' })).json().success).toBe(true)
    expect(h.calls.filter(c => c.method === 'orderByRaw')).toHaveLength(1)
  })
})
