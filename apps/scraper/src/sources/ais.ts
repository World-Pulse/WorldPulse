/**
 * Live ships from aisstream.io: every ship near every coast (Dec 1, 2026; the 12 straits and canals since Oct 19,
 * PLAN M39).
 *
 * AIS is the radio message every large ship broadcasts: who it is, where, how fast and which way. aisstream.io
 * relays it from receivers around the world over one WebSocket. With AIS_STREAM_API_KEY set, the scraper:
 *
 *   - listens to the whole world (WORLD_BOX), for the ships that must carry AIS (class A: merchant ships, tankers,
 *     passenger ships, navies that switch it on), not the yachts and small boats on class B;
 *   - keeps each ship's latest position and its details (name, type, size, destination, ETA) and writes them to
 *     Redis: the ships in the 12 straits and canals every 30 seconds as before (AIS_LIVE_KEY, the endpoint's default
 *     answer); every ship heard in the last 30 minutes, most notable first, for the map's Ships layer
 *     (AIS_WORLD_KEY, GET /api/v1/maritime/live?scope=world), every minute while someone is looking (the API says so
 *     in AIS_WANTED_KEY) and every 5 minutes otherwise; their destinations, ETAs and sizes for the pop-ups every
 *     5 minutes (AIS_DETAILS_KEY);
 *   - files a story only for a real distress beacon in one of the straits: an AIS-SART, man-overboard or EPIRB
 *     device (MMSI 970…, 972…, 974…) transmitting "active" (status 14), as unconfirmed (pending), at most 3 an
 *     hour. Beacons elsewhere are not filed: fishing-net buoys in some seas misuse those numbers.
 *
 * The server comes first: when handling the world's messages takes more than a tenth of a core for two minutes
 * running, or memory runs short, it goes back to the straits for an hour (mode "straits") and says so in the
 * snapshot, then tries the world again.
 *
 * The connection is Node's own WebSocket (Node 22 and later), which asks aisstream for compressed messages
 * (permessage-deflate): since September 2026 aisstream drops messages over a bandwidth limit on uncompressed
 * connections. It answers pings by itself; a line quiet for 2 minutes is closed and opened again.
 *
 * What the first version (before Oct 19) did instead: it asked for every ship on Earth with a hand-made WebSocket
 * client that dropped split messages, filed every ship with status 15 as a high-severity disaster ("not defined",
 * the default on thousands of ships) and announced them as verified.
 */

import v8 from 'node:v8'
import { performance } from 'node:perf_hooks'
import type { Knex } from 'knex'
import type Redis from 'ioredis'
import type { Producer } from 'kafkajs'
import { logger as rootLogger } from '../lib/logger'
import { insertAndCorrelate } from '../pipeline/insert-signal'

const log = rootLogger.child({ module: 'ais-source' })

export const AIS_STREAM_URL = 'wss://stream.aisstream.io/v0/stream'
/** The ships in the 12 straits and canals, as GET /api/v1/maritime/live has read them since Oct 19 */
export const AIS_LIVE_KEY = 'ais:live:v1'
/** Every ship heard, as compact rows: where each is and what it is (apps/api/src/routes/maritime.ts reads it) */
export const AIS_WORLD_KEY = 'ais:world:v1'
/** Their destinations, ETAs, sizes and numbers, for the pop-ups (they change rarely, so they are written less often) */
export const AIS_DETAILS_KEY = 'ais:details:v1'
/** Set by the API while someone is looking at ships outside the straits (apps/api/src/routes/maritime.ts) */
export const AIS_WANTED_KEY = 'ais:world:wanted'
const FLUSH_MS = 30_000
/**
 * How often the world is written: every minute while someone is looking, else every 5 minutes; the details every
 * 5 minutes. Redis keeps a log of every write on disk (appendonly), and the world is megabytes: written every
 * 30 seconds whether anyone looks or not, it would add about 20 MB a minute to a disk the database needs.
 */
