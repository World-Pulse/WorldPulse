/**
 * Maritime Intelligence API
 *
 * Returns carrier strike group positions and AIS distress vessel signals
 * from the last 24 hours, sourced from the signals table.
 *
 * GET /api/v1/maritime/vessels
 *   - category IN ('military', 'maritime') with status IN ('verified', 'pending')
 *   - Classifies each signal as 'carrier' | 'vessel' | 'dark_ship'
 *   - Redis-cached for 5 minutes (key: 'maritime:vessels')
 *   - Rate limited to 30 req/min
 */

import type { FastifyPluginAsync } from 'fastify'
import type { Knex } from 'knex'
import { db } from '../db/postgres'
import { redis } from '../db/redis'
import { optionalAuth } from '../middleware/auth'
import { NAVAL_SHIP_NAME, firstOfEach, headlineKey, isShipHeadline, notOffSea, pgToJs } from '../lib/sea-headlines'
import { longQuery } from '../lib/long-query'
import { staleWhileRevalidate } from '../lib/swr-cache'
import { CHOKEPOINTS } from '../lib/chokepoints'
import { boundedInt, parseView, thinToView, type View } from '../lib/map-view'
import { bestMatches, findQuery, type FindMatch } from '../lib/map-find'
import { seaRoute } from '../lib/sea-route'

/** The Naval intelligence query's own time limit, off the request path (lib/long-query.ts) */
const VESSELS_QUERY_SECONDS = 30

// Carrier data inlined here to avoid cross-package import in the API
export const CARRIER_REGISTRY_ALIASES: Array<{
  hull: string
  name: string
  fleet: string
  aliases: string[]
}> = [
  { hull: 'CVN-78', name: 'USS Gerald R. Ford',         fleet: 'Atlantic Fleet / 2nd Fleet', aliases: ['Gerald Ford', 'Ford', 'CVN-78', 'CVN 78'] },
  { hull: 'CVN-73', name: 'USS George Washington',      fleet: '7th Fleet',                  aliases: ['George Washington', 'GW', 'CVN-73', 'CVN 73'] },
  { hull: 'CVN-75', name: 'USS Harry S. Truman',        fleet: 'Atlantic Fleet / 2nd Fleet', aliases: ['Harry Truman', 'Truman', 'HST', 'CVN-75', 'CVN 75'] },
  { hull: 'CVN-71', name: 'USS Theodore Roosevelt',     fleet: 'Pacific Fleet / 3rd Fleet',  aliases: ['Theodore Roosevelt', 'TR', 'CVN-71', 'CVN 71'] },
  { hull: 'CVN-72', name: 'USS Abraham Lincoln',        fleet: 'Pacific Fleet / 3rd Fleet',  aliases: ['Abraham Lincoln', 'Lincoln', 'CVN-72', 'CVN 72'] },
  { hull: 'CVN-70', name: 'USS Carl Vinson',            fleet: 'Pacific Fleet / 3rd Fleet',  aliases: ['Carl Vinson', 'Vinson', 'CVN-70', 'CVN 70'] },
  { hull: 'CVN-69', name: 'USS Dwight D. Eisenhower',   fleet: 'Atlantic Fleet / 2nd Fleet', aliases: ['Dwight Eisenhower', 'Eisenhower', 'Ike', 'CVN-69', 'CVN 69'] },
  { hull: 'CVN-68', name: 'USS Nimitz',                 fleet: 'Pacific Fleet / 3rd Fleet',  aliases: ['Nimitz', 'CVN-68', 'CVN 68'] },
  { hull: 'CVN-74', name: 'USS John C. Stennis',        fleet: 'Pacific Fleet / 3rd Fleet',  aliases: ['John Stennis', 'Stennis', 'CVN-74', 'CVN 74'] },
  { hull: 'CVN-76', name: 'USS Ronald Reagan',          fleet: 'Pacific Fleet / 3rd Fleet',  aliases: ['Ronald Reagan', 'Reagan', 'RR', 'CVN-76', 'CVN 76'] },
  { hull: 'CVN-77', name: 'USS George H.W. Bush',       fleet: 'Atlantic Fleet / 2nd Fleet', aliases: ['George Bush', 'H.W. Bush', 'GHWB', 'CVN-77', 'CVN 77'] },
]

// ─── Constants ────────────────────────────────────────────────────────────────

/** Redis TTL for maritime vessel cache: 5 minutes */
export const MARITIME_CACHE_TTL = 300

/** Rate limit for maritime endpoints: requests per minute */
export const MARITIME_RATE_LIMIT = 30
/** The map's search box (Dec 9, 2026) */
export const SHIP_FIND_RATE_LIMIT = 60
export const SHIP_FIND_LIMIT = 8

/** Redis key for the maritime vessels cache */
export const MARITIME_CACHE_KEY = 'maritime:vessels'

/**
 * A headline about navies and warships, or a named carrier (PostgreSQL, ~*):
 * the Naval intelligence layer's stories (Oct 19, 2026). USS, HMS and INS are
 * matched case-sensitively instead (NAVAL_SHIP_NAME): here "break-ins" was INS.
 */
const NAVAL_WORDS = 'navy|navies|naval|warships?|destroyers?|frigates?|corvettes?|submarines?|aircraft carriers?|carrier strike group|amphibious assault ship|dark (ship|vessel)s?|AIS (off|gap)|transponder (off|disabled)|' +
  CARRIER_REGISTRY_ALIASES.map(c => c.name.replace(/[.]/g, '\\.')).join('|')
