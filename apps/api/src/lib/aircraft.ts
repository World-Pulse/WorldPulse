/**
 * Live aircraft for the map (Oct 19, 2026, Map Lab; Devon: "Ship and Aircraft data do not populate"), all planes
 * since Dec 1, 2026 (the map roadmap's "All planes, not just military").
 *
 * Positions come from adsb.lol, a community ADS-B network whose API needs no key and whose data is under the ODbL
 * (the OpenStreetMap licence: free to use, commercially too, with credit; a database made from it stays ODbL):
 *
 *   /v2/mil                   military aircraft worldwide
 *   /v2/sqk/7700|7600|7500    aircraft squawking an emergency, radio failure or hijack
 *   /v2/type/<list>           the world's airliners and freighters, by type (AIRLINER_TYPES): adsb.lol has no
 *                             "every aircraft" list, but its type lookup takes a list, so four lookups cover them
 *
 * Read on the server at most every 2 minutes, one list after another, and only while someone is looking (served
 * up to 30 minutes old while a fresh read runs, so a slow or refusing adsb.lol never holds a page up). Each read
 * also keeps the last few positions of every plane, its trail. Aircraft flying under a privacy programme (PIA,
 * LADD) are left out. Not OpenSky: its licence rules out commercial use.
 *
 * GET /api/v1/aircraft/live still answers what it always did (military aircraft and emergency squawks, as objects)
 * for the AI tools and the developer API; the map asks for scope=world (routes/aircraft.ts).
 */

import { redis } from '../db/redis'
import { logger } from './logger'
import { aircraftContext, aircraftRank, type AircraftTier } from './aircraft-context'

export const ADSB_LOL = 'https://api.adsb.lol/v2'
export const AIRCRAFT_FRESH_MS = 2 * 60_000
export const AIRCRAFT_STALE_MS = 30 * 60_000
const STORE_KEY = 'aircraft:live:v2'
const TRAILS_KEY = 'aircraft:trails:v1'
const USER_AGENT = 'WorldPulse/1.0 (+https://world-pulse.io)'
/** A position older than this isn't "now" */
const MAX_POSITION_AGE_S = 120
/** Each API process reads the kept planes (about 1 MB) at most this often */
const STORE_READ_MS = 15_000
/** With nothing kept yet, a request waits at most this long for the first read */
export const COLD_WAIT_MS = 8_000
/** A trail keeps this many earlier positions, none older than this */
export const TRAIL_POINTS = 10
export const TRAIL_MAX_GAP_S = 20 * 60
/** A plane that moved less than this between reads adds no trail point */
const TRAIL_MIN_MOVE_DEG = 0.02

/** The world's airliners and freighters, by ICAO type designator, in four lookups of a few MB each */
export const AIRLINER_TYPES: string[][] = [
  // Airbus narrow-bodies and the A220
  ['A318', 'A319', 'A320', 'A321', 'A19N', 'A20N', 'A21N', 'BCS1', 'BCS3'],
  // Boeing narrow-bodies, the 717 and 757
  ['B712', 'B733', 'B734', 'B735', 'B736', 'B737', 'B738', 'B739', 'B37M', 'B38M', 'B39M', 'B3XM', 'B752', 'B753'],
  // wide-bodies and freighters
  ['A306', 'A30B', 'A310', 'A332', 'A333', 'A338', 'A339', 'A343', 'A346', 'A359', 'A35K', 'A388', 'B744', 'B748', 'B762', 'B763',
    'B764', 'B772', 'B773', 'B77L', 'B77W', 'B788', 'B789', 'B78X', 'MD11', 'DC10', 'IL96', 'A124'],
  // regional jets and turboprops
  ['E170', 'E75L', 'E75S', 'E190', 'E195', 'E290', 'E295', 'E135', 'E145', 'CRJ2', 'CRJ7', 'CRJ9', 'CRJX', 'AT43', 'AT45', 'AT72',
    'AT75', 'AT76', 'DH8A', 'DH8B', 'DH8C', 'DH8D', 'SF34', 'SU95', 'C919', 'AJ27'],
]

/** What one read asks adsb.lol for, in order */
export const SWEEP_PATHS = ['mil', 'sqk/7700', 'sqk/7600', 'sqk/7500', ...AIRLINER_TYPES.map(t => `type/${t.join(',')}`)]

export const EMERGENCY_SQUAWKS: Record<string, string> = {
  '7500': 'Hijack',
  '7600': 'Radio failure',
  '7700': 'Emergency',
}

export interface LiveAircraft {
  hex:       string
  callsign:  string | null
  reg:       string | null
  /** ICAO type code, e.g. "C17" */
  type:      string | null
  /** Its description, e.g. "BOEING C-17A Globemaster III" */
  desc:      string | null
  operator:  string | null
  lat:       number
  lng:       number
  /** Feet, or "ground" */
  alt:       number | 'ground' | null
  /** Ground speed, knots */
  speed:     number | null
  /** Degrees from north */
  track:     number | null
  squawk:    string | null
  /** "Emergency", "Radio failure" or "Hijack" when it squawks one */
  emergency: string | null
  military:  boolean
}

