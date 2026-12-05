/**
 * The map's live aircraft (Oct 19, 2026, Map Lab), all planes since Dec 1, 2026: the world's airliners, military
 * aircraft and emergency squawks from GET /api/v1/aircraft/live?scope=world (adsb.lol, ODbL 1.0), with what
 * matters lit up (apps/api/src/lib/aircraft-context.ts): emergencies red, military and government amber, every
 * other plane a small quiet airliner shape.
 */

import { escapeHtml } from './map-utils'
import { MAP_ICON } from './map-icons'

export interface LiveAircraft {
  hex:       string
  callsign:  string | null
  reg:       string | null
  type:      string | null
  desc:      string | null
  operator:  string | null
  lat:       number
  lng:       number
  alt:       number | 'ground' | null
  speed:     number | null
  track:     number | null
  squawk:    string | null
  emergency: string | null
  military:  boolean
}

export interface AircraftSnapshot {
  at:       string | null
  aircraft: LiveAircraft[]
  counts:   { military: number; emergency: number }
}

/** 3 emergency, 2 military or government, 1 wide-body, 0 every other plane */
export type PlaneTier = 0 | 1 | 2 | 3

/** What the map gets for each plane (apps/api/src/routes/aircraft.ts PLANE_VIEW_FIELDS) */
export const PLANE_VIEW_FIELDS = ['hex', 'lng', 'lat', 'alt', 'track', 'speed', 'tier', 'type', 'callsign', 'vrate', 'why', 'seen'] as const

export interface ViewPlane {
  hex:      string
  lng:      number
  lat:      number
  alt:      number | 'ground' | null
  track:    number | null
  speed:    number | null
  tier:     PlaneTier
  type:     string | null
  callsign: string | null
  /** Feet a minute, climbing (+) or descending (-) */
  vrate:    number | null
  why:      string | null
  /** Seconds old the position was when the server read it */
  seen:     number
}

/** The answer of GET /api/v1/aircraft/live?scope=world */
export interface WorldPlanes {
  at:      string | null
  total:   number
  in_view: number
  shown:   number
  fields:  string[]
  planes:  unknown[][]
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/** The rows as planes, read by their field names (so the server can add fields) */
export function planesFromRows(fields: readonly string[], rows: readonly unknown[][]): ViewPlane[] {
  const at: Record<string, number> = {}
  fields.forEach((f, i) => { at[f] = i })
  const out: ViewPlane[] = []
  for (const r of rows) {
    const lng = num(r[at.lng!]), lat = num(r[at.lat!])
    const hex = str(r[at.hex!])
    if (lng == null || lat == null || !hex) continue
    const alt = r[at.alt!] === 'ground' ? 'ground' : num(r[at.alt!])
    const tier = num(r[at.tier!])
    out.push({
      hex, lng, lat, alt,
      track: num(r[at.track!]), speed: num(r[at.speed!]),
      tier: (tier === 1 || tier === 2 || tier === 3 ? tier : 0) as PlaneTier,
      type: str(r[at.type!]), callsign: str(r[at.callsign!]), vrate: num(r[at.vrate!]), why: str(r[at.why!]),
      seen: num(r[at.seen!]) ?? 0,
    })
  }
  return out
}

/** The Lucide plane points to the upper right: turn it by the track less 45° */
export const PLANE_GLYPH_ANGLE = 45

export function planeRotation(track: number | null): number {
  return track == null ? 0 : (((track - PLANE_GLYPH_ANGLE) % 360) + 360) % 360
}

/** The icon for a plane: the ringed discs for the lit-up ones, the quiet airliner shape for the rest */
export function planeIcon(tier: PlaneTier): string {
  if (tier === 3) return MAP_ICON.planeSos.id
  if (tier === 2) return MAP_ICON.planeMil.id
  return MAP_ICON.airliner.id
}

/** Its rotation: the airliner shape points north, the Lucide glyph north-east */
export function planeIconRotation(tier: PlaneTier, track: number | null): number {
  if (tier >= 2) return planeRotation(track)
  return track == null ? 0 : ((track % 360) + 360) % 360
}

const EARTH_M = 6_371_008.8
const KT_MS = 0.514444

/**
 * Where a plane is `seconds` later, flying straight at `speedKt` along `trackDeg` (the server reads every two
 * minutes; carried forward, a plane on the map is where it is now, not where it was)
 */
export function advance(lat: number, lng: number, trackDeg: number | null, speedKt: number | null, seconds: number): [number, number] {
  if (trackDeg == null || speedKt == null || !(speedKt > 0) || !(seconds > 0)) return [lng, lat]
  const d = (speedKt * KT_MS * seconds) / EARTH_M
  const th = (trackDeg * Math.PI) / 180
  const p1 = (lat * Math.PI) / 180, l1 = (lng * Math.PI) / 180
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(th))
  const l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2))
  const outLng = ((((l2 * 180) / Math.PI + 540) % 360) - 180)
  return [Math.round(outLng * 1e5) / 1e5, Math.round(((p2 * 180) / Math.PI) * 1e5) / 1e5]
}

/** At most this long is carried forward: a plane may turn */
export const MAX_ADVANCE_S = 240

/** The plane's place on the map now: carried forward from when it was read, unless it is on the ground */
export function placeNow(p: ViewPlane, readAtMs: number, nowMs: number): [number, number] {
  if (p.alt === 'ground') return [p.lng, p.lat]
  const s = Math.min(MAX_ADVANCE_S, Math.max(0, (nowMs - readAtMs) / 1000 + p.seen))
  return advance(p.lat, p.lng, p.track, p.speed, s)
}

