import http from 'node:http'
import crypto from 'node:crypto'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('../pipeline/insert-signal', () => ({ insertAndCorrelate: vi.fn() }))

import {
  AIS_AREAS, DETAIL_FIELDS, MAX_SHIPS, SHIP_TTL_MS, STATIC_TTL_MS, WORLD_BOX, WORLD_FIELDS,
  applyMessage, areaOf, connectAisStream, detailsOf, detailsSnapshot, dueWrites, etaText, fleetSnapshot, isDistressBeacon, overloaded, prune,
  shipKind, shipRank, subscriptionFor, worldSnapshot,
  type AisMessage, type LiveShip, type ShipDetails,
} from '../sources/ais'

const position = (mmsi: number, lat: number, lon: number, extra: Record<string, unknown> = {}): AisMessage => ({
  MessageType: 'PositionReport',
  Message: { PositionReport: { UserID: mmsi, Latitude: lat, Longitude: lon, Sog: 12.3, Cog: 87.5, TrueHeading: 88, NavigationalStatus: 0, ...extra } },
  MetaData: { MMSI: mmsi, ShipName: 'EVER GIVEN@@@@  ', latitude: lat, longitude: lon },
})

const staticData = (mmsi: number, extra: Record<string, unknown> = {}): AisMessage => ({
  MessageType: 'ShipStaticData',
  Message: { ShipStaticData: {
    UserID: mmsi, Type: 84, Destination: 'FUJAIRAH@@@', Name: 'EVER GIVEN', CallSign: 'H3RC ', ImoNumber: 9811000,
    Dimension: { A: 300, B: 100, C: 30, D: 29 }, Eta: { Month: 12, Day: 3, Hour: 14, Minute: 30 }, MaximumStaticDraught: 14.5, ...extra,
  } },
  MetaData: { MMSI: mmsi },
})

describe('aisstream: what is asked for', () => {
  it('the whole world by default, the straits when the server needs a rest, only positions and ship details', () => {
    const world = subscriptionFor('k') as { BoundingBoxes: number[][][]; FilterMessageTypes: string[] }
    expect(world.BoundingBoxes).toEqual([WORLD_BOX])
    expect(world.FilterMessageTypes).toEqual(['PositionReport', 'ShipStaticData'])
    const straits = subscriptionFor('k', 'straits') as { BoundingBoxes: number[][][] }
    expect(straits.BoundingBoxes).toHaveLength(AIS_AREAS.length)
    for (const [[la1, lo1], [la2, lo2]] of straits.BoundingBoxes) {
      expect(la2 - la1).toBeLessThan(5)
      expect(lo2 - lo1).toBeLessThan(5)
    }
    expect(areaOf(26.5, 56.3)).toBe('Strait of Hormuz')
    expect(areaOf(40.7, -74)).toBeNull()
  })
})