/** A plane as the map's layer knows it (Dec 1, 2026): what LiveAircraft says, and what matters about it */
export interface WorldAircraft extends LiveAircraft {
  /** Climbing (+) or descending (-), feet a minute */
  vrate:    number | null
  /** ADS-B emitter category (A1 light … A5 heavy, A7 helicopter) */
  category: string | null
  tier:     AircraftTier
  why:      string | null
  /** Seconds old its position was when read */
  seen:     number
  rank:     number
}

/** What /aircraft/live has always answered */
export interface AircraftSnapshot {
  at:       string
  source:   'adsb.lol'
  license:  'ODbL 1.0'
  aircraft: LiveAircraft[]
  counts:   { military: number; emergency: number }
  /** Reads that failed this time (the rest still count) */
  failed:   string[]
}

/** The order of each kept row (the readers use the names) */
export const AIRCRAFT_FIELDS = ['hex', 'lng', 'lat', 'alt', 'speed', 'track', 'vrate', 'callsign', 'reg', 'type', 'desc', 'operator', 'squawk',
  'emergency', 'military', 'category', 'tier', 'why', 'seen', 'rank'] as const

/** Every plane read, as compact rows (Redis STORE_KEY) */
export interface AircraftStore {
  at:      string
  source:  'adsb.lol'
  license: 'ODbL 1.0'
  counts:  { total: number; airborne: number; military: number; emergency: number; lit: number }
  failed:  string[]
  fields:  string[]
  rows:    unknown[][]
}

/** Earlier positions by plane: [lng, lat, feet or null, unix seconds] */
export type Trails = Record<string, Array<[number, number, number | null, number]>>

interface ReadsbAircraft {
  hex?: string; flight?: string; r?: string; t?: string; desc?: string; ownOp?: string
  lat?: number; lon?: number; alt_baro?: number | string; gs?: number; track?: number; true_heading?: number
  baro_rate?: number; geom_rate?: number; category?: string
  squawk?: string; emergency?: string; dbFlags?: number; seen_pos?: number; seen?: number
}

const clean = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : ''
  return s ? s.slice(0, 60) : null
}

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** One aircraft from readsb's JSON, or null (no position, too old, or flying under a privacy programme) */
export function toLiveAircraft(a: ReadsbAircraft, fromMil = false): LiveAircraft | null {
  const w = toWorldAircraft(a, fromMil)
  if (!w) return null
  const { vrate: _v, category: _c, tier: _t, why: _w, seen: _s, rank: _r, ...live } = w
  return live
}

/** One aircraft with what matters about it, or null (no position, too old, or flying under a privacy programme) */
export function toWorldAircraft(a: ReadsbAircraft, fromMil = false): WorldAircraft | null {
  const lat = finite(a.lat)
  const lng = finite(a.lon)
  const hex = clean(a.hex)?.toLowerCase().replace(/^~/, '') ?? null
  if (lat == null || lng == null || !hex || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  const flags = finite(a.dbFlags) ?? 0
  // 4: PIA (privacy ICAO address), 8: LADD (limited display): not shown
  if (flags & 4 || flags & 8) return null
  const age = finite(a.seen_pos) ?? finite(a.seen) ?? 0
  if (age > MAX_POSITION_AGE_S) return null
  const squawk = clean(a.squawk)
  const alt = a.alt_baro === 'ground' ? 'ground' : finite(a.alt_baro)
  const plane = {
    hex,
    callsign:  clean(a.flight),
    reg:       clean(a.r),
    type:      clean(a.t),
    desc:      clean(a.desc),
    operator:  clean(a.ownOp),
    lat:       Math.round(lat * 1e4) / 1e4,
    lng:       Math.round(lng * 1e4) / 1e4,
    alt,
    speed:     finite(a.gs) != null ? Math.round(a.gs as number) : null,
    track:     finite(a.track) ?? finite(a.true_heading),
    squawk,
    emergency: squawk && EMERGENCY_SQUAWKS[squawk] ? EMERGENCY_SQUAWKS[squawk] : null,
    military:  fromMil || (flags & 1) === 1,
  } satisfies LiveAircraft
  const vr = finite(a.baro_rate) ?? finite(a.geom_rate)
  const category = clean(a.category)
  const { tier, why } = aircraftContext({ ...plane, category })
  return {
    ...plane,
    vrate:    vr != null ? Math.round(vr / 64) * 64 : null,
    category,
    tier,
    why,
    seen:     Math.round(age),
    rank:     aircraftRank(tier, alt === 'ground'),
  }
}

async function readList(path: string, fetchImpl: typeof fetch): Promise<ReadsbAircraft[]> {
  const res = await fetchImpl(`${ADSB_LOL}/${path}`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal:  AbortSignal.timeout(25_000),
  })
  if (!res.ok) throw new Error(`${path.slice(0, 40)}: HTTP ${res.status}`)
  const json = await res.json() as { ac?: ReadsbAircraft[] }
  return Array.isArray(json.ac) ? json.ac : []
}

