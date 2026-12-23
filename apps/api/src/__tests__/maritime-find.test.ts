/**
 * GET /api/v1/maritime/find and /api/v1/aircraft/find: a ship or plane anywhere, for the map's search box (Dec 9, 2026)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const kv = vi.hoisted(() => new Map<string, string>())
const mockRedis = { get: vi.fn(async (k: string) => kv.get(k) ?? null), set: vi.fn(async () => 'OK'), del: vi.fn(async () => 1) }
vi.mock('../db/redis', () => ({ get redis() { return mockRedis } }))
vi.mock('../db/postgres', () => ({ db: {} }))
vi.mock('../lib/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('../middleware/auth', () => ({
  authenticate: (_req: unknown, _rep: unknown, done: () => void) => done(),
  optionalAuth: (_req: unknown, _rep: unknown, done: () => void) => done(),
}))

import { AIS_DETAILS_KEY, AIS_WORLD_KEY, forgetWorldFleet, registerMaritimeRoutes } from '../routes/maritime'
import { registerAircraftRoutes } from '../routes/aircraft'
import { forgetAircraft, packStore, toWorldAircraft } from '../lib/aircraft'
import { STANDING_DATA_URL, forgetRouteFiles } from '../lib/aircraft-route'

const FIELDS = ['mmsi', 'lon', 'lat', 'sog', 'cog', 'heading', 'nav', 'type', 'name', 'len', 'at', 'rank']
const DETAIL_FIELDS = ['mmsi', 'dest', 'eta', 'beam', 'draught', 'imo', 'call', 'area']
const ships = [
  { mmsi: '219018271', lon: 3.9, lat: 51.9, name: 'MAERSK ESSEN', type: 71, rank: 80, imo: 9456771, call: 'OWJD2', dest: 'NLRTM' },
  { mmsi: '219000001', lon: 4.0, lat: 52.0, name: 'ESSEN EXPRESS', type: 71, rank: 20, imo: 9000001, call: 'OXXX1', dest: 'DEHAM' },
  { mmsi: '353136000', lon: 56.3, lat: 26.5, name: 'EVER GIVEN', type: 71, rank: 90, imo: 9811000, call: 'H3RC', dest: 'FUJAIRAH' },
]

function seedShips() {
  kv.set(AIS_WORLD_KEY, JSON.stringify({ at: '2026-12-09T12:00:00Z', total: ships.length, kinds: {}, fields: FIELDS,
    rows: ships.map(s => FIELDS.map(f => (f === 'at' ? 1_796_000_000 : f === 'len' ? 300 : f === 'sog' ? 12 : f === 'cog' || f === 'heading' ? 90 : f === 'nav' ? 0 : (s as Record<string, unknown>)[f] ?? null))) }))
  kv.set(AIS_DETAILS_KEY, JSON.stringify({ at: '2026-12-09T12:00:00Z', fields: DETAIL_FIELDS,
    rows: ships.map(s => DETAIL_FIELDS.map(f => (s as Record<string, unknown>)[f] ?? null)) }))
}

async function maritime() {
  const app = Fastify({ logger: false })
  await app.register(registerMaritimeRoutes, { prefix: '/api/v1/maritime' })
  return app
}

describe('GET /maritime/find', () => {
  beforeEach(() => { kv.clear(); forgetWorldFleet(); seedShips() })

  it('finds ships by name, the same name first, then the ones holding it', async () => {
    const body = (await (await maritime()).inject({ method: 'GET', url: '/api/v1/maritime/find?q=maersk%20essen' })).json()
    expect(body.query).toBe('MAERSKESSEN')
    expect(body.ships.map((s: { mmsi: string }) => s.mmsi)).toEqual(['219018271'])
    expect(body.ships[0]).toMatchObject({ name: 'MAERSK ESSEN', kind: 'cargo', lng: 3.9, lat: 51.9, dest: 'NLRTM', imo: 9456771, on: 'name' })
    const essen = (await (await maritime()).inject({ method: 'GET', url: '/api/v1/maritime/find?q=essen' })).json()
    expect(essen.ships.map((s: { name: string }) => s.name)).toEqual(['ESSEN EXPRESS', 'MAERSK ESSEN'])
  })

  it('finds a ship by MMSI, IMO number (with or without "IMO") or call sign', async () => {
    const app = await maritime()
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/find?q=353136000' })).json().ships[0]).toMatchObject({ name: 'EVER GIVEN', on: 'mmsi' })
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/find?q=IMO%209811000' })).json().ships[0]).toMatchObject({ name: 'EVER GIVEN', on: 'imo' })
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/find?q=9811000' })).json().ships[0]).toMatchObject({ name: 'EVER GIVEN', on: 'imo' })
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/find?q=h3rc' })).json().ships[0]).toMatchObject({ name: 'EVER GIVEN', on: 'call' })
  })

  it('asks for 2 letters or digits, and finds nothing without a snapshot', async () => {
    const app = await maritime()
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/find?q=x' })).statusCode).toBe(400)
    kv.clear(); forgetWorldFleet()
    expect((await app.inject({ method: 'GET', url: '/api/v1/maritime/find?q=essen' })).json()).toEqual({ at: null, query: 'ESSEN', ships: [] })
  })
})

const a320 = { hex: '406a93', flight: 'BAW117  ', r: 'G-XLEA', t: 'A388', desc: 'AIRBUS A-380-800', ownOp: 'British Airways', lat: 51.47, lon: -0.46,
  alt_baro: 36000, gs: 470, track: 270, category: 'A5', squawk: '1000', dbFlags: 0, seen_pos: 1 }
const shuttle = { ...a320, hex: '400abc', flight: 'SHT117', r: 'G-EUPA', t: 'A319', ownOp: 'British Airways', lat: 55.9, lon: -3.4 }

describe('GET /aircraft/find', () => {
  beforeEach(() => { kv.clear(); forgetAircraft(); forgetRouteFiles() })

  async function aircraft() {
    const app = Fastify({ logger: false })
    await app.register(registerAircraftRoutes, { prefix: '/api/v1/aircraft' })
    return app
  }

  it('finds a plane by call sign, ticket flight number, registration or transponder code', async () => {
    kv.set('aircraft:live:v2', JSON.stringify(packStore([toWorldAircraft(a320)!, toWorldAircraft(shuttle)!], [], new Date().toISOString())))
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      expect(String(url)).toBe(`${STANDING_DATA_URL}/airlines/schema-01/airlines.csv`)
      return new Response('Code,Name,ICAO,IATA\nBAW,British Airways,BAW,BA\nSHT,BA CityFlyer,SHT,BA\n', { status: 200 })
    })
    const app = await aircraft()
    const bySign = (await app.inject({ method: 'GET', url: '/api/v1/aircraft/find?q=baw117' })).json()
    expect(bySign.planes.map((p: { hex: string }) => p.hex)).toEqual(['406a93'])
    expect(bySign.planes[0]).toMatchObject({ callsign: 'BAW117', reg: 'G-XLEA', type: 'A388', lng: -0.46, lat: 51.47, on: 'callsign' })
    const byTicket = (await app.inject({ method: 'GET', url: '/api/v1/aircraft/find?q=BA%20117' })).json()
    expect(byTicket.planes.map((p: { hex: string }) => p.hex).sort()).toEqual(['400abc', '406a93'])
    expect((await app.inject({ method: 'GET', url: '/api/v1/aircraft/find?q=G-XLEA' })).json().planes[0]).toMatchObject({ hex: '406a93', on: 'registration' })
    expect((await app.inject({ method: 'GET', url: '/api/v1/aircraft/find?q=406A93' })).json().planes[0]).toMatchObject({ hex: '406a93', on: 'hex' })
    expect((await app.inject({ method: 'GET', url: '/api/v1/aircraft/find?q=-' })).statusCode).toBe(400)
    spy.mockRestore()
  })
})
