/**
 * GET /api/v1/maritime/live: ships in the main straits right now, from the
 * fleet the scraper keeps in Redis (aisstream.io; Oct 19, 2026, PLAN M39).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const mockRedis = { get: vi.fn(), set: vi.fn(async () => 'OK') }
vi.mock('../../db/redis', () => ({ get redis() { return mockRedis } }))
vi.mock('../../db/postgres', () => ({ db: {} }))
vi.mock('../../middleware/auth', () => ({
  authenticate: (_req: unknown, _rep: unknown, done: () => void) => done(),
  optionalAuth: (_req: unknown, _rep: unknown, done: () => void) => done(),
}))

import { AIS_DETAILS_KEY, AIS_LIVE_KEY, AIS_WANTED_KEY, AIS_WORLD_KEY, SHIP_VIEW_FIELDS, forgetWorldFleet, liveShipsGeoJson, registerMaritimeRoutes, sayWorldWanted, shipKind } from '../maritime'

const ship = (o: Record<string, unknown> = {}) => ({
  mmsi: '353136000', name: 'EVER GIVEN', lat: 26.51234, lon: 56.34567, sog: 12.3, cog: 87.5, heading: 88,
  nav: 0, type: 84, dest: 'FUJAIRAH', area: 'Strait of Hormuz', at: Date.parse('2026-10-20T03:00:00Z'), ...o,
})

async function buildApp() {
  const app = Fastify({ logger: false })
  await app.register(registerMaritimeRoutes, { prefix: '/api/v1/maritime' })
  return app
}

describe('live ships', () => {
  beforeEach(() => { vi.clearAllMocks(); forgetWorldFleet() })

  it('names what a ship is from its AIS type', () => {
    expect([84, 71, 60, 30, 35, 55, 52, null].map(shipKind)).toEqual(['tanker', 'cargo', 'passenger', 'fishing', 'military', 'military', 'other', 'other'])
  })

  it('maps the fleet to GeoJSON, positions rounded to about 100 m', () => {
    const [f] = liveShipsGeoJson({ ships: [ship() as never] })
    expect(f!.geometry.coordinates).toEqual([56.346, 26.512])
    expect(f!.properties).toMatchObject({ mmsi: '353136000', name: 'EVER GIVEN', kind: 'tanker', sog: 12.3, dest: 'FUJAIRAH', seen: '2026-10-20T03:00:00.000Z' })
    expect(liveShipsGeoJson(null)).toEqual([])
  })

  it('GET /live serves the fleet the scraper wrote', async () => {
    mockRedis.get.mockResolvedValue(JSON.stringify({ at: '2026-10-20T03:00:30.000Z', connected: true, areas: [{ name: 'Strait of Hormuz', ships: 1 }], ships: [ship()] }))
    const res = await (await buildApp()).inject({ method: 'GET', url: '/api/v1/maritime/live' })
    expect(mockRedis.get).toHaveBeenCalledWith(AIS_LIVE_KEY)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('public, max-age=30')
    const body = res.json()
    expect(body).toMatchObject({ available: true, connected: true, source: 'aisstream.io', type: 'FeatureCollection' })
    expect(body.features).toHaveLength(1)
  })

  it('GET /live says when there is no live feed (no key yet), with no ships', async () => {
    mockRedis.get.mockResolvedValue(null)
    const res = await (await buildApp()).inject({ method: 'GET', url: '/api/v1/maritime/live' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ available: false, connected: false, features: [] })
  })
})

// ── Ships worldwide (Dec 1, 2026) ─────────────────────────────────────────────

/** The scraper's world snapshot (apps/scraper/src/sources/ais.ts worldSnapshot), rows most notable first */
const FIELDS = ['mmsi', 'lon', 'lat', 'sog', 'cog', 'heading', 'nav', 'type', 'name', 'len', 'at', 'rank']
/** …and its details snapshot (detailsSnapshot), for the pop-ups */
const DETAIL_FIELDS = ['mmsi', 'dest', 'eta', 'beam', 'draught', 'imo', 'call', 'area']
const values = (mmsi: string, lon: number, lat: number, o: Partial<Record<string, unknown>> = {}): Record<string, unknown> => ({
  mmsi, lon, lat, sog: 11.5, cog: 90, heading: 91, nav: 0, type: 84, name: `SHIP ${mmsi}`, dest: 'ROTTERDAM',
  len: 250, beam: 44, draught: 12.1, eta: '12-03 14:30', imo: 9811000, call: 'H3RC', area: null, at: 1_796_000_000, rank: 60, ...o,
})
const row = (mmsi: string, lon: number, lat: number, o: Partial<Record<string, unknown>> = {}, fields = FIELDS) => {
  const v = values(mmsi, lon, lat, o)
  return fields.map(f => v[f])
}
const world = (rows: unknown[][], o: Record<string, unknown> = {}) => JSON.stringify({
  at: '2026-12-01T12:00:00.000Z', connected: true, mode: 'world', note: null, per_minute: 9000, total: rows.length,
  kinds: { tanker: rows.length }, fields: FIELDS, rows, ...o,
})
const detailsOf = (rows: unknown[][]) => JSON.stringify({ at: '2026-12-01T12:00:00.000Z', fields: DETAIL_FIELDS, rows })

