/**
 * The map's search box (Dec 9, 2026; Devon, Dec 8: "can I search a flight number or ship or satellite and find it
 * anywhere on the map?"): planes by call sign, flight number as a ticket shows it, registration or transponder code,
 * and ships by name, MMSI, IMO number or call sign, from the API (GET /api/v1/aircraft/find and /maritime/find, which
 * search everything the API holds, not just what is on screen); satellites by name or catalogue number, from the
 * satellites the Satellites layer has (lib/map-satellites.ts). A pick flies there, turns its layer on and opens its
 * pop-up (components/map/MapFind.tsx, the map page's onPick).
 */

import type { PreparedSats } from './map-satellites'

export type FoundKind = 'plane' | 'ship' | 'sat'

export interface Found {
  kind:   FoundKind
  /** A plane's hex, a ship's MMSI, a satellite's catalogue number */
  id:     string
  /** What the reader sees first: a call sign, a ship's or satellite's name */
  name:   string
  /** The line under it: type, operator, registration; a ship's kind and destination; "Satellite 25544" */
  detail: string
  /** Where it is now (null for a satellite: the layer places it when opened) */
  at:     [number, number] | null
}

/** What text is compared on: capitals, letters and digits only, accents gone (as the API's lib/map-find.ts) */
export function findKey(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return ''
  return String(v).normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** At least 2 letters or digits, at most 40 characters (null otherwise) */
export function findQuery(text: string): string | null {
  if (text.length > 40) return null
  const q = findKey(text)
  return q.length >= 2 ? q : null
}

function score(key: string, q: string): number {
  if (!key) return 0
  if (key === q) return 3
  if (key.startsWith(q)) return 2
  if (q.length >= 3 && key.includes(q)) return 1
  return 0
}

/** Debris and spent rocket stages: listed after the satellites they came from */
const BITS = /\b(?:DEB|R\/B|AKM|PKM|COOLANT)\b/

/**
 * Satellites by name or catalogue number, the best fits first; among equal fits a satellite before debris and rocket
 * stages, then the longest in orbit (the lower catalogue number: the International Space Station before ISS DEB…)
 */
export function findSatellites(sats: PreparedSats['sats'], text: string, limit = 5): Found[] {
  const q = findQuery(text)
  if (!q) return []
  const found: Array<{ s: PreparedSats['sats'][number]; score: number; bit: number }> = []
  for (const s of sats) {
    const best = Math.max(score(findKey(s.name), q), score(String(s.norad), q))
    if (best > 0) found.push({ s, score: best, bit: BITS.test(s.name) ? 1 : 0 })
  }
  found.sort((a, b) => b.score - a.score || a.bit - b.bit || a.s.norad - b.s.norad)
  return found.slice(0, limit).map(({ s }) => ({ kind: 'sat', id: String(s.norad), name: s.name, detail: `Satellite ${s.norad}`, at: null }))
}

interface PlaneFound { hex: string; callsign: string | null; reg: string | null; type: string | null; operator: string | null; lng: number; lat: number; alt: number | 'ground' | null }
interface ShipFound { mmsi: string; name: string | null; kind: string | null; lng: number | null; lat: number | null; dest: string | null; imo: number | null }

const titleCase = (s: string) => s.toLowerCase().replace(/\b\p{L}/gu, c => c.toUpperCase())

/** A plane found, as the search box lists it */
export function planeFound(p: PlaneFound): Found {
  const alt = p.alt === 'ground' ? 'on the ground' : typeof p.alt === 'number' ? `${p.alt.toLocaleString('en-US')} ft` : ''
  return {
    kind: 'plane', id: p.hex, name: p.callsign || p.reg || p.hex.toUpperCase(),
    detail: [p.type, p.operator, p.callsign && p.reg ? p.reg : '', alt].filter(Boolean).join(' · '),
    at: [p.lng, p.lat],
  }
}

/** A ship found, as the search box lists it */
export function shipFound(s: ShipFound): Found | null {
  if (s.lng == null || s.lat == null) return null
  return {
    kind: 'ship', id: s.mmsi, name: s.name ? titleCase(s.name) : `MMSI ${s.mmsi}`,
    detail: [s.kind && s.kind !== 'other' ? titleCase(s.kind) : 'Ship', s.dest ? `bound for ${s.dest}` : '', s.imo ? `IMO ${s.imo}` : `MMSI ${s.mmsi}`].filter(Boolean).join(' · '),
    at: [s.lng, s.lat],
  }
}

/**
 * Everything that fits what was typed: the API's planes and ships (each list on its own: one failing leaves the
 * other) and the satellites given, planes first when it reads like a flight (letters then digits), ships first
 * otherwise, then satellites
 */
export async function findEverything(text: string, opts: { apiUrl: string; sats: PreparedSats['sats'] | null; signal?: AbortSignal; fetchImpl?: typeof fetch }): Promise<Found[]> {
  const q = findQuery(text)
  if (!q) return []
  const f = opts.fetchImpl ?? fetch
  const ask = async <T>(path: string, pick: (json: unknown) => T[]): Promise<T[]> => {
    try {
      const res = await f(`${opts.apiUrl}${path}?q=${encodeURIComponent(text.trim())}`, { signal: opts.signal })
      if (!res.ok) return []
      return pick(await res.json())
    } catch {
      return []
    }
  }
  const [planes, ships] = await Promise.all([
    ask('/api/v1/aircraft/find', j => ((j as { planes?: PlaneFound[] }).planes ?? []).map(planeFound)),
    ask('/api/v1/maritime/find', j => ((j as { ships?: ShipFound[] }).ships ?? []).map(shipFound).filter((x): x is Found => !!x)),
  ])
  const sats = opts.sats ? findSatellites(opts.sats, text) : []
  const flightLike = /^[A-Z]{2,3}\d/.test(q)
  return flightLike ? [...planes, ...ships, ...sats] : [...ships, ...planes, ...sats]
}

/** How close in the map flies for each: a plane among the others, a ship along its coast, a satellite far enough out to see its orbit */
export const FIND_ZOOM: Record<FoundKind, number> = { plane: 7, ship: 9, sat: 3 }
/** How long the layer has to show what was picked before the search box says it isn't there now */
export const FIND_WAIT_MS = 12_000