describe('aisstream: the fleet', () => {
  it('keeps every ship it hears, anywhere, naming the strait when it is in one', () => {
    const fleet = new Map<string, LiveShip>()
    const ship = applyMessage(fleet, position(353136000, 26.5, 56.3), 1_000)
    expect(ship).toMatchObject({ mmsi: '353136000', name: 'EVER GIVEN', area: 'Strait of Hormuz', sog: 12.3, cog: 87.5, heading: 88, nav: 0, at: 1_000 })
    applyMessage(fleet, position(353136000, 26.6, 56.4, { Sog: 102.3, Cog: 360, TrueHeading: 511 }), 2_000)
    expect(fleet.get('353136000')).toMatchObject({ lat: 26.6, sog: null, cog: null, heading: null })
    // New York: kept now, with no strait
    expect(applyMessage(fleet, position(366000000, 40.7, -74.0))).toMatchObject({ mmsi: '366000000', area: null })
    expect(applyMessage(fleet, position(12, 26.5, 56.3))).toBeNull()             // not an MMSI
    expect(applyMessage(fleet, position(235000001, 0, 0))).toBeNull()            // a receiver's "no position"
  })

  it("reads a ship's details: size from its antenna's distances, destination, ETA, IMO and call sign", () => {
    expect(detailsOf(staticData(1).Message!.ShipStaticData!, 5)).toEqual({
      name: 'EVER GIVEN', type: 84, dest: 'FUJAIRAH', len: 400, beam: 59, draught: 14.5, imo: 9811000, call: 'H3RC', eta: '12-03 14:30', at: 5,
    })
    // "not given" values
    expect(detailsOf({ Dimension: { A: 0, B: 0, C: 0, D: 0 }, Eta: { Month: 0, Day: 0, Hour: 24, Minute: 60 }, ImoNumber: 0, MaximumStaticDraught: 0 }, 5))
      .toMatchObject({ len: null, beam: null, eta: null, imo: null, draught: null })
    expect(etaText({ Month: 1, Day: 9, Hour: 24, Minute: 60 })).toBe('01-09')
  })

  it('gives a ship its details whether they come before or after its position', () => {
    const fleet = new Map<string, LiveShip>()
    const details = new Map<string, ShipDetails>()
    applyMessage(fleet, position(353136000, 26.5, 56.3), 1, details)
    applyMessage(fleet, staticData(353136000), 2, details)
    expect(fleet.get('353136000')).toMatchObject({ type: 84, dest: 'FUJAIRAH', len: 400, eta: '12-03 14:30' })
    // details first: the ship knows what it is as soon as it is heard
    applyMessage(fleet, staticData(477000001, { Type: 70, Destination: 'ROTTERDAM' }), 3, details)
    expect(applyMessage(fleet, position(477000001, 51.9, 4.0), 4, details)).toMatchObject({ type: 70, dest: 'ROTTERDAM', len: 400 })
    // a blank field keeps what the ship said before
    applyMessage(fleet, staticData(477000001, { Destination: '', Type: 0 }), 5, details)
    expect(fleet.get('477000001')).toMatchObject({ type: 70, dest: 'ROTTERDAM' })
  })

  it('forgets ships not heard for 30 minutes and details older than 6 hours, and keeps under the cap', () => {
    const fleet = new Map<string, LiveShip>()
    const details = new Map<string, ShipDetails>()
    applyMessage(fleet, position(353136000, 26.5, 56.3), 0, details)
    applyMessage(fleet, staticData(353136000), 0, details)
    applyMessage(fleet, position(235000000, 26.4, 56.2), SHIP_TTL_MS, details)
    prune(fleet, details, SHIP_TTL_MS + 1)
    expect([...fleet.keys()]).toEqual(['235000000'])
    expect(details.has('353136000')).toBe(true)
    prune(fleet, details, STATIC_TTL_MS + 1)
    expect(details.size).toBe(0)
    const many = new Map<string, LiveShip>()
    for (let i = 0; i < MAX_SHIPS + 5; i++) applyMessage(many, position(200000000 + i, 10, 10), i)
    prune(many, new Map(), MAX_SHIPS + 5)
    expect(many.size).toBe(MAX_SHIPS)
    expect(many.has('200000000')).toBe(false)   // the stalest went first
  })
})