export function altitudeLabel(alt: LiveAircraft['alt']): string {
  if (alt === 'ground') return 'On the ground'
  if (alt == null) return ''
  return alt >= 18_000 ? `FL${Math.round(alt / 100)} (${alt.toLocaleString('en-US')} ft)` : `${alt.toLocaleString('en-US')} ft`
}

/** "climbing 1,100 ft/min", "descending 800 ft/min", or nothing when level */
export function climbLabel(vrate: number | null | undefined): string {
  if (vrate == null || Math.abs(vrate) < 400) return ''
  const v = Math.round(Math.abs(vrate) / 100) * 100
  return `${vrate > 0 ? 'climbing' : 'descending'} ${v.toLocaleString('en-US')} ft/min`
}

export interface RouteAirport { icao: string; iata: string | null; name: string; place: string | null; lat: number; lng: number }

/** "London Heathrow (LHR) → John F Kennedy International (JFK)" */
export function routeLabel(from: RouteAirport | null, to: RouteAirport | null): string {
  if (!from || !to) return ''
  const one = (a: RouteAirport) => `${a.name}${a.iata ? ` (${a.iata})` : ''}`
  return `${one(from)} → ${one(to)}`
}

export interface PlanePopup extends Pick<LiveAircraft, 'callsign' | 'reg' | 'type' | 'desc' | 'operator' | 'alt' | 'speed' | 'track' | 'squawk' | 'emergency' | 'military' | 'hex'> {
  /** Why it is lit up (tier 2 and 3) */
  why?:   string | null
  tier?:  PlaneTier
  vrate?: number | null
  /** The leg it is flying, when its call sign's route fits where it is */
  route?: string
}

/** The popup: who it is, what it is, why it matters, how high and fast, and where it is going when known */
export function aircraftPopupHtml(a: PlanePopup, asOf: string | null): string {
  const tier = a.tier ?? (a.emergency ? 3 : a.military ? 2 : 0)
  const colour = tier === 3 ? '#ef4444' : tier === 2 ? '#f59e0b' : '#22d3ee'
  const kind = a.emergency
    ? `${a.emergency.toUpperCase()} · SQUAWK ${a.squawk ?? ''}`
    : a.why ? a.why.toUpperCase()
      : a.military ? 'MILITARY AIRCRAFT' : tier === 1 ? 'WIDE-BODY AIRCRAFT' : 'AIRCRAFT'
  const name = a.callsign || a.reg || a.hex.toUpperCase()
  const what = [a.desc || a.type, a.operator].filter(Boolean).join(' · ')
  const facts = [
    altitudeLabel(a.alt),
    a.speed != null ? `${a.speed} kt` : '',
    a.track != null ? `heading ${Math.round(a.track)}°` : '',
    a.alt !== 'ground' ? climbLabel(a.vrate) : '',
  ].filter(Boolean).join(' · ')
  const reg = a.reg && a.reg !== name ? ` · ${escapeHtml(a.reg)}` : ''
  const when = asOf ? new Date(asOf).toISOString().slice(11, 16) + ' UTC' : ''
  return `
    <div style="width:min(260px,70vw)">
      <div style="font:700 10px/1 system-ui;letter-spacing:.08em;color:${colour};margin-bottom:6px;padding-right:20px">✈ ${escapeHtml(kind)}</div>
      <div style="font:600 14px/1.4 system-ui;color:#e2e6f0">${escapeHtml(name)}<span style="font:400 11px system-ui;color:#9aa5b4">${reg}</span></div>
      ${what ? `<div style="font:12px/1.4 system-ui;color:#c4cbd6;margin-top:2px">${escapeHtml(what)}</div>` : ''}
      ${facts ? `<div style="font:11px/1.4 system-ui;color:#9aa5b4;margin-top:4px">${escapeHtml(facts)}</div>` : ''}
      ${a.route ? `<div data-plane-route style="font:11px/1.4 system-ui;color:#cbd5e1;margin-top:4px">${escapeHtml(a.route)}</div>` : ''}
      <div style="font:10px/1.4 system-ui;color:#6b7686;margin-top:6px">Position ${escapeHtml(when)} · ADS-B data: adsb.lol (ODbL)</div>
    </div>`
}

/** Points along the great circle from a to b, longitudes kept continuous across the date line (for a line layer) */
export function greatCircle(a: { lat: number; lng: number }, b: { lat: number; lng: number }, steps = 64): Array<[number, number]> {
  const r = (d: number) => (d * Math.PI) / 180
  const p1 = r(a.lat), l1 = r(a.lng), p2 = r(b.lat), l2 = r(b.lng)
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2))
  if (!(d > 0)) return [[a.lng, a.lat], [b.lng, b.lat]]
  const out: Array<[number, number]> = []
  let last: number | null = null
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2)
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2)
    const z = A * Math.sin(p1) + B * Math.sin(p2)
    let lng = (Math.atan2(y, x) * 180) / Math.PI
    const lat = (Math.atan2(z, Math.sqrt(x * x + y * y)) * 180) / Math.PI
    if (last != null) { while (lng - last > 180) lng -= 360; while (lng - last < -180) lng += 360 }
    last = lng
    out.push([Math.round(lng * 1e4) / 1e4, Math.round(lat * 1e4) / 1e4])
  }
  return out
}