export const WORLD_WATCHED_MS = 60_000
export const WORLD_IDLE_MS = 5 * 60_000
export const DETAILS_MS = 5 * 60_000
/** A ship not heard from for this long has left the receivers' range */
export const SHIP_TTL_MS = 30 * 60_000
/** …a moving one, this long (the world snapshot leaves it out: it is somewhere else by now) */
export const MOVING_TTL_MS = 10 * 60_000
/** A ship's details come every 6 minutes; kept this long so a ship heard again knows what it is at once */
export const STATIC_TTL_MS = 6 * 3_600_000
/** At most this many ships kept (the stalest go first) */
export const MAX_SHIPS = 60_000
export const MAX_STATIC = 150_000
/** At most this many in the straits snapshot (as before) */
const MAX_STRAIT_SHIPS = 8_000
/** No data for this long: the line is dead, reconnect */
const QUIET_MS = 120_000
const BEACONS_PER_HOUR = 3
/** Handling the messages may take at most this share of one core, measured each minute */
export const MAX_BUSY_SHARE = 0.10
/** …and the scraper's memory at most this share of its limit */
export const MAX_HEAP_SHARE = 0.92
/** After falling back to the straits, try the world again after this long */
export const WORLD_RETRY_MS = 60 * 60_000

export type AisMode = 'world' | 'straits'

/** The whole world: [[latMin, lonMin], [latMax, lonMax]] */
export const WORLD_BOX: [[number, number], [number, number]] = [[-90, -180], [90, 180]]

/** The straits and canals watched: [[latMin, lonMin], [latMax, lonMax]] */
export const AIS_AREAS: Array<{ name: string; box: [[number, number], [number, number]] }> = [
  { name: 'Strait of Hormuz',           box: [[24.6, 54.6], [27.4, 58.6]] },
  { name: 'Bab el-Mandeb',              box: [[11.6, 42.2], [14.6, 45.2]] },
  { name: 'Red Sea, Jeddah to Port Sudan', box: [[19.0, 36.8], [22.2, 39.4]] },
  { name: 'Suez Canal',                 box: [[29.6, 32.1], [31.6, 32.8]] },
  { name: 'Strait of Malacca and Singapore', box: [[1.0, 99.5], [5.0, 104.4]] },
  { name: 'Taiwan Strait',              box: [[22.8, 118.0], [25.6, 121.0]] },
  { name: 'Bosporus',                   box: [[40.95, 28.85], [41.35, 29.25]] },
  { name: 'Western Black Sea',          box: [[42.4, 27.8], [46.6, 31.0]] },
  { name: 'Kerch Strait',               box: [[44.9, 36.2], [45.6, 37.0]] },
  { name: 'Strait of Gibraltar',        box: [[35.75, -6.2], [36.25, -5.2]] },
  { name: 'Dover Strait',               box: [[50.7, 0.9], [51.4, 2.0]] },
  { name: 'Panama Canal',               box: [[8.7, -80.0], [9.5, -79.4]] },
]

export function areaOf(lat: number, lon: number): string | null {
  for (const a of AIS_AREAS) {
    const [[la1, lo1], [la2, lo2]] = a.box
    if (lat >= la1 && lat <= la2 && lon >= lo1 && lon <= lo2) return a.name
  }
  return null
}

/** What aisstream is asked for (the key goes only into this message on the wire, never into logs) */
export function subscriptionFor(apiKey: string, mode: AisMode = 'world'): Record<string, unknown> {
  return {
    APIKey:             apiKey,
    BoundingBoxes:      mode === 'world' ? [WORLD_BOX] : AIS_AREAS.map(a => a.box),
    FilterMessageTypes: ['PositionReport', 'ShipStaticData'],
  }
}

// ─── AIS messages and the fleet ───────────────────────────────────────────────

export interface AisMessage {
  MessageType?: string
  error?: string
  Message?: {
    PositionReport?: {
      UserID?: number; NavigationalStatus?: number; Latitude?: number; Longitude?: number
      Sog?: number; Cog?: number; TrueHeading?: number
    }
    ShipStaticData?: {
      UserID?: number; Name?: string; Type?: number; Destination?: string; CallSign?: string; ImoNumber?: number
      Dimension?: { A?: number; B?: number; C?: number; D?: number }
      Eta?: { Month?: number; Day?: number; Hour?: number; Minute?: number }
      MaximumStaticDraught?: number
    }
    SubscriptionConfirmation?: { CompressionEnabled?: boolean }
  }
  MetaData?: { MMSI?: number | string; ShipName?: string; latitude?: number; longitude?: number; time_utc?: string }
}