describe('aisstream: what is written', () => {
  it('the straits as before: ships in a watched strait, newest first, with how many per strait', () => {
    const fleet = new Map<string, LiveShip>()
    applyMessage(fleet, position(353136000, 26.5, 56.3), 0)
    applyMessage(fleet, position(235000000, 26.4, 56.2), 40 * 60_000)
    applyMessage(fleet, position(636000000, 12.6, 43.4), 41 * 60_000)
    applyMessage(fleet, position(366000000, 40.7, -74.0), 41 * 60_000)   // New York: not in the straits snapshot
    const snap = fleetSnapshot(fleet, 45 * 60_000)
    expect(snap.ships.map(s => s.mmsi)).toEqual(['636000000', '235000000'])
    expect(snap.areas.find(a => a.name === 'Strait of Hormuz')?.ships).toBe(1)
    expect(snap.areas.find(a => a.name === 'Bab el-Mandeb')?.ships).toBe(1)
    expect(Object.keys(snap.ships[0]!).sort()).toEqual(['area', 'at', 'cog', 'dest', 'heading', 'lat', 'lon', 'mmsi', 'name', 'nav', 'sog', 'type'])
  })

  it('the world as compact rows, most notable first: navies, tankers, cargo, bigger and moving ships before the rest', () => {
    const fleet = new Map<string, LiveShip>()
    const details = new Map<string, ShipDetails>()
    applyMessage(fleet, staticData(1e8 + 1, { Type: 37, Dimension: { A: 8, B: 4, C: 2, D: 2 } }), 0, details)   // a pleasure boat
    applyMessage(fleet, staticData(1e8 + 2, { Type: 84 }), 0, details)                                          // a 400 m tanker
    applyMessage(fleet, staticData(1e8 + 3, { Type: 35, Dimension: { A: 100, B: 50, C: 10, D: 10 } }), 0, details)  // a warship
    applyMessage(fleet, staticData(1e8 + 4, { Type: 70, Dimension: { A: 150, B: 50, C: 15, D: 15 } }), 0, details)  // cargo
    for (const [i, mmsi] of [1e8 + 1, 1e8 + 2, 1e8 + 3, 1e8 + 4].entries()) applyMessage(fleet, position(mmsi, 10 + i, 20), 1_000, details)
    const snap = worldSnapshot(fleet, 2_000, { connected: true, mode: 'world', perMinute: 42 })
    const at = (f: string) => WORLD_FIELDS.indexOf(f as (typeof WORLD_FIELDS)[number])
    expect(snap.rows.map(r => r[at('mmsi')])).toEqual(['100000003', '100000002', '100000004', '100000001'])
    expect(snap).toMatchObject({ total: 4, mode: 'world', per_minute: 42, connected: true, kinds: { tanker: 1, cargo: 1, military: 1, other: 1 } })
    expect(snap.rows[1]![at('len')]).toBe(400)
    expect(snap.rows[1]![at('at')]).toBe(1)
    expect(shipKind(35)).toBe('military')
    // a moving ship not heard for 10 minutes is left out; one at anchor stays for 30
    const quiet = new Map<string, LiveShip>()
    applyMessage(quiet, position(235000001, 51, 1.5), 0)                       // under way at 12.3 knots
    applyMessage(quiet, position(235000002, 51, 1.6, { Sog: 0, NavigationalStatus: 1 }), 0)   // at anchor
    expect(worldSnapshot(quiet, 11 * 60_000, { connected: true, mode: 'world', perMinute: 0 }).rows.map(r => r[0])).toEqual(['235000002'])
    expect(shipRank({ type: 84, len: 400, sog: 12 })).toBeGreaterThan(shipRank({ type: 84, len: 400, sog: 0 }))
  })

  it('the world lean (where, how it moves, what it is) and the pop-ups\' details apart, only for ships that have some', () => {
    const fleet = new Map<string, LiveShip>()
    const details = new Map<string, ShipDetails>()
    applyMessage(fleet, staticData(353136000), 0, details)
    applyMessage(fleet, position(353136000, 26.512312345, 56.298765432), 1_000, details)   // Hormuz, with its details
    applyMessage(fleet, position(366000000, 40.7, -74.0), 1_000, details)                     // New York, position only
    const world = worldSnapshot(fleet, 2_000, { connected: true, mode: 'world', perMinute: 1 })
    expect(WORLD_FIELDS).not.toContain('dest')
    const at = (f: string) => WORLD_FIELDS.indexOf(f as (typeof WORLD_FIELDS)[number])
    const hormuz = world.rows.find(r => r[at('mmsi')] === '353136000')!
    expect([hormuz[at('lon')], hormuz[at('lat')]]).toEqual([56.2988, 26.5123])
    expect(hormuz).toHaveLength(WORLD_FIELDS.length)
    const extra = detailsSnapshot(fleet, 2_000)
    const d = (f: string) => DETAIL_FIELDS.indexOf(f as (typeof DETAIL_FIELDS)[number])
    expect(extra.rows.map(r => r[d('mmsi')])).toEqual(['353136000'])
    expect(extra.rows[0]![d('dest')]).toBe('FUJAIRAH')
    expect(extra.rows[0]![d('imo')]).toBe(9811000)
    expect(extra.rows[0]![d('area')]).toBe('Strait of Hormuz')
  })

  it('writes the world every minute while someone is looking, every 5 minutes otherwise, the details every 5', () => {
    const never = { world: -Infinity, details: -Infinity }
    expect(dueWrites(30_000, never, false)).toEqual({ world: true, details: true })   // the first flush writes both
    const after = { world: 30_000, details: 30_000 }
    expect(dueWrites(60_000, after, false)).toEqual({ world: false, details: false })
    expect(dueWrites(90_000, after, true)).toEqual({ world: true, details: false })     // a minute later, while watched
    expect(dueWrites(90_000, after, false)).toEqual({ world: false, details: false })
    expect(dueWrites(330_000, after, false)).toEqual({ world: true, details: true })    // 5 minutes later
  })
})

