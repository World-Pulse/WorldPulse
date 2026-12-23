/**
 * Privacy-safe counters (Nov 30, 2026; lib/counts.ts): POST /api/v1/public/count/<name> adds one to the day's total
 * for a listed name, from readers' browsers on world-pulse.io pages only, and keeps nothing else.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const hashes = new Map<string, Record<string, number>>()
const ttls = new Map<string, number>()
let broken = false
vi.mock('../db/redis', () => ({
  redis: {
    get: async () => null,
    setex: async () => 'OK',
    multi: () => {
      const ops: Array<() => void> = []
      const m = {
        hincrby: (k: string, f: string, n: number) => { ops.push(() => { const h = hashes.get(k) ?? {}; h[f] = (h[f] ?? 0) + n; hashes.set(k, h) }); return m },
        expire: (k: string, s: number) => { ops.push(() => ttls.set(k, s)); return m },
        exec: async () => { if (broken) throw new Error('Redis is down'); ops.forEach(o => o()); return [] },
      }
      return m
    },
  },
}))
vi.mock('../db/postgres', () => ({ db: Object.assign(() => ({}), { raw: (s: string) => s }) }))
vi.mock('../lib/categories', () => ({ signalCategories: async () => ['conflict'] }))
vi.mock('../lib/stories', () => ({ signalsHaveStoryIds: async () => true }))

import Fastify from 'fastify'
import { registerPublicRoutes } from '../routes/public'
import { COUNT_NAMES, COUNTS_KEEP_S, countsKey, countUse, isCountName } from '../lib/counts'

async function app() {
  const a = Fastify()
  await a.register(registerPublicRoutes, { prefix: '/api/v1/public' })
  return a
}

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'
const fromSite = { origin: 'https://world-pulse.io', 'user-agent': BROWSER }
const today = () => hashes.get(countsKey()) ?? {}

beforeEach(() => { hashes.clear(); ttls.clear(); broken = false })

describe('POST /api/v1/public/count/:name', () => {
  it("adds one to the day's total for the name, kept 400 days, and answers nothing", async () => {
    const a = await app()
    const first = await a.inject({ method: 'POST', url: '/api/v1/public/count/map.dot', headers: fromSite })
    await a.inject({ method: 'POST', url: '/api/v1/public/count/map.dot', headers: fromSite })
    await a.inject({ method: 'POST', url: '/api/v1/public/count/share.copy.under-reported', headers: fromSite })
    expect(first.statusCode).toBe(204)
    expect(first.body).toBe('')
    expect(first.headers['cache-control']).toBe('no-store')
    expect(today()).toEqual({ 'map.dot': 2, 'share.copy.under-reported': 1 })
    expect(ttls.get(countsKey())).toBe(COUNTS_KEEP_S)
    expect(COUNTS_KEEP_S).toBe(400 * 86_400)
  })

  it("counts only readers' browsers on world-pulse.io pages: not other sites, scripts, bots or our own checks", async () => {
    const a = await app()
    const ask = (headers: Record<string, string>) => a.inject({ method: 'POST', url: '/api/v1/public/count/map.visit', headers })
    for (const headers of [
      { 'user-agent': BROWSER },                                                     // no page: a script
      { origin: 'https://example.com', 'user-agent': BROWSER },                      // another website
      { origin: 'https://world-pulse.io', 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' },
      { origin: 'https://world-pulse.io', 'user-agent': 'Mozilla/5.0 HeadlessChrome/158.0.0.0' },
      { origin: 'https://world-pulse.io', 'user-agent': 'WorldPulse-Autopilot/1.0 (checks)' },
    ]) {
      expect((await ask(headers)).statusCode).toBe(204)
    }
    expect(today()).toEqual({})
    // the site's www address and a page's Referer (no Origin) are the site too
    await ask({ origin: 'https://www.world-pulse.io', 'user-agent': BROWSER })
    await ask({ referer: 'https://world-pulse.io/map', 'user-agent': BROWSER })
    expect(today()).toEqual({ 'map.visit': 2 })
  })

  it("counts only the listed names, and answers a name that isn't listed the same way", async () => {
    const a = await app()
    for (const name of ['map.anything', 'share.copy.signals', 'map.layer.unknown-layer', 'x'.repeat(90), 'count:2026-11-30']) {
      const res = await a.inject({ method: 'POST', url: `/api/v1/public/count/${encodeURIComponent(name)}`, headers: fromSite })
      expect(res.statusCode).toBe(204)
    }
    // past 100 characters Fastify itself turns the address away
    expect((await a.inject({ method: 'POST', url: `/api/v1/public/count/${'x'.repeat(300)}`, headers: fromSite })).statusCode).toBe(414)
    expect(today()).toEqual({})
  })

  it('never fails when Redis does', async () => {
    broken = true
    const res = await (await app()).inject({ method: 'POST', url: '/api/v1/public/count/map.story', headers: fromSite })
    expect(res.statusCode).toBe(204)
    expect(await countUse({ multi: () => { throw new Error('down') } } as never, 'map.story')).toBe(false)
  })
})

describe('the names counted', () => {
  it('each page with a share menu, the map events, and every map layer', () => {
    expect(isCountName('share.copy.story')).toBe(true)
    expect(isCountName('share.picture.week')).toBe(true)
    expect(isCountName('map.crisis')).toBe(true)
    expect(isCountName('map.layer.under-reported')).toBe(true)
    expect(isCountName('map.layer.travel')).toBe(true)
    expect(isCountName('map.layer.disaster-maps')).toBe(true)
    expect(isCountName('map.layer.')).toBe(false)
    expect(isCountName(undefined)).toBe(false)
    // the search box, and a TV channel's player that wouldn't play (Dec 9, 2026)
    expect(isCountName('map.find')).toBe(true)
    expect(isCountName('live.fail.cna')).toBe(true)
    expect(isCountName('live.fail.somewhere-else')).toBe(false)
    // the live video cameras: a stream played, and a camera's player that wouldn't play (Dec 9, 2026)
    expect(isCountName('map.livecam')).toBe(true)
    expect(isCountName('live.fail.cam-times-square')).toBe(true)
    // the link check (Dec 13, 2026): visits, links checked, stories found, and taps on the home page's button
    expect(isCountName('check.visit')).toBe(true)
    expect(isCountName('check.run')).toBe(true)
    expect(isCountName('check.found')).toBe(true)
    expect(isCountName('check.home')).toBe(true)
    expect(isCountName('check.url')).toBe(false)
    // a bounded list: a day's hash can't grow past it
    expect(COUNT_NAMES.size).toBeLessThan(150)
  })

  it("a day's key is its UTC date", () => {
    expect(countsKey(new Date('2026-11-30T04:59:00Z'))).toBe('count:2026-11-30')
  })
})