describe('ships worldwide', () => {
  beforeEach(() => { vi.clearAllMocks(); forgetWorldFleet() })

  it('scope=world: every ship in the view, as compact rows the map reads by their field names', async () => {
    mockRedis.get.mockImplementation(async (k: string) => (k === AIS_WORLD_KEY ? world([
      row('353136000', 56.3, 26.5, { area: 'Strait of Hormuz', type: 35, rank: 90 }),
      row('244000000', 4.0, 51.9),                       // Rotterdam
      row('366000000', -74.0, 40.6, { type: 70 }),       // New York
    ]) : null))
    const res = await (await buildApp()).inject({ method: 'GET', url: '/api/v1/maritime/live?scope=world&bbox=-20,30,40,60' })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body).toMatchObject({ available: true, connected: true, mode: 'world', total: 3, in_view: 1, shown: 1, fields: [...SHIP_VIEW_FIELDS] })
    expect(body.ships).toEqual([['244000000', 4, 51.9, 'tanker', 91, 90, 11.5, 0, 250, 'SHIP 244000000']])
    // no bbox: the whole world, most notable first
    const all = (await (await buildApp()).inject({ method: 'GET', url: '/api/v1/maritime/live?scope=world' })).json()
    expect(all.ships.map((s: unknown[]) => s[0])).toEqual(['353136000', '244000000', '366000000'])
    expect(all.ships[0][3]).toBe('military')
  })

  it('scope=world: a view across the date line, and a limit spread over the view', async () => {
    const rows = [
      ...Array.from({ length: 50 }, (_, i) => row(`2${String(i).padStart(8, '0')}`, 1 + i * 0.001, 1, { rank: 50 })),   // a crowd in one place
      row('300000001', 170, 10, { rank: 10 }), row('300000002', -170, 10, { rank: 10 }), row('300000003', 120, 10, { rank: 10 }),
    ]
    mockRedis.get.mockResolvedValue(world(rows))
    const app = await buildApp()
    const dateLine = (await app.inject({ method: 'GET', url: '/api/v1/maritime/live?scope=world&bbox=160,-10,200,20' })).json()
    expect(dateLine.ships.map((s: unknown[]) => s[0]).sort()).toEqual(['300000001', '300000002'])
    const spread = (await app.inject({ method: 'GET', url: '/api/v1/maritime/live?scope=world&limit=6' })).json()
    expect(spread).toMatchObject({ in_view: 53, shown: 6 })
    // the quiet ships far from the crowd still show
    expect(spread.ships.map((s: unknown[]) => s[0])).toEqual(expect.arrayContaining(['300000001', '300000002', '300000003']))
  })

  it('scope=world: says when the feed is resting on the straits, and when there is none', async () => {
    mockRedis.get.mockResolvedValue(world([row('353136000', 56.3, 26.5)], { mode: 'straits', note: "handling the world's ships took 14% of a core" }))
    const resting = (await (await buildApp()).inject({ method: 'GET', url: '/api/v1/maritime/live?scope=world' })).json()
    expect(resting).toMatchObject({ mode: 'straits', note: expect.stringContaining('core') })
    forgetWorldFleet()
    mockRedis.get.mockResolvedValue(null)
    const none = (await (await buildApp()).inject({ method: 'GET', url: '/api/v1/maritime/live?scope=world' })).json()
    expect(none).toMatchObject({ available: false, ships: [], total: 0 })
  })

  it('the default answer is still the straits, as GeoJSON', async () => {
    mockRedis.get.mockImplementation(async (k: string) => (k === AIS_LIVE_KEY ? JSON.stringify({ at: 'x', connected: true, areas: [], ships: [ship()] }) : world([])))
    const body = (await (await buildApp()).inject({ method: 'GET', url: '/api/v1/maritime/live' })).json()
    expect(body).toMatchObject({ type: 'FeatureCollection', available: true })
    expect(body.features).toHaveLength(1)
  })

  it('GET /ship/:mmsi: everything known about one ship, for its pop-up (its details from the details snapshot)', async () => {
    mockRedis.get.mockImplementation(async (k: string) => (
      k === AIS_WORLD_KEY ? world([row('353136000', 56.3, 26.5)])
        : k === AIS_DETAILS_KEY ? detailsOf([row('353136000', 56.3, 26.5, { area: 'Strait of Hormuz' }, DETAIL_FIELDS)])
          : null))
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/v1/maritime/ship/353136000' })
    expect(res.statusCode).toBe(200)
    expect(res.json().ship).toEqual({
      mmsi: '353136000', name: 'SHIP 353136000', kind: 'tanker', type: 84, lng: 56.3, lat: 26.5, sog: 11.5, cog: 90, heading: 91, nav: 0,
      dest: 'ROTTERDAM', eta: '12-03 14:30', len: 250, beam: 44, draught: 12.1, imo: 9811000, call: 'H3RC', area: 'Strait of Hormuz',
      seen: new Date(1_796_000_000 * 1000).toISOString(),
    })
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/ship/235000000' })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/ship/abc' })).statusCode).toBe(400)
  })

  it('GET /ship/:mmsi: a ship with no details yet still answers, and the older snapshot with details in each row still reads', async () => {
    mockRedis.get.mockImplementation(async (k: string) => (k === AIS_WORLD_KEY ? world([row('353136000', 56.3, 26.5)]) : null))
    const app = await buildApp()
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/ship/353136000' })).json().ship).toMatchObject({ mmsi: '353136000', len: 250, dest: null, imo: null })
    forgetWorldFleet()
    const OLD = ['mmsi', 'lon', 'lat', 'sog', 'cog', 'heading', 'nav', 'type', 'name', 'dest', 'len', 'beam', 'draught', 'eta', 'imo', 'call', 'area', 'at', 'rank']
    mockRedis.get.mockImplementation(async (k: string) => (k === AIS_WORLD_KEY ? world([row('353136000', 56.3, 26.5, {}, OLD)], { fields: OLD }) : null))
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/ship/353136000' })).json().ship).toMatchObject({ dest: 'ROTTERDAM', imo: 9811000 })
  })

  it('tells the scraper someone is looking (so the world is written every minute), at most once a minute', async () => {
    mockRedis.get.mockResolvedValue(world([row('353136000', 56.3, 26.5)]))
    const app = await buildApp()
    await app.inject({ method: 'GET', url: '/api/v1/maritime/live?scope=world' })
    await app.inject({ method: 'GET', url: '/api/v1/maritime/live?scope=world&bbox=50,20,60,30' })
    await app.inject({ method: 'GET', url: '/api/v1/maritime/ship/353136000' })
    expect(mockRedis.set).toHaveBeenCalledTimes(1)
    expect(mockRedis.set).toHaveBeenCalledWith(AIS_WANTED_KEY, '1', 'EX', 600)
    sayWorldWanted(Date.now() + 30_000)
    expect(mockRedis.set).toHaveBeenCalledTimes(1)
    sayWorldWanted(Date.now() + 61_000)   // a minute on, it is said again
    expect(mockRedis.set).toHaveBeenCalledTimes(2)
    // the straits alone don't ask for the world
    forgetWorldFleet()
    mockRedis.set.mockClear()
    await app.inject({ method: 'GET', url: '/api/v1/maritime/live' })
    expect(mockRedis.set).not.toHaveBeenCalled()
  })
})