describe('aisstream: distress', () => {
  it('only a distress device transmitting "active" counts; status 15 on ordinary ships (the old flood) never does', () => {
    expect(isDistressBeacon('970123456', 14)).toBe(true)    // AIS-SART active
    expect(isDistressBeacon('972123456', 14)).toBe(true)    // man overboard
    expect(isDistressBeacon('974123456', 14)).toBe(true)    // EPIRB
    expect(isDistressBeacon('970123456', 15)).toBe(false)   // its test mode
    expect(isDistressBeacon('235000000', 15)).toBe(false)   // "not defined": thousands of ships
    expect(isDistressBeacon('235000000', 14)).toBe(false)   // a ship set up wrong
  })
})

describe('aisstream: the server comes first', () => {
  it('backs off when handling takes more than a tenth of a core, or memory runs short', () => {
    expect(overloaded({ busyMs: 3_000, windowMs: 60_000, heapUsed: 100, heapLimit: 1_000 })).toBeNull()
    expect(overloaded({ busyMs: 9_000, windowMs: 60_000, heapUsed: 100, heapLimit: 1_000 })).toMatch(/15% of a core/)
    expect(overloaded({ busyMs: 0, windowMs: 60_000, heapUsed: 950, heapLimit: 1_000 })).toMatch(/memory is at 95%/)
  })
})

// ─── The connection, against a small WebSocket server here ───────────────────

/** A server frame (unmasked) */
const serverFrame = (opcode: number, payload: Buffer): Buffer => {
  const len = payload.length
  const head = len < 126 ? Buffer.from([0x80 | opcode, len]) : Buffer.from([0x80 | opcode, 126, len >> 8, len & 0xff])
  return Buffer.concat([head, payload])
}
/** The first complete client frame's payload (clients mask what they send) */
const clientPayload = (buf: Buffer): string | null => {
  if (buf.length < 2) return null
  let len = buf[1]! & 0x7f
  let off = 2
  if (len === 126) { len = buf.readUInt16BE(2); off = 4 }
  if (buf.length < off + 4 + len) return null
  const mask = buf.subarray(off, off + 4)
  return Buffer.from(buf.subarray(off + 4, off + 4 + len).map((v, i) => v ^ mask[i % 4]!)).toString('utf8')
}

let server: http.Server | null = null
afterEach(() => { server?.close(); server = null })

/** A stand-in for aisstream: answers the upgrade, reads the subscription, then sends what the test gives it */
function standIn(send: (sock: Duplex) => void, got: (sub: string) => void): Promise<string> {
  server = http.createServer()
  server.on('upgrade', (req, sock: Duplex) => {
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    sock.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'))
    let buf = Buffer.alloc(0)
    sock.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk])
      const sub = clientPayload(buf)
      if (sub) { buf = Buffer.alloc(0); got(sub); send(sock) }
    })
    sock.on('error', () => {})
  })
  return new Promise(resolve => server!.listen(0, '127.0.0.1', () => resolve(`ws://127.0.0.1:${(server!.address() as AddressInfo).port}/v0/stream`)))
}

describe('aisstream: the connection', () => {
  it('subscribes as soon as it opens and reads text and binary messages', async () => {
    const subs: string[] = []
    const url = await standIn(sock => {
      sock.write(serverFrame(0x1, Buffer.from(JSON.stringify(position(353136000, 26.5, 56.3)))))
      sock.write(serverFrame(0x2, Buffer.from(JSON.stringify(position(235000000, 51.0, 1.5)))))
    }, s => subs.push(s))
    const seen: AisMessage[] = []
    const line = connectAisStream(url, 'secret', 'world', m => seen.push(m), () => {})
    await vi.waitFor(() => expect(seen).toHaveLength(2), { timeout: 3_000 })
    line.close()
    expect(JSON.parse(subs[0]!)).toMatchObject({ APIKey: 'secret', BoundingBoxes: [WORLD_BOX] })
    expect(seen.map(m => m.MetaData?.MMSI)).toEqual([353136000, 235000000])
  })

  it('says why when the line closes, so the poller can reconnect', async () => {
    const url = await standIn(sock => { sock.write(serverFrame(0x8, Buffer.from([0x03, 0xe8]))); sock.end() }, () => {})
    const why = await new Promise<string>(resolve => { connectAisStream(url, 'k', 'straits', () => {}, resolve) })
    expect(why).toMatch(/connection closed/)
  })
})