export const NAVAL_HEADLINE = '\\m(' + NAVAL_WORDS + ')\\M'

/**
 * What the database looks for: ONE pattern per story (two more took the
 * query past the database's 5-second limit, Oct 19, 3:22 PM). The ship
 * prefixes are in it, case-insensitive; isNavalHeadline then checks them
 * case-sensitively and leaves out the phrases that aren't about the sea.
 */
export const NAVAL_CANDIDATE = '\\m(USS|HMS|INS|HMAS|HMCS|' + NAVAL_WORDS + ')\\M'

const NAVAL_JS = pgToJs(NAVAL_HEADLINE)
const SHIP_NAME_JS = pgToJs(NAVAL_SHIP_NAME, '')

/** Naval news, for the Naval intelligence layer (on the database's candidates) */
export function isNavalHeadline(title: string): boolean {
  return notOffSea(title) && (NAVAL_JS.test(title) || SHIP_NAME_JS.test(title))
}

/**
 * Sea news for the Maritime page's lists. Their tag filter (shipping, ports,
 * or any military story) let road-freight and trucking stories through ("Failed
 * CDL exams ...", "Freight Fraud Gets More Strategic ..." led the page on
 * Oct 19, 2026), so the rows it finds are checked by headline, as the map's
 * Ships and Naval intelligence layers are.
 */
export function isSeaHeadline(title: string): boolean {
  return isShipHeadline(title) || isNavalHeadline(title)
}

/** The newest rows the lists read before the headline check (the check drops some) */
export const SEA_LIST_READ = 400

/**
 * GET /signals reads a week of reports; on Oct 26, 2026 it crossed the pool's
 * 5 seconds and answered 500 every time. Kept in Redis instead and remade off
 * the request path by one process at a time, with its own time limit
 * (lib/long-query.ts, lib/swr-cache.ts), as GET /overview already is.
 *
 * Kept 12 hours past fresh (Nov 22, 2026; was 6): after a quiet evening or
 * night of 8 to 10 hours nothing was kept, so the first ask waited for the
 * week's read and gave up at 20 seconds (in four of the week's mornings and
 * evenings). Kept, it gets the last list at once while a new one is made.
 */
export const SEA_SIGNALS_QUERY_SECONDS = 25
export const SEA_SIGNALS_KEEP = { freshSeconds: 120, staleSeconds: 12 * 3_600, lockSeconds: 60 }

/** How long the Maritime overview is kept: 12 hours past fresh, like the feed (SEA_SIGNALS_KEEP; Nov 23, 2026) */
export const SEA_OVERVIEW_KEEP = { freshSeconds: MARITIME_CACHE_TTL, staleSeconds: 12 * 3_600, lockSeconds: 60 }

/**
 * The Maritime overview's newest reports about the sea (48 hours, SEA_LIST_READ
 * at most), read as a set first and then sorted, as the feed is
 * (seaSignalsRead, Nov 23, 2026): asked for the newest directly, the read can
 * walk all of the two days' reports from the newest down to find the few
 * about the sea.
 */
export function seaRecentRead(trx: Knex | Knex.Transaction) {
  const sea = trx('signals')
    .whereIn('status', ['verified', 'pending'])
    .whereRaw("created_at > now() - interval '48 hours'")
    .whereRaw("(category IN ('military','maritime','economy','conflict') AND (tags @> ARRAY['maritime']::text[] OR tags @> ARRAY['shipping']::text[] OR tags @> ARRAY['naval']::text[] OR category = 'military'))")
    .select('id', 'title', 'category', 'severity', 'location_name', 'source_url', 'created_at',
      trx.raw('ST_X(location::geometry) as lng'),
      trx.raw('ST_Y(location::geometry) as lat'),
    )
  return trx.queryBuilder().withMaterialized('sea', sea).select('*').from('sea').orderBy('created_at', 'desc').limit(SEA_LIST_READ)
}

/**
 * The maritime feed's read (GET /signals): the week's reports about the sea,
 * newest first, SEA_LIST_READ at most.
 *
 * Read as a set first, then sorted (Nov 22, 2026). Asked for the newest 400
 * directly, the query can walk the week's reports from the newest down until
 * 400 match, and only a few in a thousand are about the sea (661 of the week's
 * by the overview's count): on the evening of Nov 22 it ran past its 25 seconds
 * and answered 500, so nothing was kept. Taken as a set (a
 * materialized WITH, which the planner can't fold into the sort), Postgres can
 * pick them out by category or tag (idx_signals_category, idx_signals_tags)
 * and sort the few.
 */