/** A short name for a read, for logs and `failed` ("type/A318,A319,…" is "airliners 1") */
const pathName = (path: string) => (path.startsWith('type/') ? `airliners ${SWEEP_PATHS.filter(p => p.startsWith('type/')).indexOf(path) + 1}` : path)

/** Reads adsb.lol now: the lists in `paths`, one after another (a moment apart), each plane once */
export async function readWorld(fetchImpl: typeof fetch = fetch, pauseMs = 1_500, paths: readonly string[] = SWEEP_PATHS): Promise<{ planes: WorldAircraft[]; failed: string[] }> {
  const byHex = new Map<string, WorldAircraft>()
  const failed: string[] = []
  for (const [i, path] of paths.entries()) {
    if (i > 0 && pauseMs > 0) await new Promise(r => setTimeout(r, pauseMs))
    try {
      for (const raw of await readList(path, fetchImpl)) {
        const a = toWorldAircraft(raw, path === 'mil')
        if (!a) continue
        const had = byHex.get(a.hex)
        if (!had) { byHex.set(a.hex, a); continue }
        // the same plane in two lists: military once is military; an emergency stays one
        const military = had.military || a.military
        const merged = { ...had, ...a, military, emergency: a.emergency ?? had.emergency }
        const { tier, why } = aircraftContext(merged)
        byHex.set(a.hex, { ...merged, tier, why, rank: aircraftRank(tier, merged.alt === 'ground') })
      }
    } catch (err) {
      failed.push(pathName(path))
      logger.warn({ err, path: pathName(path) }, 'adsb.lol read failed')
    }
  }
  return { planes: [...byHex.values()], failed }
}

/** The planes as kept rows, most notable first */
export function packStore(planes: readonly WorldAircraft[], failed: string[], at: string): AircraftStore {
  const sorted = [...planes].sort((a, b) => b.rank - a.rank)
  return {
    at, source: 'adsb.lol', license: 'ODbL 1.0',
    counts: {
      total:     planes.length,
      airborne:  planes.filter(p => p.alt !== 'ground').length,
      military:  planes.filter(p => p.military).length,
      emergency: planes.filter(p => p.emergency).length,
      lit:       planes.filter(p => p.tier >= 2).length,
    },
    failed,
    fields: [...AIRCRAFT_FIELDS],
    rows:   sorted.map(p => AIRCRAFT_FIELDS.map(f => (f === 'military' ? (p.military ? 1 : 0) : p[f] ?? null))),
  }
}

/** One kept row back as a plane */
export function unpack(store: Pick<AircraftStore, 'fields'>, row: unknown[]): WorldAircraft {
  const o: Record<string, unknown> = {}
  store.fields.forEach((f, i) => { o[f] = row[i] })
  o.military = o.military === 1 || o.military === true
  return o as unknown as WorldAircraft
}

/** What /aircraft/live has always answered: military aircraft and emergency squawks, as objects */
export function classicSnapshot(store: AircraftStore): AircraftSnapshot {
  const at = (f: string) => store.fields.indexOf(f)
  const mil = at('military'), sos = at('emergency')
  const aircraft = store.rows
    .filter(r => r[mil] === 1 || r[mil] === true || (r[sos] != null && r[sos] !== ''))
    .map(r => {
      const { vrate: _v, category: _c, tier: _t, why: _w, seen: _s, rank: _r, ...live } = unpack(store, r)
      return live as LiveAircraft
    })
  return {
    at: store.at, source: 'adsb.lol', license: 'ODbL 1.0', aircraft,
    counts: { military: aircraft.filter(a => a.military).length, emergency: aircraft.filter(a => a.emergency).length },
    failed: store.failed,
  }
}

/**
 * The trails after a new read: each plane's earlier trail plus where it was at the last read (when it moved and
 * the last read is under 20 minutes old), the last TRAIL_POINTS kept; planes no longer seen are dropped
 */