/** What a ship says about itself every 6 minutes */
export interface ShipDetails {
  name:    string | null
  /** AIS ship type (70s cargo, 80s tanker, 60s passenger…) */
  type:    number | null
  dest:    string | null
  /** Length and beam, metres (from the antenna's distances to bow, stern and sides) */
  len:     number | null
  beam:    number | null
  /** Metres */
  draught: number | null
  imo:     number | null
  call:    string | null
  /** Expected arrival, "MM-DD HH:MM" UTC as the crew typed it */
  eta:     string | null
  at:      number
}

export interface LiveShip extends Omit<ShipDetails, 'at'> {
  mmsi:    string
  lat:     number
  lon:     number
  /** Knots */
  sog:     number | null
  /** Course over ground, degrees */
  cog:     number | null
  /** Bow direction, degrees */
  heading: number | null
  /** AIS navigational status (0 under way, 1 at anchor, 5 moored…) */
  nav:     number | null
  /** The strait or canal it is in, if any */
  area:    string | null
  /** Last heard, ms */
  at:      number
}

const text = (v: unknown, max = 40): string | null => {
  const s = typeof v === 'string' ? v.trim().replace(/@+$/, '').replace(/\s+/g, ' ').trim() : ''
  return s ? s.slice(0, max) : null
}
const inRange = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v < hi ? v : null

type ShipDetailsInput = NonNullable<NonNullable<AisMessage['Message']>['ShipStaticData']>