export function seaSignalsRead(trx: Knex | Knex.Transaction, o: { type: string; place: string; radius?: number }) {
  let sea = trx('signals')
    .whereIn('status', ['verified', 'pending'])
    .whereRaw("(category IN ('military','maritime','economy','conflict') AND (tags @> ARRAY['maritime']::text[] OR tags @> ARRAY['shipping']::text[] OR tags @> ARRAY['naval']::text[] OR tags @> ARRAY['piracy']::text[] OR tags @> ARRAY['ports']::text[] OR category = 'military'))")
    .whereRaw("created_at > now() - interval '7 days'")

  if (o.type === 'piracy')     sea = sea.whereRaw("tags @> ARRAY['piracy']::text[]")
  if (o.type === 'naval')      sea = sea.where('category', 'military')
  if (o.type === 'shipping')   sea = sea.whereRaw("tags @> ARRAY['shipping']::text[]")
  if (o.type === 'port')       sea = sea.whereRaw("tags @> ARRAY['ports']::text[]")
  if (o.type === 'sanctions')  sea = sea.whereRaw("tags @> ARRAY['sanctions']::text[]")

  // Geographic proximity filter — filter signals near a chokepoint
  if (o.place) {
    const [lat, lng] = o.place.split(',').map(Number)
    const radiusMeters = (o.radius ?? 500) * 1000
    sea = sea.whereRaw(
      'location IS NOT NULL AND ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography, ?)',
      [lng, lat, radiusMeters]
    )
  }

  sea = sea.select(
    'id', 'title', 'category', 'severity', 'reliability_score',
    'location_name', 'source_url', 'created_at',
    trx.raw('ST_X(location::geometry) as lng'),
    trx.raw('ST_Y(location::geometry) as lat'),
  )
  return trx.queryBuilder().withMaterialized('sea', sea).select('*').from('sea').orderBy('created_at', 'desc').limit(SEA_LIST_READ)
}