export function nextTrails(previous: AircraftStore | null, trails: Trails, planes: readonly WorldAircraft[], nowS: number): Trails {
  const out: Trails = {}
  if (!previous) return out
  const prevS = Math.round(Date.parse(previous.at) / 1000)
  if (!Number.isFinite(prevS) || nowS - prevS > TRAIL_MAX_GAP_S) return out
  const f = (name: string) => previous.fields.indexOf(name)
  const iHex = f('hex'), iLng = f('lng'), iLat = f('lat'), iAlt = f('alt')
  const before = new Map(previous.rows.map(r => [String(r[iHex]), r]))
  for (const p of planes) {
    const was = before.get(p.hex)
    const kept = (trails[p.hex] ?? []).filter(pt => nowS - pt[3] <= TRAIL_MAX_GAP_S * TRAIL_POINTS)
    if (was) {
      const lng = Number(was[iLng]), lat = Number(was[iLat])
      const alt = typeof was[iAlt] === 'number' ? was[iAlt] as number : null
      const last = kept.at(-1)
      const moved = Math.abs(lng - p.lng) + Math.abs(lat - p.lat) >= TRAIL_MIN_MOVE_DEG
      if (moved && (!last || last[0] !== lng || last[1] !== lat)) kept.push([lng, lat, alt, prevS])
    }
    if (kept.length) out[p.hex] = kept.slice(-TRAIL_POINTS)
  }
  return out
}

let refreshing: Promise<AircraftStore | null> | null = null
let kept: { readAt: number; store: AircraftStore | null } | null = null

const LOCK_KEY = 'aircraft:live:lock'

/** For tests: forget what this process keeps */
export function forgetAircraft(): void { kept = null; refreshing = null }

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await redis.get(key)
    return raw ? JSON.parse(raw) as T : null
  } catch {
    return null
  }
}

function refresh(): Promise<AircraftStore | null> {
  if (!refreshing) {
    refreshing = (async () => {
      // one read at a time across the API's processes (a read takes up to a few minutes when adsb.lol is slow)
      const lock = await redis.set(LOCK_KEY, '1', 'EX', 240, 'NX').catch(() => 'OK')
      if (lock !== 'OK') return null
      try {
        const { planes, failed } = await readWorld()
        // a read where everything failed keeps the last good one
        if (planes.length === 0 && failed.length > 0) return null
        const at = new Date().toISOString()
        const [previous, trails] = await Promise.all([readJson<AircraftStore>(STORE_KEY), readJson<Trails>(TRAILS_KEY)])
        const store = packStore(planes, failed, at)
        const next = nextTrails(previous, trails ?? {}, planes, Math.round(Date.parse(at) / 1000))
        const keepS = Math.ceil(AIRCRAFT_STALE_MS / 1000)
        await Promise.all([
          redis.set(STORE_KEY, JSON.stringify(store), 'EX', keepS).catch(() => {}),
          redis.set(TRAILS_KEY, JSON.stringify(next), 'EX', keepS).catch(() => {}),
        ])
        kept = { readAt: Date.now(), store }
        return store
      } finally {
        await redis.del(LOCK_KEY).catch(() => {})
      }
    })()
      .catch(() => null)
      .finally(() => { refreshing = null })
  }
  return refreshing
}

/**
 * Every plane kept: read from Redis at most every 15 seconds per process; fresh for 2 minutes, older (up to 30)
 * served while a new read runs
 */
export async function aircraftStore(now = Date.now()): Promise<AircraftStore | null> {
  let store = kept && now - kept.readAt < STORE_READ_MS ? kept.store : null
  if (!store) {
    store = await readJson<AircraftStore>(STORE_KEY)
    if (store && !(Array.isArray(store.rows) && Array.isArray(store.fields))) store = null
    if (store) kept = { readAt: now, store }
  }
  if (store) {
    if (now - Date.parse(store.at) > AIRCRAFT_FRESH_MS) void refresh()
    return store
  }
  // nothing kept yet (a first read takes up to a minute): wait a little, then answer without it; the read goes on
  return Promise.race([refresh(), new Promise<null>(resolve => setTimeout(() => resolve(null), COLD_WAIT_MS))])
}

/** What /aircraft/live has always answered: military aircraft and emergency squawks now */
export async function liveAircraft(now = Date.now()): Promise<AircraftSnapshot | null> {
  const store = await aircraftStore(now)
  return store ? classicSnapshot(store) : null
}

let trailsKept: { readAt: number; trails: Trails } | null = null

/** One plane's trail (earlier positions, oldest first) */
export async function trailOf(hex: string, now = Date.now()): Promise<Trails[string]> {
  if (!trailsKept || now - trailsKept.readAt > STORE_READ_MS) {
    trailsKept = { readAt: now, trails: (await readJson<Trails>(TRAILS_KEY)) ?? {} }
  }
  return trailsKept.trails[hex] ?? []
}

/** One plane from the kept read, by its ICAO hex */
export async function findAircraft(hex: string): Promise<{ store: AircraftStore; plane: WorldAircraft } | null> {
  const store = await aircraftStore()
  if (!store) return null
  const i = store.fields.indexOf('hex')
  const row = store.rows.find(r => r[i] === hex)
  return row ? { store, plane: unpack(store, row) } : null
}