/** "12-03 14:30" from AIS's ETA (month 0, day 0, hour 24 and minute 60 mean "not given") */
export function etaText(eta: ShipDetailsInput['Eta']): string | null {
  const m = inRange(eta?.Month, 1, 13), d = inRange(eta?.Day, 1, 32)
  if (m == null || d == null) return null
  const h = inRange(eta?.Hour, 0, 24), min = inRange(eta?.Minute, 0, 60)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(m)}-${two(d)}${h != null ? ` ${two(h)}:${two(min ?? 0)}` : ''}`
}

/** The details one ShipStaticData message gives (a length of 0 or over 500 m is "not given") */
export function detailsOf(stat: ShipDetailsInput, now: number): ShipDetails {
  const dim = stat.Dimension ?? {}
  const len = (inRange(dim.A, 0, 512) ?? 0) + (inRange(dim.B, 0, 512) ?? 0)
  const beam = (inRange(dim.C, 0, 64) ?? 0) + (inRange(dim.D, 0, 64) ?? 0)
  const imo = inRange(stat.ImoNumber, 1_000_000, 10_000_000)
  return {
    name:    text(stat.Name),
    type:    inRange(stat.Type, 1, 100),
    dest:    text(stat.Destination),
    len:     len >= 5 && len <= 500 ? len : null,
    beam:    beam >= 2 && beam <= 80 ? beam : null,
    draught: inRange(stat.MaximumStaticDraught, 0.5, 25.5),
    imo:     imo != null ? Math.round(imo) : null,
    call:    text(stat.CallSign, 10),
    eta:     etaText(stat.Eta),
    at:      now,
  }
}

/** Updates the fleet from one message; returns the ship it moved, if any */
export function applyMessage(
  fleet: Map<string, LiveShip>, msg: AisMessage, now = Date.now(), details: Map<string, ShipDetails> = new Map(),
): LiveShip | null {
  const mmsi = String(msg.MetaData?.MMSI ?? msg.Message?.PositionReport?.UserID ?? msg.Message?.ShipStaticData?.UserID ?? '')
  if (!/^\d{9}$/.test(mmsi)) return null
  const stat = msg.Message?.ShipStaticData
  if (stat) {
    const said = detailsOf(stat, now)
    const kept = details.get(mmsi)
    // a field the ship leaves blank this time keeps what it said before
    const merged: ShipDetails = kept
      ? { ...said, name: said.name ?? kept.name, type: said.type ?? kept.type, dest: said.dest ?? kept.dest, len: said.len ?? kept.len,
          beam: said.beam ?? kept.beam, draught: said.draught ?? kept.draught, imo: said.imo ?? kept.imo, call: said.call ?? kept.call }
      : said
    details.set(mmsi, merged)
    const had = fleet.get(mmsi)
    if (had) {
      had.type = merged.type ?? had.type
      had.dest = merged.dest ?? had.dest
      had.name = merged.name ?? had.name
      had.len = merged.len ?? had.len
      had.beam = merged.beam ?? had.beam
      had.draught = merged.draught ?? had.draught
      had.imo = merged.imo ?? had.imo
      had.call = merged.call ?? had.call
      had.eta = merged.eta ?? had.eta
    }
    return null
  }
  const pos = msg.Message?.PositionReport
  if (!pos) return null
  const lat = inRange(pos.Latitude ?? msg.MetaData?.latitude, -90, 90.0001)
  const lon = inRange(pos.Longitude ?? msg.MetaData?.longitude, -180, 180.0001)
  if (lat == null || lon == null) return null
  // 0,0 is a receiver's "no position", not the Gulf of Guinea
  if (lat === 0 && lon === 0) return null
  const had = fleet.get(mmsi)
  const said = details.get(mmsi)
  const ship: LiveShip = {
    mmsi,
    name:    text(msg.MetaData?.ShipName) ?? had?.name ?? said?.name ?? null,
    lat:     Math.round(lat * 1e5) / 1e5,
    lon:     Math.round(lon * 1e5) / 1e5,
    sog:     inRange(pos.Sog, 0, 102.3),      // 102.3: not available
    cog:     inRange(pos.Cog, 0, 360),        // 360: not available
    heading: inRange(pos.TrueHeading, 0, 360), // 511: not available
    nav:     inRange(pos.NavigationalStatus, 0, 16),
    type:    had?.type ?? said?.type ?? null,
    dest:    had?.dest ?? said?.dest ?? null,
    len:     had?.len ?? said?.len ?? null,
    beam:    had?.beam ?? said?.beam ?? null,
    draught: had?.draught ?? said?.draught ?? null,
    imo:     had?.imo ?? said?.imo ?? null,
    call:    had?.call ?? said?.call ?? null,
    eta:     had?.eta ?? said?.eta ?? null,
    area:    areaOf(lat, lon),
    at:      now,
  }
  fleet.set(mmsi, ship)
  return ship
}

export type ShipKind = 'tanker' | 'cargo' | 'passenger' | 'fishing' | 'military' | 'other'

/** What a ship is, from its AIS type code; the same as apps/api/src/routes/maritime.ts shipKind */
export function shipKind(type: number | null | undefined): ShipKind {
  if (type == null) return 'other'
  if (type >= 80 && type <= 89) return 'tanker'
  if (type >= 70 && type <= 79) return 'cargo'
  if (type >= 60 && type <= 69) return 'passenger'
  if (type === 30) return 'fishing'
  if (type === 35 || type === 55) return 'military'
  return 'other'
}

/**
 * How notable a ship is, for showing the right ones when the map can't show them all: navies and coast guards,
 * then tankers, cargo and passenger ships, bigger ones first, ships under way before ships at anchor
 */
export function shipRank(s: Pick<LiveShip, 'type' | 'len' | 'sog'>): number {
  const kind = shipKind(s.type)
  const base = kind === 'military' ? 70 : kind === 'tanker' ? 50 : kind === 'cargo' ? 45 : kind === 'passenger' ? 40 : kind === 'fishing' ? 15 : 20
  const size = s.len ? Math.min(20, Math.round(s.len / 20)) : 0
  return base + size + ((s.sog ?? 0) >= 1 ? 5 : 0)
}

/** Drops ships not heard for 30 minutes and details older than 6 hours; then the stalest beyond the caps */
export function prune(fleet: Map<string, LiveShip>, details: Map<string, ShipDetails>, now = Date.now()): void {
  for (const [k, s] of fleet) if (now - s.at > SHIP_TTL_MS) fleet.delete(k)
  for (const [k, d] of details) if (now - d.at > STATIC_TTL_MS) details.delete(k)
  const trim = <T extends { at: number }>(m: Map<string, T>, max: number) => {
    if (m.size <= max) return
    const oldest = [...m.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, m.size - max)
    for (const [k] of oldest) m.delete(k)
  }
  trim(fleet, MAX_SHIPS)
  trim(details, MAX_STATIC)
}

/** The straits snapshot, as GET /api/v1/maritime/live has read it since Oct 19: ships in a watched strait, newest first, with how many per strait */
export function fleetSnapshot(fleet: Map<string, LiveShip>, now = Date.now(), connected = true) {
  const ships = [...fleet.values()].filter(s => s.area && now - s.at <= SHIP_TTL_MS).sort((a, b) => b.at - a.at).slice(0, MAX_STRAIT_SHIPS)
  const counts = new Map<string, number>()
  for (const s of ships) counts.set(s.area!, (counts.get(s.area!) ?? 0) + 1)
  return {
    at:        new Date(now).toISOString(),
    source:    'aisstream.io',
    connected,
    areas:     AIS_AREAS.map(a => ({ name: a.name, ships: counts.get(a.name) ?? 0 })),
    ships:     ships.map(s => ({ mmsi: s.mmsi, name: s.name, lat: s.lat, lon: s.lon, sog: s.sog, cog: s.cog, heading: s.heading, nav: s.nav, type: s.type, dest: s.dest, area: s.area, at: s.at })),
  }
}

/** The order of each row of the world snapshot (the API reads the names, so the order can change) */
export const WORLD_FIELDS = ['mmsi', 'lon', 'lat', 'sog', 'cog', 'heading', 'nav', 'type', 'name', 'len', 'at', 'rank'] as const
export const DETAIL_FIELDS = ['mmsi', 'dest', 'eta', 'beam', 'draught', 'imo', 'call', 'area'] as const

const round = (v: number | null, places: number): number | null => (v == null ? null : Math.round(v * 10 ** places) / 10 ** places)

/** A moving ship sends its position every few seconds: one not heard for 10 minutes is somewhere else by now */
const stillThere = (s: LiveShip, now: number) => now - s.at <= ((s.sog ?? 0) >= 1 ? MOVING_TTL_MS : SHIP_TTL_MS)

/**
 * Every ship heard in the last 30 minutes as compact rows, most notable first, with how many of each kind: where it
 * is (to about 10 m), how it is moving, what it is. Its destination and the rest are in detailsSnapshot.
 */
export function worldSnapshot(fleet: Map<string, LiveShip>, now: number, state: { connected: boolean; mode: AisMode; perMinute: number; note?: string | null }) {
  // (a ship at anchor or moored is still where it was: it reports every 3 minutes)
  const live = [...fleet.values()].filter(s => stillThere(s, now))
  const ranked = live.map(s => ({ s, rank: shipRank(s) })).sort((a, b) => b.rank - a.rank || b.s.at - a.s.at)
  const kinds: Record<ShipKind, number> = { tanker: 0, cargo: 0, passenger: 0, fishing: 0, military: 0, other: 0 }
  const rows = ranked.map(({ s, rank }) => {
    kinds[shipKind(s.type)]++
    return [s.mmsi, round(s.lon, 4), round(s.lat, 4), round(s.sog, 1), round(s.cog, 1), s.heading, s.nav, s.type, s.name, s.len, Math.round(s.at / 1000), rank]
  })
  return {
    at:         new Date(now).toISOString(),
    source:     'aisstream.io',
    connected:  state.connected,
    mode:       state.mode,
    note:       state.note ?? null,
    per_minute: state.perMinute,
    total:      rows.length,
    kinds,
    fields:     WORLD_FIELDS,
    rows,
  }
}

/** What the pop-ups add, for each ship in the world snapshot that has any of it: destination, ETA, size, numbers, strait */
export function detailsSnapshot(fleet: Map<string, LiveShip>, now: number) {
  const rows: unknown[][] = []
  for (const s of fleet.values()) {
    if (!stillThere(s, now)) continue
    if (s.dest == null && s.eta == null && s.beam == null && s.draught == null && s.imo == null && s.call == null && s.area == null) continue
    rows.push([s.mmsi, s.dest, s.eta, s.beam, s.draught, s.imo, s.call, s.area])
  }
  return { at: new Date(now).toISOString(), fields: DETAIL_FIELDS, rows }
}

/** Whether it is time to write the world (every minute while someone is looking, else every 5) and the details */
export function dueWrites(now: number, last: { world: number; details: number }, watched: boolean): { world: boolean; details: boolean } {
  // (a second's slack: the timer that asks runs every 30 seconds and may be a little early)
  return {
    world:   now - last.world >= (watched ? WORLD_WATCHED_MS : WORLD_IDLE_MS) - 1_000,
    details: now - last.details >= DETAILS_MS - 1_000,
  }
}

const BEACON_KIND: Record<string, string> = { '970': 'AIS-SART (search and rescue transponder)', '972': 'man-overboard beacon', '974': 'EPIRB distress beacon' }

/** A real distress beacon: an AIS-SART, man-overboard or EPIRB device transmitting "active" (14; 15 is its test mode) */
export function isDistressBeacon(mmsi: string, nav: number | null): boolean {
  return /^97[024]\d{6}$/.test(mmsi) && nav === 14
}

/**
 * Whether the world is too much for the server just now: handling took more than MAX_BUSY_SHARE of a core over the
 * minute, or the heap is past MAX_HEAP_SHARE of its limit. Says why, or null.
 */
export function overloaded(m: { busyMs: number; windowMs: number; heapUsed: number; heapLimit: number }): string | null {
  if (m.windowMs > 0 && m.busyMs / m.windowMs > MAX_BUSY_SHARE) {
    return `handling the world's ships took ${Math.round((100 * m.busyMs) / m.windowMs)}% of a core`
  }
  if (m.heapLimit > 0 && m.heapUsed / m.heapLimit > MAX_HEAP_SHARE) {
    return `the scraper's memory is at ${Math.round((100 * m.heapUsed) / m.heapLimit)}% of its limit`
  }
  return null
}

