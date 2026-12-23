/**
 * Satellite passes over a story's place (Dec 1, 2026; the map roadmap's "Satellite passes over a story's place":
 * which satellite photographs this place next). The free Earth-imaging satellites, Landsat 8 and 9 and Sentinel-2A,
 * 2B and 2C, each photograph the strip of ground under them as they go, in daylight: 185 km wide for Landsat, 290 km
 * for Sentinel-2. A pass here is a time the place falls inside that strip while the sun is at least SUN_MIN_DEG up
 * there, worked out in the reader's browser from the same orbits as the map's Satellites layer (CelesTrak's element
 * sets, satellite.js). Whether a satellite takes a picture on a pass depends on its plan and on the clouds; the page
 * says so.
 *
 * The search steps along each orbit as far as the ground under the satellite could move before it could reach the
 * strip's edge (at most VMAX_KM_S a second), so most of an orbit costs a few positions; near the place it walks in
 * 10-second steps to the closest point and narrows that to about a second.
 */

import type { PreparedSats } from './map-satellites'

/** The imaging satellites, by CelesTrak's names, and their strip's width */
export const IMAGERS: ReadonlyArray<{ match: RegExp; label: (m: RegExpMatchArray) => string; swathKm: number }> = [
  { match: /^LANDSAT[ -]?([89])$/i, label: m => `Landsat ${m[1]}`, swathKm: 185 },
  { match: /^SENTINEL[ -]?2([A-D])$/i, label: m => `Sentinel-2${m[1]!.toUpperCase()}`, swathKm: 290 },
]

/** Days ahead looked at */
export const HORIZON_DAYS = 5
/** The sun's height (degrees) a pass needs for a daylight picture */
export const SUN_MIN_DEG = 10
const EARTH_KM = 6371.0088
/** The ground under a low satellite moves at most about 7.5 km a second, the Earth's turn included */
const VMAX_KM_S = 8
/** Closer than this past the strip's edge, walk in fine steps */
const NEAR_KM = 400
const FINE_MS = 10_000
const RAD = Math.PI / 180

export interface Pass {
  /** "Sentinel-2B" */
  satellite: string
  norad: number
  /** When the satellite is closest to the place */
  at: Date
  /** How far the place is from the line under the satellite then, km */
  offKm: number
  /** The sun's height at the place then, degrees */
  sunDeg: number
}

/** An imaging satellite's label and strip width, from its name; null for any other satellite */
export function imagerOf(name: string): { label: string; swathKm: number } | null {
  const n = String(name ?? '').trim()
  for (const im of IMAGERS) {
    const m = n.match(im.match)
    if (m) return { label: im.label(m), swathKm: im.swathKm }
  }
  return null
}

/** Great-circle distance in km */
export function groundKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * RAD, dLng = (lng2 - lng1) * RAD
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * The sun's height above the horizon (degrees) at a place and moment: the Astronomical Almanac's low-precision
 * formulas (about 0.01°), refraction left out
 */
export function sunElevation(at: Date, lat: number, lng: number): number {
  const n = at.getTime() / 86_400_000 + 2_440_587.5 - 2_451_545.0      // days since J2000.0
  const L = (280.460 + 0.9856474 * n) % 360
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD
  const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD
  const eps = (23.439 - 0.0000004 * n) * RAD
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda))
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda))
  const gmstDeg = ((280.46061837 + 360.98564736629 * n) % 360 + 360) % 360
  const ha = (gmstDeg + lng) * RAD - ra
  const el = Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha))
  return el / RAD
}

type SatLib = PreparedSats['lib']
type SatRec = PreparedSats['sats'][number]['satrec']

/** Distance (km) from the place to the point under the satellite at `t` (ms); null when the orbit can't be worked out */
function distanceAt(lib: SatLib, satrec: SatRec, t: number, lat: number, lng: number): number | null {
  const when = new Date(t)
  let pv: ReturnType<SatLib['propagate']> | false
  try { pv = lib.propagate(satrec, when) } catch { return null }
  if (!pv || typeof pv.position !== 'object' || !pv.position) return null
  const geo = lib.eciToGeodetic(pv.position, lib.gstime(when))
  const sLat = lib.degreesLat(geo.latitude), sLng = lib.degreesLong(geo.longitude)
  if (!Number.isFinite(sLat) || !Number.isFinite(sLng)) return null
  return groundKm(lat, lng, sLat, sLng)
}

