/**
 * Where a flight is going (Dec 1, 2026; a plane's pop-up on the map): the airports its call sign flies between,
 * from adsb.lol's route lookup (POST /api/0/routeset), which reads the Virtual Radar Server standing data (CC0,
 * free for any use). A call sign's published route is not always what it flies today, so we only show it when the
 * plane fits it: near one of its airports, or between two of them, near the line joining them (50 nautical miles
 * or a tenth of the leg) and heading for the next (adsb.lol's own check always says yes). Kept 6 hours per call
 * sign (an unknown one an hour), so each is asked for at most a few times a day.
 */

import { redis } from '../db/redis'
import { logger } from './logger'

export const ROUTESET_URL = 'https://api.adsb.lol/api/0/routeset'
const USER_AGENT = 'WorldPulse/1.0 (+https://world-pulse.io)'
const KEEP_S = 6 * 3600
const KEEP_UNKNOWN_S = 3600
const EARTH_KM = 6371.0088
const NM_KM = 1.852

export interface Airport {
  icao:    string
  iata:    string | null
  name:    string
  /** City or area, as the data gives it */
  place:   string | null
  country: string | null
  lat:     number
  lng:     number
}

export interface FlightRoute {
  callsign: string
  /** Every airport on the route, in order (most have two) */
  airports: Airport[]
}

export interface RouteNow extends FlightRoute {
  /** The leg the plane is on now, when it is near one */
  from:      Airport | null
  to:        Airport | null
  plausible: boolean
}

/** A call sign we can ask about: 3 to 8 letters and digits */
export function cleanCallsign(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : ''
  return /^[A-Z0-9]{3,8}$/.test(s) ? s : null
}

const rad = (d: number) => (d * Math.PI) / 180

/** Great-circle distance, km */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

function bearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const y = Math.sin(rad(lng2 - lng1)) * Math.cos(rad(lat2))
  const x = Math.cos(rad(lat1)) * Math.sin(rad(lat2)) - Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(rad(lng2 - lng1))
  return Math.atan2(y, x)
}

/** Within this of an airport, a plane is arriving or leaving it, whichever way it points */
const NEAR_AIRPORT_KM = 50 * NM_KM
/** En route, a plane may fly this far off the great circle (oceanic tracks and airways bend): 50 nm or a tenth of the leg */
const OFF_TRACK_SHARE = 0.1
/** …and must be heading for the destination within this angle, when its track is known */
const HEADING_ALLOWANCE_DEG = 75

/**
 * Whether a plane at (lat, lng) flying `track` is on the leg from a to b: near either airport, or near the great
 * circle between them, between the two, and heading for b
 */
export function onLeg(lat: number, lng: number, a: Pick<Airport, 'lat' | 'lng'>, b: Pick<Airport, 'lat' | 'lng'>, track: number | null = null): boolean {
  const fromA = distanceKm(a.lat, a.lng, lat, lng)
  if (fromA <= NEAR_AIRPORT_KM || distanceKm(b.lat, b.lng, lat, lng) <= NEAR_AIRPORT_KM) return true
  const leg = distanceKm(a.lat, a.lng, b.lat, b.lng)
  const allowance = Math.max(NEAR_AIRPORT_KM, OFF_TRACK_SHARE * leg)
  const d13 = fromA / EARTH_KM
  const turn = bearing(a.lat, a.lng, lat, lng) - bearing(a.lat, a.lng, b.lat, b.lng)
  const cross = Math.asin(Math.max(-1, Math.min(1, Math.sin(d13) * Math.sin(turn))))
  if (Math.abs(cross) * EARTH_KM > allowance) return false
  const along = Math.acos(Math.max(-1, Math.min(1, Math.cos(d13) / Math.cos(cross)))) * EARTH_KM * (Math.cos(turn) >= 0 ? 1 : -1)
  if (along < -NEAR_AIRPORT_KM || along > leg + NEAR_AIRPORT_KM) return false
  if (track == null || !Number.isFinite(track)) return true
  const toB = (bearing(lat, lng, b.lat, b.lng) * 180) / Math.PI
  const off = Math.abs(((((track - toB) % 360) + 540) % 360) - 180)
  return off <= HEADING_ALLOWANCE_DEG
}

/** The leg a plane is on, if any */
export function routeNow(route: FlightRoute, lat: number, lng: number, track: number | null = null): RouteNow {
  for (let i = 0; i + 1 < route.airports.length; i++) {
    const a = route.airports[i]!, b = route.airports[i + 1]!
    if (onLeg(lat, lng, a, b, track)) return { ...route, from: a, to: b, plausible: true }
  }
  return { ...route, from: null, to: null, plausible: false }
}

interface RoutesetAirport { name?: string; icao?: string; iata?: string; location?: string; countryiso2?: string; lat?: number; lon?: number }

/** adsb.lol's answer for one call sign, as our route (null when it has none) */
export function routeFromAnswer(callsign: string, answer: unknown): FlightRoute | null {
  const first = Array.isArray(answer) ? answer[0] as { airport_codes?: string; _airports?: RoutesetAirport[] } | undefined : undefined
  if (!first || first.airport_codes === 'unknown' || !Array.isArray(first._airports)) return null
  const airports: Airport[] = []
  for (const a of first._airports) {
    if (typeof a.icao !== 'string' || typeof a.name !== 'string' || !Number.isFinite(a.lat) || !Number.isFinite(a.lon)) continue
    airports.push({
      icao: a.icao, iata: a.iata && a.iata !== '' ? a.iata : null, name: a.name, place: a.location || null,
      country: a.countryiso2 || null, lat: a.lat as number, lng: a.lon as number,
    })
  }
  return airports.length >= 2 ? { callsign, airports } : null
}

/** A call sign's route: kept, or asked of adsb.lol (4 seconds at most); null when unknown or not reachable */
export async function flightRoute(callsign: string, lat: number, lng: number, fetchImpl: typeof fetch = fetch): Promise<FlightRoute | null> {
  const key = `aircraft:route:v1:${callsign}`
  try {
    const kept = await redis.get(key)
    if (kept) return kept === 'none' ? null : JSON.parse(kept) as FlightRoute
  } catch { /* ask below */ }
  try {
    const res = await fetchImpl(ROUTESET_URL, {
      method:  'POST',
      headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/json', Accept: 'application/json' },
      body:    JSON.stringify({ planes: [{ callsign, lat, lng }] }),
      signal:  AbortSignal.timeout(4_000),
    })
    if (!res.ok) throw new Error(`routeset: HTTP ${res.status}`)
    const route = routeFromAnswer(callsign, await res.json())
    await redis.set(key, route ? JSON.stringify(route) : 'none', 'EX', route ? KEEP_S : KEEP_UNKNOWN_S).catch(() => {})
    return route
  } catch (err) {
    logger.warn({ err, callsign }, 'adsb.lol route lookup failed')
    return null
  }
}