// ─── The connection ───────────────────────────────────────────────────────────

export interface AisConnection {
  /** Ask for another area on the same line (aisstream allows one change a second) */
  resubscribe(mode: AisMode): void
  close(): void
}

/** Opens the stream with Node's own WebSocket (compressed when aisstream agrees) and subscribes as soon as it opens */
export function connectAisStream(
  url: string, apiKey: string, mode: AisMode, onMessage: (msg: AisMessage) => void, onClose: (why: string) => void,
): AisConnection {
  let closed = false
  let lastData = Date.now()
  const decoder = new TextDecoder()
  const ws = new WebSocket(url)
  ws.binaryType = 'arraybuffer'

  const finish = (why: string) => {
    if (closed) return
    closed = true
    clearInterval(watchdog)
    try { ws.close() } catch { /* already closing */ }
    onClose(why)
  }
  const watchdog = setInterval(() => { if (Date.now() - lastData > QUIET_MS) finish('no data for 2 minutes') }, 30_000)

  ws.addEventListener('open', () => {
    lastData = Date.now()
    // the subscription has to arrive within 3 seconds of connecting
    ws.send(JSON.stringify(subscriptionFor(apiKey, mode)))
    log.info({ mode, compressed: /permessage-deflate/.test(ws.extensions) }, 'AIS stream connected and subscribed')
  })
  ws.addEventListener('message', (ev: MessageEvent) => {
    lastData = Date.now()
    const raw = typeof ev.data === 'string' ? ev.data : decoder.decode(ev.data as ArrayBuffer)
    let msg: AisMessage
    try { msg = JSON.parse(raw) as AisMessage } catch { return }   // not JSON: ignore
    onMessage(msg)
  })
  // an error is always followed by close
  ws.addEventListener('error', () => { /* the close event says why */ })
  ws.addEventListener('close', (ev: { code?: number; reason?: string }) => finish(`connection closed${ev.code ? ` (${ev.code}${ev.reason ? `: ${ev.reason.slice(0, 80)}` : ''})` : ''}`))

  return {
    resubscribe(next: AisMode) {
      if (!closed && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(subscriptionFor(apiKey, next)))
    },
    close() {
      closed = true
      clearInterval(watchdog)
      try { ws.close() } catch { /* already closing */ }
    },
  }
}