/** The moment of closest approach between t0 and t1 (ms), narrowed to about a second (golden-section search) */
function closest(f: (t: number) => number, t0: number, t1: number): number {
  const k = (Math.sqrt(5) - 1) / 2
  let a = t0, b = t1
  let c = b - k * (b - a), d = a + k * (b - a)
  let fc = f(c), fd = f(d)
  while (b - a > 1_000) {
    if (fc < fd) { b = d; d = c; fd = fc; c = b - k * (b - a); fc = f(c) }
    else { a = c; c = d; fc = fd; d = a + k * (b - a); fd = f(d) }
  }
  return (a + b) / 2
}

/**
 * The daylight passes of each imaging satellite over a place in the next `days`, soonest first. `prepared` may hold
 * any satellites: the others are skipped.
 */
export function passesOver(prepared: PreparedSats, lat: number, lng: number, from: Date, days = HORIZON_DAYS): Pass[] {
  const { lib } = prepared
  const start = from.getTime(), end = start + days * 86_400_000
  const out: Pass[] = []
  for (const s of prepared.sats) {
    const im = imagerOf(s.name)
    if (!im) continue
    const half = im.swathKm / 2
    const dist = (t: number) => distanceAt(lib, s.satrec, t, lat, lng) ?? Number.POSITIVE_INFINITY
    let t = start
    while (t < end) {
      const d = distanceAt(lib, s.satrec, t, lat, lng)
      if (d === null) { t += 60_000; continue }
      const gap = d - half - NEAR_KM
      if (gap > 0) { t += Math.max(FINE_MS, (gap / VMAX_KM_S) * 1_000); continue }
      // near: walk on while the satellite still comes closer, then narrow the closest moment down
      let prev = d, u = t
      for (;;) {
        const next = dist(u + FINE_MS)
        if (!(next < prev)) break
        prev = next; u += FINE_MS
        if (u > end + 15 * 60_000) break
      }
      const at = closest(dist, Math.max(start, u - FINE_MS), u + FINE_MS)
      const offKm = dist(at)
      if (at >= start && at < end && offKm <= half) {
        const sunDeg = sunElevation(new Date(at), lat, lng)
        if (sunDeg >= SUN_MIN_DEG) out.push({ satellite: im.label, norad: s.norad, at: new Date(at), offKm, sunDeg })
      }
      // on past this pass: the next comes an orbit later (about 100 minutes)
      t = u + 20 * 60_000
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime())
}

/** Places too big for a pass to mean anything: a continent, a sea, a region of several countries */
const BROAD = /^(the )?(world|global|worldwide|international|europe|asia|africa|north america|south america|latin america|central america|oceania|antarctica|arctic|middle east|near east|far east|east asia|south asia|southeast asia|central asia|west africa|east africa|north africa|southern africa|sub-saharan africa|horn of africa|sahel|balkans|caucasus|caribbean|pacific|atlantic|indian ocean|mediterranean|gulf|persian gulf|scandinavia|nordics|eu|european union)$/i

const plain = (s: string): string => s.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z\u00c0-\u024f]+/g, ' ').trim()

let countries: Set<string> | null = null
/** Every country's English name, plain (Intl's region names for each two-letter code), made once */
function countryNames(): Set<string> {
  if (countries) return countries
  countries = new Set<string>()
  try {
    const names = new Intl.DisplayNames(['en'], { type: 'region' })
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b)
      try { const n = names.of(code); if (n && n !== code) countries.add(plain(n)) } catch { /* not a region */ }
    }
  } catch { /* no region names here: only the story's own country is checked */ }
  return countries
}

/**
 * Whether a story's pin is a place a satellite's strip can cover (a town, a city, a province, a strait): not a whole
 * country, whose pin is only its middle, nor a continent or region. `countryName` is the story's country in English.
 */
export function passesPlace(locationName: string | null | undefined, countryName: string | null | undefined): boolean {
  const name = String(locationName ?? '').split(',')[0]!.trim()
  if (name.length < 2 || BROAD.test(name)) return false
  if (countryName && plain(name) === plain(countryName)) return false
  return !countryNames().has(plain(name))
}
