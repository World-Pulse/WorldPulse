/**
 * A news feed for other maps (Nov 30, 2026; lib/map-feed.ts): GET /api/v1/public/map-feed answers the verified
 * stories that have a place as GeoJSON, each linking back to its page.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

let rows: Array<Record<string, unknown>> = []
let fail = false
const built: Array<{ sql: string; bindings: unknown[] }> = []

vi.mock('../db/redis', () => ({ redis: { get: async () => null, setex: async () => 'OK' } }))
vi.mock('../db/postgres', () => ({ db: Object.assign(() => ({}), { raw: (s: string) => ({ toString: () => s, sql: s }) }) }))
vi.mock('../lib/categories', () => ({ signalCategories: async () => ['conflict', 'disaster', 'economy'] }))
vi.mock('../lib/stories', () => ({ signalsHaveStoryIds: async () => true }))
vi.mock('../lib/swr-cache', () => ({
  staleWhileRevalidate: async (_key: string, _opts: unknown, make: () => Promise<unknown>) => make(),
}))
// a query builder that notes what it was asked and answers the rows
function builder() {
  const calls: Array<[string, unknown[]]> = []
  const b: Record<string, unknown> = {}
  for (const m of ['where', 'whereNotNull', 'whereRaw', 'select', 'orderBy', 'limit']) {
    b[m] = (...args: unknown[]) => { calls.push([m, args]); return b }
  }
  b.then = (ok: (v: unknown) => unknown) => {
    built.push({ sql: calls.map(([m, a]) => `${m}(${JSON.stringify(a)})`).join(' '), bindings: [] })
    return Promise.resolve(rows).then(ok)
  }
  return b
}
vi.mock('../lib/long-query', () => ({
  longQuery: async (_seconds: number, run: (trx: unknown) => Promise<unknown>) => {
    if (fail) throw new Error('canceling statement due to statement timeout')
    return run(() => builder())
  },
}))

import Fastify from 'fastify'
import { registerPublicRoutes } from '../routes/public'
import { boundedNumber, mapFeed, mapFeedFeature } from '../lib/map-feed'

async function app() {
  const a = Fastify()
  await a.register(registerPublicRoutes, { prefix: '/api/v1/public' })
  return a
}

const ROW = {
  id: 'f912dadb-99b9-4dd6-8e35-d767f942e5c0', title: 'Iran says third oil tanker caught fire after hitting mine in Strait of Hormuz',
  category: 'conflict', severity: 'high', location_name: 'Strait of Hormuz', country_code: 'ir', source_count: 7,
  created_at: new Date('2026-11-30T01:20:00Z'), lng: 56.2512345678, lat: 26.5687654321,
}

beforeEach(() => { rows = [ROW]; fail = false; built.length = 0 })

describe('GET /api/v1/public/map-feed', () => {
  it('answers GeoJSON any map can load: a point per story, linking back to its page', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/public/map-feed' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('application/geo+json')
    expect(res.headers['access-control-allow-origin']).toBe('*')
    expect(res.headers['cache-control']).toBe('public, max-age=60')
    const feed = res.json()
    expect(feed).toMatchObject({ type: 'FeatureCollection', name: 'WorldPulse verified stories', hours: 24, count: 1 })
    expect(feed.attribution).toContain('WorldPulse')
    expect(feed.features[0]).toEqual({
      type: 'Feature', id: ROW.id,
      geometry: { type: 'Point', coordinates: [56.25123, 26.56877] },
      properties: {
        title: ROW.title, category: 'conflict', severity: 'high', outlets: 7, place: 'Strait of Hormuz', country: 'IR',
        published_at: '2026-11-30T01:20:00.000Z',
        url: `https://world-pulse.io/signals/${ROW.id}?utm_source=map-feed&utm_medium=feed`, source: 'WorldPulse',
      },
    })
  })

  it('asks for verified stories with a place in the window, newest first, without the headlines the map leaves out', async () => {
    await (await app()).inject({ method: 'GET', url: '/api/v1/public/map-feed?hours=6&limit=50&category=disaster' })
    const q = built[0]!.sql
    expect(q).toContain('where(["status","verified"])')
    expect(q).toContain('whereNotNull(["location"])')
    expect(q).toContain("INTERVAL '6 hours'")
    expect(q).toContain('gdelt')
    expect(q).toContain('orderBy(["created_at","desc"])')
    expect(q).toContain('limit([50])')
    expect(q).toContain('where(["category","disaster"])')
  })

  it('keeps hours and limit within bounds, and turns an unknown category away', async () => {
    const a = await app()
    const wide = await a.inject({ method: 'GET', url: '/api/v1/public/map-feed?hours=500&limit=99999' })
    expect(wide.json().hours).toBe(72)
    expect(built[0]!.sql).toContain('limit([1000])')
    const bad = await a.inject({ method: 'GET', url: '/api/v1/public/map-feed?category=politics' })
    expect(bad.statusCode).toBe(400)
    expect(bad.json().error).toContain('category must be one of: conflict, disaster, economy')
  })

  it('says so, without a server error, when the database is too slow', async () => {
    fail = true
    const res = await (await app()).inject({ method: 'GET', url: '/api/v1/public/map-feed' })
    expect(res.statusCode).toBe(503)
  })
})

describe('mapFeedFeature', () => {
  it('leaves out a story without a usable place or headline', () => {
    expect(mapFeedFeature({ ...ROW, lng: null })).toBeNull()
    expect(mapFeedFeature({ ...ROW, lat: 95 })).toBeNull()
    expect(mapFeedFeature({ ...ROW, lng: 0, lat: 0 })).toBeNull()
    expect(mapFeedFeature({ ...ROW, title: '  ' })).toBeNull()
    expect(mapFeedFeature({ ...ROW, id: null })).toBeNull()
  })

  it('counts at least one outlet, and a country only as a two-letter code', () => {
    expect(mapFeedFeature({ ...ROW, source_count: null })!.properties.outlets).toBe(1)
    expect(mapFeedFeature({ ...ROW, country_code: 'XKX' })!.properties.country).toBeNull()
    expect(mapFeed([ROW, { ...ROW, lat: null }], 24).count).toBe(1)
  })

  it('bounds numbers', () => {
    expect(boundedNumber(undefined, 24, 1, 72)).toBe(24)
    expect(boundedNumber('abc', 24, 1, 72)).toBe(24)
    expect(boundedNumber(0, 24, 1, 72)).toBe(1)
    expect(boundedNumber(6.4, 24, 1, 72)).toBe(6)
  })
})
