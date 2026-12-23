/**
 * Where a flight is going (Dec 1, 2026; a plane's pop-up on the map): the airports its call sign flies between, from
 * Virtual Radar Server's standing data (CC0, free for any use; github.com/vradarserver/standing-data), read straight
 * from its files (Dec 9, 2026: adsb.lol's route lookup, which reads the same data, answered nothing for days). One file
 * holds an airline's routes (routes/schema-01/B/BAW-all.csv; the biggest airlines are split by the flight number's
 * first digit, RYR-1.csv to RYR-9.csv) and one the airports whose codes start with two letters (airports/schema-01/E/
 * EG.csv); each is read when a pop-up first needs it and kept a day, at most FILES_KEPT of them (a few MB).
 * A call sign's published route is not always what it flies today, so we only show it when the plane fits it: near
 * one of its airports, or between two of them, near the line joining them (50 nautical miles or a tenth of the leg)
 * and heading for the next.
 */

import { logger } from './logger'

export const STANDING_DATA_URL = 'https://raw.githubusercontent.com/vradarserver/standing-data/main'
const USER_AGENT = 'WorldPulse/1.0 (+https://world-pulse.io)'
/** A file is read again after a day (the data changes a few times a week) */
export const FILE_KEEP_MS = 24 * 3600_000
/** At most this many files in memory (the ones used longest ago go first) */
export const FILES_KEPT = 48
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

/**
 * A call sign as the standing data keeps it: the airline's 3-letter ICAO code and the flight number without leading
 * zeros (BAW0117 → BAW117; a number of letters only gets a 0 in front), at most 4 characters, the last one or two of
 * them letters (the data's README, "Normalisation"). Null for a call sign that isn't an airline's flight: a
 * registration (N123AB, GABCD), or a 2-character airline code (an IATA code needs the airlines table).
 */
export function routeCallsign(callsign: string): { code: string; number: string } | null {
  const m = /^([A-Z]{3})(\d[A-Z0-9]*)$/.exec(callsign)
  if (!m) return null
  let number = m[2]!.replace(/^0+/, '')
  if (number === '' || /^[A-Z]+$/.test(number)) number = `0${number}`
  if (!/^(?:\d{1,4}|\d{1,3}[A-Z]|\d{1,2}[A-Z]{2})$/.test(number)) return null
  return { code: m[1]!, number }
}

/** One CSV line's fields (the files quote a field with a comma in it, "" for a quote) */
export function csvFields(line: string): string[] {
  const out: string[] = []
  let cur = '', quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"') quoted = true
    else if (c === ',') { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out
}

/** A file's rows by their first column (the header line and a byte-order mark left out) */
export function rowsByFirst(text: string): Map<string, string[]> {
  const rows = new Map<string, string[]>()
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!
    if (!line) continue
    const f = csvFields(line)
    if (f[0]) rows.set(f[0], f)
  }
  return rows
}

interface KeptFile { at: number; rows: Map<string, string[]> | null }
/** The files read, in the order last used (a Map keeps insertion order: a use moves a file to the end) */
const files = new Map<string, KeptFile>()
const reading = new Map<string, Promise<Map<string, string[]> | null>>()

export function forgetRouteFiles(): void { files.clear(); reading.clear() }

/** A standing-data file's rows: kept, or read (4 seconds at most); null when the file isn't there (kept too) */
export async function standingFile(path: string, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<Map<string, string[]> | null> {
  const kept = files.get(path)
  if (kept && now - kept.at < FILE_KEEP_MS) {
    files.delete(path)
    files.set(path, kept)
    return kept.rows
  }
  const pending = reading.get(path)
  if (pending) return pending
  const read = (async () => {
    try {
      const res = await fetchImpl(`${STANDING_DATA_URL}/${path}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(4_000) })
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`standing data: HTTP ${res.status}`)
      return rowsByFirst(await res.text())
    } catch (err) {
      logger.warn({ err, path }, 'standing data file not read')
      throw err
    }
  })()
  reading.set(path, read)
  try {
    const rows = await read
    files.delete(path)
    files.set(path, { at: now, rows })
    while (files.size > FILES_KEPT) files.delete(files.keys().next().value as string)
    return rows
  } finally {
    reading.delete(path)
  }
}

/** The airport with a code, from its two-letter file (columns: Code, Name, ICAO, IATA, Location, CountryISO2, Latitude, Longitude) */
export async function standingAirport(code: string, fetchImpl: typeof fetch = fetch): Promise<Airport | null> {
  if (!/^[A-Z0-9]{3,4}$/.test(code)) return null
  const rows = await standingFile(`airports/schema-01/${code[0]}/${code.slice(0, 2)}.csv`, fetchImpl)
  const f = rows?.get(code)
  if (!f) return null
  const lat = Number(f[6]), lng = Number(f[7])
  if (!f[1] || !Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { icao: f[2] || code, iata: f[3] || null, name: f[1], place: f[4] || null, country: f[5] || null, lat, lng }
}

/**
 * A call sign's route (null when the standing data has none, or the files can't be read now): its airline's file
 * (CODE-all.csv, or for a split airline the file of the flight number's first digit), then each airport's
 */
export async function flightRoute(callsign: string, fetchImpl: typeof fetch = fetch): Promise<FlightRoute | null> {
  const c = routeCallsign(callsign)
  if (!c) return null
  const key = `${c.code}${c.number}`
  const dir = `routes/schema-01/${c.code[0]}`
  try {
    const all = await standingFile(`${dir}/${c.code}-all.csv`, fetchImpl)
    const rows = all ?? (/^\d/.test(c.number) ? await standingFile(`${dir}/${c.code}-${c.number[0]}.csv`, fetchImpl) : null)
    const codes = rows?.get(key)?.[4]?.split('-').filter(Boolean) ?? []
    if (codes.length < 2) return null
    const airports = await Promise.all(codes.map(code => standingAirport(code, fetchImpl)))
    if (airports.some(a => !a)) return null
    return { callsign: key, airports: airports as Airport[] }
  } catch {
    return null
  }
}
