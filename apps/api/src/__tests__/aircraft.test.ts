import { describe, it, expect, vi, beforeEach } from 'vitest'

const store = vi.hoisted(() => ({ kv: new Map<string, string>() }))
vi.mock('../db/redis', () => ({
  redis: {
    get: vi.fn(async (k: string) => store.kv.get(k) ?? null),
    set: vi.fn(async (k: string, v: string, ...args: string[]) => {
      if (args.includes('NX') && store.kv.has(k)) return null
      store.kv.set(k, v); return 'OK'
    }),
    del: vi.fn(async (k: string) => { store.kv.delete(k); return 1 }),
  },
}))
vi.mock('../lib/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }))

import Fastify from 'fastify'
import {
  AIRCRAFT_FIELDS, AIRCRAFT_FRESH_MS, AIRLINER_TYPES, SWEEP_PATHS, TRAIL_POINTS,
  classicSnapshot, forgetAircraft, liveAircraft, nextTrails, packStore, readWorld, toLiveAircraft, toWorldAircraft, unpack,
  type AircraftStore, type WorldAircraft,
} from '../lib/aircraft'
import { aircraftContext, missionOf } from '../lib/aircraft-context'
import {
  FILES_KEPT, FILE_KEEP_MS, STANDING_DATA_URL, cleanCallsign, csvFields, flightRoute, forgetRouteFiles, onLeg, routeCallsign, routeNow, standingFile,
} from '../lib/aircraft-route'
import { PLANE_VIEW_FIELDS, registerAircraftRoutes } from '../routes/aircraft'

const c17 = { hex: 'ae1234', flight: 'RCH123  ', r: '07-7180', t: 'C17', desc: 'BOEING C-17A Globemaster III', ownOp: 'United States Air Force',
  lat: 50.123456, lon: 8.654321, alt_baro: 31000, gs: 451.6, track: 93.2, squawk: '1234', dbFlags: 1, seen_pos: 3 }
const a320 = { hex: '3c6444', flight: 'DLH4AB ', r: 'D-AIZA', t: 'A320', desc: 'AIRBUS A-320', ownOp: 'Lufthansa', lat: 48.35, lon: 11.78,
  alt_baro: 36000, gs: 470, track: 270, baro_rate: -1088, category: 'A3', squawk: '1000', dbFlags: 0, seen_pos: 1 }

describe('toLiveAircraft', () => {
  it('reads a military aircraft (the same fields /aircraft/live has always given)', () => {
    expect(toLiveAircraft(c17, true)).toEqual({ hex: 'ae1234', callsign: 'RCH123', reg: '07-7180', type: 'C17', desc: 'BOEING C-17A Globemaster III',
      operator: 'United States Air Force', lat: 50.1235, lng: 8.6543, alt: 31000, speed: 452, track: 93.2, squawk: '1234', emergency: null, military: true })
  })
  it('names an emergency squawk and keeps "ground"', () => {
    const a = toLiveAircraft({ ...c17, dbFlags: 0, squawk: '7700', alt_baro: 'ground' })
    expect(a).toMatchObject({ emergency: 'Emergency', alt: 'ground', military: false })
    expect(toLiveAircraft({ ...c17, squawk: '7500' })?.emergency).toBe('Hijack')
  })
  it('leaves out privacy-programme aircraft, old positions and ones without a position', () => {
    expect(toLiveAircraft({ ...c17, dbFlags: 4 })).toBeNull()
    expect(toLiveAircraft({ ...c17, dbFlags: 8 })).toBeNull()
    expect(toLiveAircraft({ ...c17, seen_pos: 600 })).toBeNull()
    expect(toLiveAircraft({ ...c17, lat: undefined })).toBeNull()
  })
})

describe('what matters about a plane', () => {
  it('lights up emergencies, then military and government planes by what they do, then the big ones', () => {
    expect(toWorldAircraft({ ...a320, squawk: '7700' })).toMatchObject({ tier: 3, why: 'Emergency (squawk 7700)' })
    expect(toWorldAircraft(c17, true)).toMatchObject({ tier: 2, why: 'Military transport' })
    expect(toWorldAircraft(a320)).toMatchObject({ tier: 0, why: null, vrate: -1088, category: 'A3', seen: 1 })
    expect(toWorldAircraft({ ...a320, t: 'B77W', desc: 'BOEING 777-300ER' })).toMatchObject({ tier: 1 })
    expect(missionOf({ type: 'K35R', desc: null })).toBe('Air-refuelling tanker')
    expect(missionOf({ type: 'A332', desc: 'AIRBUS A-330 MRTT' })).toBe('Air-refuelling tanker')
    expect(missionOf({ type: 'R135', desc: null })).toBe('Surveillance')
    expect(missionOf({ type: 'GLF5', desc: 'GULFSTREAM V' })).toBeNull()
    expect(missionOf({ type: 'FA7X', desc: 'DASSAULT FALCON 7X' })).toBeNull()   // a business jet, not a fighter
    const facts = { type: 'B748', desc: null, operator: null, callsign: 'SAM28000', category: null, military: false, emergency: null, squawk: null }
    expect(aircraftContext(facts)).toEqual({ tier: 2, why: 'Government or head-of-state flight' })
    expect(aircraftContext({ ...facts, callsign: 'DLH400', operator: 'Lufthansa' })).toEqual({ tier: 1, why: null })
  })
})

describe('readWorld', () => {
  const lists: Record<string, unknown> = {
    'mil': { ac: [c17, { ...c17, hex: 'ae9999', lat: undefined }] },
    'sqk/7700': { ac: [{ ...c17, hex: 'abc001', dbFlags: 0, squawk: '7700', flight: 'DAL45' }, { ...c17, squawk: '7700' }] },
    'sqk/7600': { ac: [] },
    [SWEEP_PATHS[4]!]: { ac: [a320, { ...a320, hex: '3c6445', alt_baro: 'ground' }] },
  }
  const f = vi.fn(async (url: string) => {
    const path = url.replace('https://api.adsb.lol/v2/', '')
    if (!(path in lists)) return new Response('busy', { status: 429 })
    return new Response(JSON.stringify(lists[path]), { status: 200 })
  }) as unknown as typeof fetch

  it('asks for the military, the emergencies and the airliners by type, in a few lookups', () => {
    expect(SWEEP_PATHS.slice(0, 4)).toEqual(['mil', 'sqk/7700', 'sqk/7600', 'sqk/7500'])
    expect(SWEEP_PATHS).toHaveLength(4 + AIRLINER_TYPES.length)
    expect(SWEEP_PATHS[4]).toMatch(/^type\/A318,A319,A320,/)
    // adsb.lol passes only letters, digits and , = _ . - on to its readsb lookup
    for (const p of SWEEP_PATHS) expect(p.replace(/^(type|sqk)\//, '')).toMatch(/^[a-zA-Z0-9,=_.-]+$/)
  })

  it('merges every list, each plane once, and names the lists that failed', async () => {
    const { planes, failed } = await readWorld(f, 0)
    expect(planes.map(a => a.hex).sort()).toEqual(['3c6444', '3c6445', 'abc001', 'ae1234'])
    expect(planes.find(a => a.hex === 'ae1234')).toMatchObject({ military: true, emergency: 'Emergency', tier: 3 })
    expect(failed).toEqual(['sqk/7500', 'airliners 2', 'airliners 3', 'airliners 4'])
  })

  it('keeps the planes as rows, most notable first, and still answers /aircraft/live as before', async () => {
    const { planes, failed } = await readWorld(f, 0)
    const kept = packStore(planes, failed, '2026-12-01T12:00:00.000Z')
    expect(kept.counts).toEqual({ total: 4, airborne: 3, military: 1, emergency: 2, lit: 2 })
    expect(kept.fields).toEqual([...AIRCRAFT_FIELDS])
    expect(unpack(kept, kept.rows.at(-1)!)).toMatchObject({ hex: '3c6445', alt: 'ground', military: false })
    const classic = classicSnapshot(kept)
    expect(classic.aircraft.map(a => a.hex).sort()).toEqual(['abc001', 'ae1234'])
    expect(Object.keys(classic.aircraft[0]!).sort()).toEqual(['alt', 'callsign', 'desc', 'emergency', 'hex', 'lat', 'lng', 'military', 'operator', 'reg', 'speed', 'squawk', 'track', 'type'])
    expect(classic.counts).toEqual({ military: 1, emergency: 2 })
    expect(classic.license).toBe('ODbL 1.0')
  })
})

describe('trails', () => {
  const plane = (hex: string, lng: number, lat: number): WorldAircraft => ({ ...toWorldAircraft({ ...a320, hex, lon: lng, lat })! })
  const store = (at: string, planes: WorldAircraft[]) => packStore(planes, [], at)

  it("adds where each plane was at the last read, when it moved, keeping the last few and dropping planes gone", () => {
    const first = store('2026-12-01T12:00:00Z', [plane('aaaaaa', 10, 50), plane('bbbbbb', 20, 40), plane('cccccc', 0, 0.001)])
    const t2 = Date.parse('2026-12-01T12:02:00Z') / 1000
    const trails = nextTrails(first, {}, [plane('aaaaaa', 10.5, 50), plane('cccccc', 0.001, 0.001)], t2)
    expect(trails).toEqual({ aaaaaa: [[10, 50, 36000, t2 - 120]] })   // bbbbbb gone; cccccc hardly moved
    let t = trails
    let prev: AircraftStore = store('2026-12-01T12:02:00Z', [plane('aaaaaa', 10.5, 50)])
    for (let i = 1; i <= TRAIL_POINTS + 3; i++) {
      const at = new Date(Date.parse('2026-12-01T12:02:00Z') + i * 120_000).toISOString()
      const now = plane('aaaaaa', 10.5 + i * 0.5, 50)
      t = nextTrails(prev, t, [now], Date.parse(at) / 1000)
      prev = store(at, [now])
    }
    expect(t.aaaaaa).toHaveLength(TRAIL_POINTS)
    // a read more than 20 minutes after the last starts again
    expect(nextTrails(first, trails, [plane('aaaaaa', 11, 50)], t2 + 3600)).toEqual({})
  })
})

describe('routes', () => {
  const LHR = { icao: 'EGLL', iata: 'LHR', name: 'London Heathrow', place: 'London', country: 'GB', lat: 51.4706, lng: -0.4619 }
  const JFK = { icao: 'KJFK', iata: 'JFK', name: 'John F Kennedy International', place: 'New York', country: 'US', lat: 40.6398, lng: -73.7789 }

  it('a plane is on a leg near the great circle between its airports, not far off it or past the end', () => {
    expect(onLeg(55.0, -30.0, LHR, JFK, 260)).toBe(true)  // mid-Atlantic, on the usual track, heading west
    expect(onLeg(51.6, -0.3, LHR, JFK, 90)).toBe(true)    // just after take-off, whichever way it turns
    expect(onLeg(55.0, -30.0, LHR, JFK, 80)).toBe(false)  // the same place heading east: another flight
    expect(onLeg(35.0, -30.0, LHR, JFK)).toBe(false)      // the Azores: far south of the route
    expect(onLeg(48.86, 2.35, LHR, JFK)).toBe(false)      // Paris: the wrong side of London
  })

  it('finds the leg flown now, and only for a call sign the standing data can hold', () => {
    const route = { callsign: 'BAW117', airports: [LHR, JFK] }
    expect(routeNow(route, 55, -30, 265)).toMatchObject({ from: LHR, to: JFK, plausible: true })
    expect(routeNow(route, 10, 100)).toMatchObject({ from: null, to: null, plausible: false })
    expect(cleanCallsign(' baw117 ')).toBe('BAW117')
    expect(cleanCallsign('BAW 117')).toBeNull()
    expect(routeCallsign('BAW0117')).toEqual({ code: 'BAW', number: '117' })
    expect(routeCallsign('DLH4AB')).toEqual({ code: 'DLH', number: '4AB' })
    expect(routeCallsign('BAW00')).toEqual({ code: 'BAW', number: '0' })
    expect(routeCallsign('N123AB')).toBeNull()   // a registration
    expect(routeCallsign('GABCD')).toBeNull()
    expect(routeCallsign('EZY12345')).toBeNull() // more than 4 characters
    expect(csvFields('EGLL,"London Heathrow Airport, ""LHR""",EGLL,LHR')).toEqual(['EGLL', 'London Heathrow Airport, "LHR"', 'EGLL', 'LHR'])
  })

  it("reads the airline's file and each airport's once, and a split airline's by the flight number's first digit", async () => {
    forgetRouteFiles()
    const served: Record<string, string> = {
      'routes/schema-01/B/BAW-all.csv': '﻿Callsign,Code,Number,AirlineCode,AirportCodes\nBAW1,BAW,1,BAW,EGLL-KJFK\nBAW117,BAW,117,BAW,EGLL-KJFK\n',
      'routes/schema-01/R/RYR-2.csv': 'Callsign,Code,Number,AirlineCode,AirportCodes\nRYR2AB,RYR,2AB,RYR,EGSS-LEMD\n',
      'airports/schema-01/E/EG.csv': '﻿Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nEGLL,London Heathrow Airport,EGLL,LHR,London,GB,51.470600,-0.461941,83\nEGSS,London Stansted Airport,EGSS,STN,London,GB,51.885,0.235,348\n',
      'airports/schema-01/K/KJ.csv': 'Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nKJFK,John F Kennedy International Airport,KJFK,JFK,New York,US,40.639801,-73.7789,13\n',
      'airports/schema-01/L/LE.csv': 'Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nLEMD,Adolfo Suárez Madrid–Barajas Airport,LEMD,MAD,Madrid,ES,40.4936,-3.56676,1998\n',
    }
    const asked: string[] = []
    const f = vi.fn(async (url: string) => {
      const path = String(url).replace(`${STANDING_DATA_URL}/`, '')
      asked.push(path)
      return path in served ? new Response(served[path], { status: 200 }) : new Response('404: Not Found', { status: 404 })
    }) as unknown as typeof fetch
    const r = await flightRoute('BAW0117', f)
    expect(r?.callsign).toBe('BAW117')
    expect(r?.airports.map(a => a.iata)).toEqual(['LHR', 'JFK'])
    expect(r?.airports[0]).toMatchObject({ icao: 'EGLL', name: 'London Heathrow Airport', place: 'London', country: 'GB', lat: 51.4706 })
    expect((await flightRoute('BAW1', f))?.airports.map(a => a.iata)).toEqual(['LHR', 'JFK'])
    expect(asked).toEqual(['routes/schema-01/B/BAW-all.csv', 'airports/schema-01/E/EG.csv', 'airports/schema-01/K/KJ.csv'])
    // Ryanair is split: RYR-all.csv isn't there (kept as not there), RYR-2.csv is
    expect((await flightRoute('RYR2AB', f))?.airports.map(a => a.iata)).toEqual(['STN', 'MAD'])
    expect(asked.slice(3)).toEqual(['routes/schema-01/R/RYR-all.csv', 'routes/schema-01/R/RYR-2.csv', 'airports/schema-01/L/LE.csv'])
    // no such flight, no such airline: nothing, and no file asked for twice
    expect(await flightRoute('BAW999', f)).toBeNull()
    expect(await flightRoute('RYR2XY', f)).toBeNull()
    expect(await flightRoute('ZZZ1', f)).toBeNull()
    expect(asked.filter(x => x.startsWith('routes/schema-01/R/RYR-all'))).toHaveLength(1)
  })

  it('reads a file again after a day, and keeps at most FILES_KEPT', async () => {
    forgetRouteFiles()
    const f = vi.fn(async () => new Response('Code,Name\nX1,One\n', { status: 200 })) as unknown as typeof fetch
    await standingFile('a.csv', f, 0)
    await standingFile('a.csv', f, FILE_KEEP_MS - 1)
    expect(f).toHaveBeenCalledTimes(1)
    await standingFile('a.csv', f, FILE_KEEP_MS + 1)
    expect(f).toHaveBeenCalledTimes(2)
    for (let i = 0; i < FILES_KEPT + 5; i++) await standingFile(`f${i}.csv`, f, 10)
    await standingFile('f0.csv', f, 20)  // pushed out by the newer ones: read again
    expect(f).toHaveBeenCalledTimes(2 + FILES_KEPT + 5 + 1)
    // an unreachable file: nothing, and asked again next time
    const down = vi.fn(async () => { throw new Error('offline') }) as unknown as typeof fetch
    expect(await flightRoute('BAW117', down)).toBeNull()
  })
})

describe('the routes', () => {
  beforeEach(() => { store.kv.clear(); forgetAircraft() })

  async function app() {
    const a = Fastify()
    await a.register(registerAircraftRoutes, { prefix: '/api/v1/aircraft' })
    return a
  }
  const kept = (at = new Date().toISOString()) => {
    const planes = [toWorldAircraft(c17, true)!, toWorldAircraft(a320)!, toWorldAircraft({ ...a320, hex: '4ca001', lon: -73.9, lat: 40.7 })!]
    store.kv.set('aircraft:live:v2', JSON.stringify(packStore(planes, [], at)))
  }

  it('/live is unchanged by default: military and emergencies, as objects', async () => {
    kept()
    const body = (await (await app()).inject({ method: 'GET', url: '/api/v1/aircraft/live' })).json()
    expect(body.aircraft.map((a: { hex: string }) => a.hex)).toEqual(['ae1234'])
    expect(body.counts).toEqual({ military: 1, emergency: 0 })
  })

  it('/live?scope=world: every plane in the view as compact rows, with tier and why', async () => {
    kept()
    const body = (await (await app()).inject({ method: 'GET', url: '/api/v1/aircraft/live?scope=world&bbox=-10,40,20,55' })).json()
    expect(body).toMatchObject({ total: 3, in_view: 2, shown: 2, fields: [...PLANE_VIEW_FIELDS], license: 'ODbL 1.0' })
    expect(body.planes[0]).toEqual(['ae1234', 8.6543, 50.1235, 31000, 93.2, 452, 2, 'C17', 'RCH123', null, 'Military transport', 3])
    expect(body.planes[1][0]).toBe('3c6444')
  })

  it('/plane/:hex: the plane, its trail and its route when it is on it', async () => {
    kept()
    store.kv.set('aircraft:trails:v1', JSON.stringify({ '3c6444': [[12, 48.4, 35000, 1]] }))
    forgetRouteFiles()
    const served: Record<string, string> = {
      'routes/schema-01/D/DLH-all.csv': 'Callsign,Code,Number,AirlineCode,AirportCodes\nDLH4AB,DLH,4AB,DLH,EDDM-LFPG\n',
      'airports/schema-01/E/ED.csv': 'Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nEDDM,Munich Airport,EDDM,MUC,Munich,DE,48.3538,11.7861,1487\n',
      'airports/schema-01/L/LF.csv': 'Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet\nLFPG,Paris Charles de Gaulle Airport,LFPG,CDG,Paris,FR,49.0097,2.5479,392\n',
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const path = String(url).replace(`${STANDING_DATA_URL}/`, '')
      return new Response(served[path] ?? '404: Not Found', { status: path in served ? 200 : 404 })
    })
    const a = await app()
    const body = (await a.inject({ method: 'GET', url: '/api/v1/aircraft/plane/3c6444' })).json()
    fetchSpy.mockRestore()
    expect(body.plane).toMatchObject({ hex: '3c6444', callsign: 'DLH4AB', tier: 0 })
    expect(body.trail).toEqual([[12, 48.4, 35000, 1]])
    expect(body.route).toMatchObject({ plausible: true, from: { iata: 'MUC' }, to: { iata: 'CDG' } })
    expect((await a.inject({ method: 'GET', url: '/api/v1/aircraft/plane/ffffff' })).statusCode).toBe(404)
    expect((await a.inject({ method: 'GET', url: '/api/v1/aircraft/plane/zz' })).statusCode).toBe(400)
  })
})

describe('liveAircraft', () => {
  beforeEach(() => { store.kv.clear(); forgetAircraft() })

  it('serves the kept planes and reads again in the background once they are 2 minutes old', async () => {
    const at = new Date(Date.now() - AIRCRAFT_FRESH_MS - 1_000).toISOString()
    store.kv.set('aircraft:live:v2', JSON.stringify(packStore([toWorldAircraft(c17, true)!], [], at)))
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ac: [] }), { status: 200 }))
    const snap = await liveAircraft()
    expect(snap?.at).toBe(at)
    expect(snap?.aircraft.map(a => a.hex)).toEqual(['ae1234'])
    fetchSpy.mockRestore()
  })
})