// ─── The poller ───────────────────────────────────────────────────────────────

export function startAisPoller(db: Knex, redis: Redis, _producer?: Producer | null, url = AIS_STREAM_URL): () => void {
  const apiKey = (process.env.AIS_STREAM_API_KEY || '').trim()
  if (!apiKey) {
    log.info('AIS stream off: set AIS_STREAM_API_KEY to show live ships')
    return () => {}
  }
  if (typeof WebSocket === 'undefined') {
    log.warn('AIS stream off: this Node has no WebSocket (Node 22 or later needed)')
    return () => {}
  }

  const fleet = new Map<string, LiveShip>()
  const details = new Map<string, ShipDetails>()
  let stopped = false
  let connected = false
  let failures = 0
  let messages = 0
  let mode: AisMode = 'world'
  let note: string | null = null
  let fellBackAt = 0
  let strikes = 0
  // this minute's work, and the last whole minute's message count
  let busyMs = 0
  let windowStart = performance.now()
  let perMinute = 0
  let lastPerMinute = 0
  let line: AisConnection | null = null
  let reconnect: ReturnType<typeof setTimeout> | null = null
  // when the world and the details were last written (never: at the first flush)
  const written = { world: -Infinity, details: -Infinity }

  async function fileBeacon(ship: LiveShip): Promise<void> {
    const once = await redis.set(`osint:ais:beacon:${ship.mmsi}`, '1', 'EX', 6 * 3600, 'NX').catch(() => null)
    if (once !== 'OK') return
    const hourKey = `osint:ais:beacons:${Math.floor(Date.now() / 3_600_000)}`
    const n = await redis.incr(hourKey).catch(() => BEACONS_PER_HOUR + 1)
    await redis.expire(hourKey, 3600).catch(() => {})
    if (n > BEACONS_PER_HOUR) return
    const kind = BEACON_KIND[ship.mmsi.slice(0, 3)] ?? 'distress beacon'
    try {
      await insertAndCorrelate({
        title:             `Distress beacon active near ${ship.area}: ${kind}`,
        summary:           `An ${kind} (MMSI ${ship.mmsi}) is transmitting "active" at ${ship.lat.toFixed(3)}, ${ship.lon.toFixed(3)}, near ${ship.area}. ` +
                           'One automatic AIS report via aisstream.io, not confirmed by a rescue authority yet.',
        category:          'disaster',
        severity:          'high',
        status:            'pending',
        reliability_score: 0.6,
        source_count:      1,
        source_ids:        [],
        original_urls:     [`https://www.marinetraffic.com/en/ais/details/ships/mmsi:${ship.mmsi}`],
        location:          db.raw('ST_MakePoint(?, ?)', [ship.lon, ship.lat]),
        location_name:     ship.area,
        country_code:      null,
        region:            null,
        tags:              ['osint', 'ais', 'maritime', 'distress-beacon'],
        language:          'en',
        event_time:        new Date(ship.at),
      }, { lat: ship.lat, lng: ship.lon, sourceId: 'ais' })
      log.info({ mmsi: ship.mmsi, area: ship.area }, 'AIS distress beacon filed (pending)')
    } catch (err) {
      log.debug({ err, mmsi: ship.mmsi }, 'AIS beacon story skipped')
    }
  }

  const onMessage = (msg: AisMessage) => {
    const t0 = performance.now()
    if (msg.error) { log.warn({ error: String(msg.error).slice(0, 200) }, 'AIS stream refused the subscription'); return }
    if (msg.MessageType === 'SubscriptionConfirmation') {
      log.info({ mode, compression: msg.Message?.SubscriptionConfirmation?.CompressionEnabled ?? null }, 'AIS subscription confirmed')
      return
    }
    messages++
    perMinute++
    if (!connected) { connected = true; failures = 0 }
    const ship = applyMessage(fleet, msg, Date.now(), details)
    // beacons are filed only in the watched straits (see the top of this file)
    if (ship && ship.area && isDistressBeacon(ship.mmsi, ship.nav)) void fileBeacon(ship)
    if (fleet.size > MAX_SHIPS * 1.2) prune(fleet, details)
    busyMs += performance.now() - t0
  }

  const switchTo = (next: AisMode, why: string | null) => {
    if (next === mode) return
    mode = next
    note = why
    if (next === 'straits') {
      fellBackAt = Date.now()
      // keep only what the straits need, so the memory comes back now
      for (const [k, s] of fleet) if (!s.area) fleet.delete(k)
      details.clear()
      log.warn({ why }, 'AIS: back to the straits for an hour to keep the server fast')
    } else {
      log.info('AIS: listening to the whole world again')
    }
    // the map says at once that the feed is resting, or no longer is
    written.world = -Infinity
    line?.resubscribe(next)
  }

  const retryLater = (why: string) => {
    connected = false
    line = null
    if (stopped) return
    failures++
    const wait = Math.min(300_000, 30_000 * 2 ** Math.min(failures - 1, 4))
    log.warn({ why, retryInS: wait / 1000 }, 'AIS stream down; reconnecting')
    reconnect = setTimeout(connect, wait)
  }
  const connect = () => {
    if (stopped) return
    // a line that can't even be opened is retried like one that closed, never taking the scraper down
    try {
      line = connectAisStream(url, apiKey, mode, onMessage, retryLater)
    } catch (err) {
      retryLater(`could not open the line: ${String((err as Error)?.message ?? err).slice(0, 120)}`)
    }
  }

  // each minute: is the world too much for the server?
  const check = setInterval(() => {
    const now = performance.now()
    const heap = process.memoryUsage().heapUsed
    const why = mode === 'world'
      ? overloaded({ busyMs, windowMs: now - windowStart, heapUsed: heap, heapLimit: v8.getHeapStatistics().heap_size_limit })
      : null
    log.debug({ mode, perMinute, busyMs: Math.round(busyMs), ships: fleet.size }, 'AIS minute')
    lastPerMinute = perMinute
    busyMs = 0
    perMinute = 0
    windowStart = now
    if (why) {
      strikes++
      if (strikes >= 2) { strikes = 0; switchTo('straits', why) }
    } else {
      strikes = 0
    }
    if (mode === 'straits' && fellBackAt && Date.now() - fellBackAt > WORLD_RETRY_MS) switchTo('world', null)
  }, 60_000)

  const flushOnce = async () => {
    const now = Date.now()
    prune(fleet, details, now)
    const straits = { ...fleetSnapshot(fleet, now, connected), messages }
    redis.set(AIS_LIVE_KEY, JSON.stringify(straits), 'EX', 900).catch(err => log.debug({ err }, 'AIS straits not written'))
    const watched = await redis.exists(AIS_WANTED_KEY).then(n => n > 0, () => false)
    const due = dueWrites(Date.now(), written, watched)
    if (due.world) {
      written.world = Date.now()
      const world = worldSnapshot(fleet, now, { connected, mode, perMinute: lastPerMinute, note })
      redis.set(AIS_WORLD_KEY, JSON.stringify(world), 'EX', 900).catch(err => log.debug({ err }, 'AIS world not written'))
    }
    if (due.details) {
      written.details = Date.now()
      redis.set(AIS_DETAILS_KEY, JSON.stringify(detailsSnapshot(fleet, now)), 'EX', 900).catch(err => log.debug({ err }, 'AIS details not written'))
    }
  }
  const flush = setInterval(() => { flushOnce().catch(err => log.debug({ err }, 'AIS snapshot not written')) }, FLUSH_MS)

  connect()
  log.info({ mode }, 'AIS stream starting (aisstream.io)')

  return () => {
    stopped = true
    clearInterval(flush)
    clearInterval(check)
    if (reconnect) clearTimeout(reconnect)
    line?.close()
    log.info('AIS stream stopped')
  }
}