/** "lat,lng" rounded to about a kilometre, or '' when it isn't two numbers (then no place filter, as before) */
export function nearKey(near: string | undefined): string {
  if (!near) return ''
  const [lat, lng] = near.split(',').map(s => parseFloat(s))
  return Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(2)},${lng.toFixed(2)}` : ''
}

// ─── Types ────────────────────────────────────────────────────────────────────

export type VesselType = 'carrier' | 'vessel' | 'dark_ship'

export interface MaritimeVessel {
  id:          string
  title:       string
  lat:         number
  lng:         number
  type:        VesselType
  fleet:       string | null
  status_text: string
  severity:    string
  created_at:  string
}

// ─── Helpers (exported for unit tests) ───────────────────────────────────────

/**
 * The carrier a headline names, if any (Oct 19, 2026). Aliases used to match
 * anywhere in the text, so "TR" matched "patrol" and "destroyer", "GW" and
 * "Ford" matched inside other words, and every naval story became a carrier.
 * Now an alias counts only as a whole word (the two- and three-letter ones in
 * capitals), and only in a headline that says carrier, USS or a hull number.
 */
const CARRIER_CONTEXT = /\b(carriers?|USS|CVN[- ]?\d{2})\b/i
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function carrierIn(title: string): (typeof CARRIER_REGISTRY_ALIASES)[number] | null {
  if (!CARRIER_CONTEXT.test(title)) return null
  for (const entry of CARRIER_REGISTRY_ALIASES) {
    for (const alias of [entry.hull, entry.name.replace(/^USS /, ''), ...entry.aliases]) {
      const re = new RegExp(`(^|[^A-Za-z0-9])${escapeRe(alias)}($|[^A-Za-z0-9])`, alias.length <= 3 ? '' : 'i')
      if (re.test(title)) return entry
    }
  }
  return null
}

/**
 * Classify a signal as a carrier, generic vessel, or dark ship based on title
 * and category. Military signals with carrier aliases → 'carrier'.
 * Maritime signals with dark ship keywords → 'dark_ship'.
 * Everything else → 'vessel'.
 */
export function classifyVesselType(title: string, category: string, anyCategory = false): VesselType {
  const lower = title.toLowerCase()

  // (anyCategory: the naval stories are found by their headlines, Oct 19, 2026)
  if ((category === 'military' || anyCategory) && carrierIn(title)) return 'carrier'

  const DARK_SHIP_KEYWORDS = [
    'dark ship', 'ais off', 'ais gap', 'transponder off',
    'transponder disabled', 'dark vessel', 'untracked vessel',
  ]
  if (DARK_SHIP_KEYWORDS.some(kw => lower.includes(kw))) return 'dark_ship'

  return 'vessel'
}

/**
 * Extract fleet assignment from a signal title by matching CARRIER_REGISTRY_ALIASES.
 * Returns null if no carrier match found.
 */
export function parseFleetFromTitle(title: string): string | null {
  return carrierIn(title)?.fleet ?? null
}

/**
 * Returns true if lat/lng are valid WGS-84 coordinates.
 */
export function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    isFinite(lat) &&
    isFinite(lng) &&
    lat >= -90  && lat <= 90 &&
    lng >= -180 && lng <= 180 &&
    !(lat === 0 && lng === 0)
  )
}

// ─── Route ────────────────────────────────────────────────────────────────────

// ─── Chokepoint Registry (lib/chokepoints.ts, shared with the AI assistants' shipping tool) ─────

export { CHOKEPOINTS }

// ─── Route ────────────────────────────────────────────────────────────────────

// ─── Live ships (aisstream.io) ─────────────────────────────────────────────────

/** The ships in the 12 straits and canals, which the scraper writes every 30 s (apps/scraper/src/sources/ais.ts) */
export const AIS_LIVE_KEY = 'ais:live:v1'
/** Every ship heard in the last 30 minutes, as compact rows, most notable first (Dec 1, 2026: ships worldwide) */
export const AIS_WORLD_KEY = 'ais:world:v1'
/** Their destinations, ETAs, sizes and numbers, for the pop-ups (written every 5 minutes) */
export const AIS_DETAILS_KEY = 'ais:details:v1'
/** Set while someone looks at ships worldwide: the scraper then writes the world every minute instead of every 5 */
export const AIS_WANTED_KEY = 'ais:world:wanted'
/** How long one look keeps it set (the map asks again every minute while it is open), and how often a process sets it */
const WANTED_S = 600
const WANTED_EVERY_MS = 60_000

export type ShipKind = 'tanker' | 'cargo' | 'passenger' | 'fishing' | 'military' | 'other'

/** What a ship is, from its AIS type code (80s tanker, 70s cargo, 60s passenger, 30 fishing, 35 military, 55 law enforcement) */
export function shipKind(type: number | null | undefined): ShipKind {
  if (type == null) return 'other'
  if (type >= 80 && type <= 89) return 'tanker'
  if (type >= 70 && type <= 79) return 'cargo'
  if (type >= 60 && type <= 69) return 'passenger'
  if (type === 30) return 'fishing'
  if (type === 35 || type === 55) return 'military'
  return 'other'
}

interface LiveShipRow { mmsi: string; name: string | null; lat: number; lon: number; sog: number | null; cog: number | null; heading: number | null; nav: number | null; type: number | null; dest: string | null; area: string; at: number }

/** The fleet as GeoJSON for the map (positions rounded to about 100 m) */
export function liveShipsGeoJson(snap: { ships?: LiveShipRow[] } | null) {
  const ships = Array.isArray(snap?.ships) ? snap!.ships : []
  return ships
    .filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon))
    .map(s => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [Math.round(s.lon * 1e3) / 1e3, Math.round(s.lat * 1e3) / 1e3] },
      properties: {
        mmsi: s.mmsi, name: s.name, kind: shipKind(s.type), sog: s.sog, cog: s.cog, heading: s.heading,
        nav: s.nav, dest: s.dest, area: s.area, seen: new Date(s.at).toISOString(),
      },
    }))
}

// ─── Ships worldwide (Dec 1, 2026) ─────────────────────────────────────────────

/** The scraper's world snapshot (apps/scraper/src/sources/ais.ts worldSnapshot) */
export interface WorldFleet {
  at:         string
  connected:  boolean
  /** "straits" while the scraper rests the server (it says why in note) */
  mode:       'world' | 'straits'
  note:       string | null
  per_minute: number
  total:      number
  kinds:      Record<string, number>
  fields:     string[]
  rows:       unknown[][]
}

/** What the map gets for each ship: [mmsi, lng, lat, kind, heading, cog, sog, nav, len, name] */
export const SHIP_VIEW_FIELDS = ['mmsi', 'lng', 'lat', 'kind', 'heading', 'cog', 'sog', 'nav', 'len', 'name'] as const
/** The scraper's details snapshot (apps/scraper/src/sources/ais.ts detailsSnapshot) */
export interface WorldDetails {
  at:     string
  fields: string[]
  rows:   unknown[][]
}

/** At most this many ships to the map at once (an even spread of the most notable when there are more) */
export const SHIPS_IN_VIEW_DEFAULT = 3_000
export const SHIPS_IN_VIEW_MAX = 6_000
/** Each API process reads the world snapshot (a few MB) at most this often */
const WORLD_READ_MS = 20_000

let worldKept: { readAt: number; fleet: WorldFleet | null; byMmsi: Map<string, unknown[]> | null } | null = null
let worldReading: Promise<WorldFleet | null> | null = null

let detailsKept: { readAt: number; byMmsi: Map<string, Record<string, unknown>> } | null = null
let detailsReading: Promise<Map<string, Record<string, unknown>>> | null = null
let wantedSaidAt = 0

/** For tests: forget the kept snapshots */
export function forgetWorldFleet(): void { worldKept = null; worldReading = null; detailsKept = null; detailsReading = null; wantedSaidAt = 0 }

/** Tell the scraper someone is looking at ships worldwide (at most once a minute per process; failures don't matter) */
export function sayWorldWanted(now = Date.now()): void {
  if (now - wantedSaidAt < WANTED_EVERY_MS) return
  wantedSaidAt = now
  redis.set(AIS_WANTED_KEY, '1', 'EX', WANTED_S).catch(() => { /* the world is still written every 5 minutes */ })
}

/** The details snapshot by MMSI, read from Redis at most every minute per process (one read at a time) */
export async function worldDetails(now = Date.now()): Promise<Map<string, Record<string, unknown>>> {
  if (detailsKept && now - detailsKept.readAt < WANTED_EVERY_MS) return detailsKept.byMmsi
  if (!detailsReading) {
    detailsReading = (async () => {
      try {
        const raw = await redis.get(AIS_DETAILS_KEY)
        const snap = raw ? JSON.parse(raw) as WorldDetails : null
        const byMmsi = new Map<string, Record<string, unknown>>()
        if (snap && Array.isArray(snap.fields) && Array.isArray(snap.rows)) {
          for (const r of snap.rows) {
            if (!Array.isArray(r)) continue
            const one: Record<string, unknown> = {}
            snap.fields.forEach((f, i) => { one[f] = r[i] })
            byMmsi.set(String(one.mmsi), one)
          }
        }
        detailsKept = { readAt: Date.now(), byMmsi }
        return byMmsi
      } catch {
        return detailsKept?.byMmsi ?? new Map()
      } finally {
        detailsReading = null
      }
    })()
  }
  return detailsReading
}

/** The world snapshot, read from Redis at most every 20 seconds per process (one read at a time) */
export async function worldFleet(now = Date.now()): Promise<WorldFleet | null> {
  if (worldKept && now - worldKept.readAt < WORLD_READ_MS) return worldKept.fleet
  if (!worldReading) {
    worldReading = (async () => {
      try {
        const raw = await redis.get(AIS_WORLD_KEY)
        const fleet = raw ? JSON.parse(raw) as WorldFleet : null
        worldKept = { readAt: Date.now(), fleet: fleet && Array.isArray(fleet.rows) && Array.isArray(fleet.fields) ? fleet : null, byMmsi: null }
        return worldKept.fleet
      } catch {
        return worldKept?.fleet ?? null
      } finally {
        worldReading = null
      }
    })()
  }
  return worldReading
}

/** Where each field is in the snapshot's rows */
function fieldIndex(fleet: WorldFleet): Record<string, number> {
  const at: Record<string, number> = {}
  fleet.fields.forEach((f, i) => { at[f] = i })
  return at
}

const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/** The ships in the map's view, at most `limit`, as the map's compact rows */
export function shipsInView(fleet: WorldFleet, view: View, limit: number): { rows: unknown[][]; inView: number } {
  const i = fieldIndex(fleet)
  const { shown, inView } = thinToView(fleet.rows, view, limit, r => ({ lng: Number(r[i.lon!]), lat: Number(r[i.lat!]), rank: Number(r[i.rank!]) || 0 }))
  const rows = shown.map(r => [
    String(r[i.mmsi!]),
    Math.round(Number(r[i.lon!]) * 1e4) / 1e4,
    Math.round(Number(r[i.lat!]) * 1e4) / 1e4,
    shipKind(numOrNull(r[i.type!])),
    numOrNull(r[i.heading!]),
    numOrNull(r[i.cog!]),
    numOrNull(r[i.sog!]),
    numOrNull(r[i.nav!]),
    numOrNull(r[i.len!]),
    strOrNull(r[i.name!]),
  ])
  return { rows, inView }
}

/**
 * Everything known about one ship, for its pop-up: its row in the world snapshot, with its destination, ETA, size and
 * numbers from the details snapshot (`extra`; older world snapshots carried them in the row)
 */
export function shipDetails(fleet: WorldFleet, row: unknown[], extra: Record<string, unknown> = {}) {
  const i = fieldIndex(fleet)
  const at = numOrNull(row[i.at!])
  const pick = (f: string): unknown => (i[f] !== undefined ? row[i[f]!] : extra[f])
  return {
    mmsi:    String(row[i.mmsi!]),
    name:    strOrNull(row[i.name!]),
    kind:    shipKind(numOrNull(row[i.type!])),
    type:    numOrNull(row[i.type!]),
    lng:     numOrNull(row[i.lon!]),
    lat:     numOrNull(row[i.lat!]),
    sog:     numOrNull(row[i.sog!]),
    cog:     numOrNull(row[i.cog!]),
    heading: numOrNull(row[i.heading!]),
    nav:     numOrNull(row[i.nav!]),
    dest:    strOrNull(pick('dest')),
    eta:     strOrNull(pick('eta')),
    len:     numOrNull(row[i.len!]),
    beam:    numOrNull(pick('beam')),
    draught: numOrNull(pick('draught')),
    imo:     numOrNull(pick('imo')),
    call:    strOrNull(pick('call')),
    area:    strOrNull(pick('area')),
    seen:    at != null ? new Date(at * 1000).toISOString() : null,
  }
}

/** One ship by its MMSI, from the kept snapshot (looked up through an index made once per read) */
export async function findShip(mmsi: string): Promise<{ fleet: WorldFleet; row: unknown[] } | null> {
  const fleet = await worldFleet()
  if (!fleet || !worldKept || worldKept.fleet !== fleet) return null
  if (!worldKept.byMmsi) {
    const i = fieldIndex(fleet).mmsi!
    worldKept.byMmsi = new Map(fleet.rows.map(r => [String(r[i]), r]))
  }
  const row = worldKept.byMmsi.get(mmsi)
  return row ? { fleet, row } : null
}

const numberRows = new WeakMap<object, unknown[][]>()

/** The details snapshot as rows [mmsi, imo, call] for searching, made once per read */
function detailNumbers(details: Map<string, Record<string, unknown>>): unknown[][] {
  let rows = numberRows.get(details)
  if (!rows) {
    rows = [...details.values()].map(d => [String(d.mmsi), d.imo ?? null, d.call ?? null])
    numberRows.set(details, rows)
  }
  return rows
}

/**
 * Ships anywhere by name, MMSI, IMO number or call sign (the map's search box, Dec 9, 2026): the world snapshot's names
 * and MMSIs, the details snapshot's IMO numbers and call signs, the best fits first, each ship once
 */
export async function findShips(query: string, limit = SHIP_FIND_LIMIT) {
  const [fleet, details] = await Promise.all([worldFleet(), worldDetails()])
  if (!fleet) return { at: null as string | null, ships: [] as Array<Record<string, unknown>> }
  const i = fieldIndex(fleet)
  const rank = (r: unknown[]) => Number(r[i.rank!]) || 0
  const plain = query.replace(/^(?:IMO|MMSI)(?=\d)/, '')
  const byName = bestMatches(fleet.rows, [{ index: i.name!, name: 'name' }, { index: i.mmsi!, name: 'mmsi' }], [query, plain], limit)
  const byNumber: FindMatch[] = []
  for (const m of bestMatches(detailNumbers(details), [{ index: 1, name: 'imo' }, { index: 2, name: 'call' }], [query, plain], limit)) {
    const found = await findShip(String(m.row[0]))
    if (found) byNumber.push({ ...m, row: found.row })
  }
  const seen = new Set<string>()
  const ships: Array<Record<string, unknown>> = []
  for (const m of [...byName, ...byNumber].sort((a, b) => b.score - a.score || rank(b.row) - rank(a.row))) {
    const d = shipDetails(fleet, m.row, details.get(String(m.row[i.mmsi!])))
    if (seen.has(d.mmsi)) continue
    seen.add(d.mmsi)
    ships.push({ mmsi: d.mmsi, name: d.name, kind: d.kind, lng: d.lng, lat: d.lat, sog: d.sog, dest: d.dest, imo: d.imo, call: d.call, on: m.on })
    if (ships.length >= limit) break
  }
  return { at: fleet.at as string | null, ships }
}

export const registerMaritimeRoutes: FastifyPluginAsync = async (app) => {

  app.addHook('onRoute', (routeOptions) => {
    routeOptions.schema ??= {}
    routeOptions.schema.tags = routeOptions.schema.tags ?? ['maritime']
  })

  // ── GET /overview ──────────────────────────────────────────────────────────
  // Summary stats: chokepoints, signal counts, carrier positions, piracy alerts

  app.get('/overview', {
    preHandler: [optionalAuth],
    config: { rateLimit: { max: MARITIME_RATE_LIMIT, timeWindow: '1 minute' } },
    schema: {
      tags: ['maritime'],
      summary: 'Maritime intelligence overview — chokepoints, signal stats, latest alerts',
    },
  }, async (_req, reply) => {
    // Oct 20, 2026: a week of sea counts passed the pool's 5 seconds and the Maritime page's overview
    // answered 500; it is made under a longer limit and served while one process remakes it. Kept 12 hours
    // past fresh (Nov 23, 2026; was 6), as the feed is (SEA_SIGNALS_KEEP): the first visitor after a quiet
    // evening waited 12 seconds for it to be made from nothing
    const response = await staleWhileRevalidate('maritime:overview:v2', SEA_OVERVIEW_KEEP, () =>
      longQuery(25, async (trx) => {
        // Signal counts for maritime-tagged content (last 7 days)
        // Include both verified and pending — RSS-ingested signals stay pending
        // because the verification pipeline only runs on article-clustered signals.
        const [signalStats] = await trx('signals')
          .whereIn('status', ['verified', 'pending'])
          .whereRaw("created_at > now() - interval '7 days'")
          .whereRaw("(category IN ('military','maritime','economy','conflict') AND (tags @> ARRAY['maritime']::text[] OR category = 'military'))")
          .select(
            trx.raw("count(*) as total_signals"),
            trx.raw("count(*) filter (where severity IN ('critical','high')) as high_severity"),
            trx.raw("count(*) filter (where category = 'military') as military_signals"),
            trx.raw("count(*) filter (where tags @> ARRAY['piracy']::text[]) as piracy_alerts"),
          ) as [{ total_signals: string; high_severity: string; military_signals: string; piracy_alerts: string }]

        // Recent maritime signals (top 20)
        const recentSignals = await seaRecentRead(trx)

        const made = {
          success: true,
          data: {
            chokepoints: CHOKEPOINTS,
            stats: {
              total_signals:   Number(signalStats.total_signals),
              high_severity:   Number(signalStats.high_severity),
              military_signals: Number(signalStats.military_signals),
              piracy_alerts:   Number(signalStats.piracy_alerts),
            },
            recent_signals: recentSignals.filter((r: Record<string, unknown>) => isSeaHeadline(String(r.title ?? ''))).slice(0, 20).map((r: Record<string, unknown>) => ({
              id:            r.id,
              title:         r.title,
              category:      r.category,
              severity:      r.severity,
              location_name: r.location_name ?? null,
              source_url:    r.source_url ?? null,
              lat:           r.lat ?? null,
              lng:           r.lng ?? null,
              created_at:    r.created_at instanceof Date ? (r.created_at as Date).toISOString() : r.created_at,
            })),
          },
        }
        return made
      }))
    return reply.send(response)
  })

  // ── GET /signals ───────────────────────────────────────────────────────────
  // Maritime-filtered signal feed with pagination

  app.get('/signals', {
    preHandler: [optionalAuth],
    config: { rateLimit: { max: MARITIME_RATE_LIMIT, timeWindow: '1 minute' } },
    schema: {
      tags: ['maritime'],
      summary: 'Maritime intelligence signal feed with filters',
      querystring: {
        type: 'object',
        properties: {
          type:   { type: 'string', enum: ['all', 'piracy', 'naval', 'shipping', 'port', 'sanctions'], default: 'all' },
          limit:  { type: 'number', default: 30, maximum: 100, minimum: 1 },
          offset: { type: 'number', default: 0, minimum: 0 },
          near:   { type: 'string', description: 'lat,lng — filter signals within radius of this point' },
          radius: { type: 'number', default: 500, minimum: 50, maximum: 2000, description: 'Radius in km (default 500)' },
        },
      },
    },
  }, async (req, reply) => {
    const { type = 'all', limit = 30, offset = 0, near, radius = 500 } = req.query as {
      type?: string; limit?: number; offset?: number; near?: string; radius?: number
    }

    const place = nearKey(near)
    const key = `maritime:signals:v2:${type}:${place}:${place ? radius : ''}`
    const read: Array<Record<string, unknown>> = await staleWhileRevalidate(key, SEA_SIGNALS_KEEP, () =>
      longQuery(SEA_SIGNALS_QUERY_SECONDS, (trx) => seaSignalsRead(trx, { type, place, radius })))
    const rows = read
      .filter((r: Record<string, unknown>) => (type === 'naval' ? isNavalHeadline : isSeaHeadline)(String(r.title ?? '')))
      .slice(offset, offset + limit)

    return reply.send({
      success: true,
      data: rows.map((r: Record<string, unknown>) => ({
        id:               r.id,
        title:            r.title,
        category:         r.category,
        severity:         r.severity,
        reliability_score: r.reliability_score != null ? Number(r.reliability_score) : null,
        location_name:    r.location_name ?? null,
        source_url:       r.source_url ?? null,
        lat:              r.lat ?? null,
        lng:              r.lng ?? null,
        created_at:       r.created_at instanceof Date ? (r.created_at as Date).toISOString() : r.created_at,
      })),
      total: rows.length,
      limit,
      offset,
    })
  })

  // ── GET /vessels ────────────────────────────────────────────────────────────

  app.get('/vessels', {
    preHandler: [optionalAuth],
    config: {
      rateLimit: {
        max:        MARITIME_RATE_LIMIT,
        timeWindow: '1 minute',
      },
    },
    schema: {
      tags:    ['maritime'],
      // (it said "Carrier strike group positions and AIS distress vessel signals
      // (24-hour window)": these are news reports over 72 hours, plan V3i)
      summary: 'Naval news with a place: the last 3 days\' reports about warships and carrier groups (news reports, not live ship positions)',
      response: {
        200: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            cached:  { type: 'boolean' },
            data: {
              type: 'array',
              items: {
                type: 'object',
                required: ['id', 'title', 'lat', 'lng', 'type', 'severity', 'created_at'],
                properties: {
                  id:          { type: 'string' },
                  title:       { type: 'string' },
                  lat:         { type: 'number' },
                  lng:         { type: 'number' },
                  type:        { type: 'string', enum: ['carrier', 'vessel', 'dark_ship'] },
                  fleet:       { type: ['string', 'null'] },
                  status_text: { type: 'string' },
                  severity:    { type: 'string' },
                  created_at:  { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
  }, async (_req, reply) => {
    // This reads every story of the last 3 days and runs near the pool's 5-second limit (past it
    // from 3:22 PM on Oct 19: 500 every time). Kept in Redis and served at once; once 5 minutes
    // old, one process makes the next in the background with its own time limit.
    let made = false
    const vessels = await staleWhileRevalidate(
      `${MARITIME_CACHE_KEY}:v2`,
      { freshSeconds: MARITIME_CACHE_TTL, staleSeconds: 6 * 3600, lockSeconds: 2 * VESSELS_QUERY_SECONDS },
      async (): Promise<MaritimeVessel[]> => {
        made = true

        // ── DB query ─────────────────────────────────────────────────────────────
        const rows = await longQuery(VESSELS_QUERY_SECONDS, trx => trx('signals')
          .select(
            'id',
            'title',
            'category',
            'severity',
            'status',
            'location_name',
            'created_at',
            db.raw('ST_X(location::geometry) as lng'),
            db.raw('ST_Y(location::geometry) as lat'),
          )
          // Oct 19, 2026: by headline (categories "military" and "maritime" are
          // no longer used, so this found nothing), over 3 days
          .whereRaw('title ~* ?', [NAVAL_CANDIDATE])
          .whereRaw("category::text NOT IN ('sports', 'culture', 'entertainment')")
          .whereIn('status', ['verified', 'pending'])
          .whereRaw("created_at > now() - interval '72 hours'")
          .orderBy('created_at', 'desc')
          .limit(200)) as Array<{
            id:            string
            title:         string
            category:      string
            severity:      string
            status:        string
            location_name: string | null
            created_at:    string
            lat:           number | null
            lng:           number | null
          }>

        // the same report at the same place (a carrier tracker repeats its reports
        // every few hours) shows once: the newest
        const placed = rows.filter(row => row.lat != null && row.lng != null && isValidCoordinate(row.lat!, row.lng!) && isNavalHeadline(String(row.title ?? '')))
        const list: MaritimeVessel[] = firstOfEach(placed, row => `${headlineKey(row.title)}|${Number(row.lat).toFixed(1)}|${Number(row.lng).toFixed(1)}`)
          .map(row => ({
            id:          row.id,
            title:       row.title,
            lat:         row.lat!,
            lng:         row.lng!,
            type:        classifyVesselType(row.title, row.category, true),
            fleet:       parseFleetFromTitle(row.title),
            status_text: row.location_name ?? 'Unknown position',
            severity:    row.severity,
            created_at:  typeof row.created_at === 'string'
              ? row.created_at
              : (row.created_at as Date).toISOString(),
          }))
        return list
      },
    )

    return reply.send({ success: true, cached: !made, data: vessels })
  })

  // ── GET /api/v1/maritime/live ── ships right now (AIS): the main straits, or every ship in the map's view ──
  app.get('/live', {
    // the map asks again as it is moved
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    schema: {
      tags: ['maritime'],
      summary: 'Live ships: the main straits and canals, or every ship in an area (AIS, via aisstream.io)',
      description: 'By default, each ship heard in the last 30 minutes in the straits and canals WorldPulse watches (Hormuz, Bab el-Mandeb, Suez, Malacca and Singapore, Taiwan, the Bosporus, the western Black Sea, Kerch, Gibraltar, Dover, Panama), as GeoJSON, with how many per area. With scope=world: every ship heard anywhere in the last 30 minutes (merchant ships, tankers, passenger ships and navies that broadcast AIS, near coasts with receivers), inside bbox=west,south,east,north when given, as compact rows whose order fields gives; when more than limit (default 3,000, at most 6,000) are inside, an even spread of the most notable (navies, tankers, cargo and bigger ships first). available is false when no live feed is running; mode "straits" means the feed is resting on the straits for a while to keep the server fast.',
      querystring: {
        type: 'object',
        properties: {
          scope: { type: 'string', enum: ['straits', 'world'] },
          bbox:  { type: 'string', maxLength: 120 },
          limit: { type: 'integer', minimum: 1, maximum: SHIPS_IN_VIEW_MAX },
        },
      },
    },
  }, async (req, reply) => {
    const q = req.query as { scope?: string; bbox?: string; limit?: number }
    void reply.header('Cache-Control', 'public, max-age=30')
    if (q.scope === 'world') {
      sayWorldWanted()
      const fleet = await worldFleet()
      if (!fleet) {
        return reply.send({ success: true, available: false, connected: false, at: null, source: 'aisstream.io', mode: null, note: null, total: 0, in_view: 0, shown: 0, kinds: {}, fields: SHIP_VIEW_FIELDS, ships: [] })
      }
      const limit = boundedInt(q.limit, SHIPS_IN_VIEW_DEFAULT, 1, SHIPS_IN_VIEW_MAX)
      const { rows, inView } = shipsInView(fleet, parseView(q.bbox), limit)
      return reply.send({
        success:   true,
        available: true,
        connected: fleet.connected,
        at:        fleet.at,
        source:    'aisstream.io',
        mode:      fleet.mode,
        note:      fleet.note ?? null,
        total:     fleet.total,
        in_view:   inView,
        shown:     rows.length,
        kinds:     fleet.kinds ?? {},
        fields:    SHIP_VIEW_FIELDS,
        ships:     rows,
      })
    }
    let snap: { at?: string; connected?: boolean; areas?: unknown[]; ships?: LiveShipRow[] } | null = null
    try {
      const raw = await redis.get(AIS_LIVE_KEY)
      if (raw) snap = JSON.parse(raw)
    } catch { /* no fleet kept */ }
    const features = liveShipsGeoJson(snap)
    return reply.send({
      success:   true,
      available: !!snap,
      connected: snap?.connected ?? false,
      at:        snap?.at ?? null,
      source:    'aisstream.io',
      areas:     Array.isArray(snap?.areas) ? snap!.areas : [],
      type:      'FeatureCollection',
      features,
    })
  })

  // ── GET /api/v1/maritime/ship/:mmsi ── one live ship's details, for its pop-up (Dec 1, 2026); since Dec 9, 2026
  // `route`, a rough line by sea to the port its destination names (lib/sea-route.ts), or null ──
  app.get('/ship/:mmsi', {
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    schema: {
      tags: ['maritime'],
      summary: 'One live ship: what it is, its size, where it is bound and when it was last heard (AIS), with a rough line by sea to the port it is bound for when its destination names one',
      params: { type: 'object', properties: { mmsi: { type: 'string', pattern: '^[0-9]{9}$' } }, required: ['mmsi'] },
    },
  }, async (req, reply) => {
    const { mmsi } = req.params as { mmsi: string }
    sayWorldWanted()
    const [found, details] = await Promise.all([findShip(mmsi), worldDetails()])
    void reply.header('Cache-Control', 'public, max-age=30')
    if (!found) return reply.code(404).send({ success: false, error: 'Not heard in the last 30 minutes' })
    const ship = shipDetails(found.fleet, found.row, details.get(mmsi))
    const route = ship.lat != null && ship.lng != null ? seaRoute(ship.dest, { lat: ship.lat, lng: ship.lng }) : null
    return reply.send({ success: true, at: found.fleet.at, source: 'aisstream.io', ship, route })
  })

  // ── GET /api/v1/maritime/find ── a ship anywhere, for the map's search box (Dec 9, 2026) ──
  app.get('/find', {
    config: { rateLimit: { max: SHIP_FIND_RATE_LIMIT, timeWindow: '1 minute' } },
    schema: {
      tags: ['maritime'],
      summary: 'Find a ship anywhere by its name, MMSI, IMO number or call sign',
      description: 'Searches every ship heard in the last 30 minutes. Up to 8 ships, the best fits first; on says what fitted.',
      querystring: { type: 'object', properties: { q: { type: 'string', maxLength: 40 } }, required: ['q'] },
    },
  }, async (req, reply) => {
    const query = findQuery((req.query as { q?: string }).q)
    if (!query) return reply.code(400).send({ success: false, error: 'Type at least 2 letters or digits' })
    sayWorldWanted()
    void reply.header('Cache-Control', 'public, max-age=30')
    const { at, ships } = await findShips(query)
    return reply.send({ at, query, ships })
  })
}
