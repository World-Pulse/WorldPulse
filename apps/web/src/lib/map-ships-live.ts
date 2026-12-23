/**
 * Live ships on the map (Oct 19, 2026, PLAN M39), every ship near every coast since Dec 1, 2026: from
 * GET /api/v1/maritime/live?scope=world (AIS via aisstream.io), each an arrow turned to its heading and coloured
 * by what it is; its pop-up fills in its size, destination and ETA from GET /api/v1/maritime/ship/:mmsi.
 */

import { escapeHtml } from './map-utils'
import { MAP_ICON } from './map-icons'

export type ShipKind = 'tanker' | 'cargo' | 'passenger' | 'fishing' | 'military' | 'other'

export interface LiveShipProps {
  mmsi:    string
  name:    string | null
  kind:    ShipKind
  /** Knots */
  sog:     number | null
  cog:     number | null
  heading: number | null
  nav:     number | null
  dest:    string | null
  area:    string | null
  /** When it was last heard (ISO) */
  seen:    string | null
  /** Metres */
  len?:     number | null
  beam?:    number | null
  draught?: number | null
  /** "MM-DD HH:MM" UTC as the crew typed it */
  eta?:     string | null
  imo?:     number | null
  call?:    string | null
  /** The port its destination names and how far by sea, when it names one (Dec 9, 2026; the API's `route`) */
  to?:      SeaWay | null
}

/** The port a ship is bound for and about how far by sea (apps/api/src/lib/sea-route.ts) */
export interface SeaWay { code: string; name: string | null; km: number }

/** "about 4,700 nm (8,700 km) by sea to Rotterdam (NLRTM)": nautical miles, as at sea, and kilometres */
export function seaWayLabel(to: SeaWay): string {
  const nm = Math.round(to.km / 1.852 / 10) * 10
  const km = Math.round(to.km / 10) * 10
  const port = to.name ? `${to.name} (${to.code})` : to.code
  return `about ${nm.toLocaleString('en-US')} nm (${km.toLocaleString('en-US')} km) by sea to ${port}`
}

/** What the map gets for each ship (apps/api/src/routes/maritime.ts SHIP_VIEW_FIELDS) */
export const SHIP_VIEW_FIELDS = ['mmsi', 'lng', 'lat', 'kind', 'heading', 'cog', 'sog', 'nav', 'len', 'name'] as const

export interface ViewShip {
  mmsi:    string
  lng:     number
  lat:     number
  kind:    ShipKind
  heading: number | null
  cog:     number | null
  sog:     number | null
  nav:     number | null
  len:     number | null
  name:    string | null
}

const KINDS: readonly ShipKind[] = ['tanker', 'cargo', 'passenger', 'fishing', 'military', 'other']
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/** The rows as ships, read by their field names (so the server can add fields) */
export function shipsFromRows(fields: readonly string[], rows: readonly unknown[][]): ViewShip[] {
  const at: Record<string, number> = {}
  fields.forEach((f, i) => { at[f] = i })
  const out: ViewShip[] = []
  for (const r of rows) {
    const lng = num(r[at.lng!]), lat = num(r[at.lat!])
    const mmsi = r[at.mmsi!] != null ? String(r[at.mmsi!]) : ''
    if (lng == null || lat == null || !/^\d{9}$/.test(mmsi)) continue
    const kind = str(r[at.kind!]) as ShipKind | null
    out.push({
      mmsi, lng, lat, kind: kind && KINDS.includes(kind) ? kind : 'other',
      heading: num(r[at.heading!]), cog: num(r[at.cog!]), sog: num(r[at.sog!]), nav: num(r[at.nav!]), len: num(r[at.len!]), name: str(r[at.name!]),
    })
  }
  return out
}

/** How big a ship's arrow is, before the map's own zoom scaling: a bigger ship a bigger arrow */
export function shipScale(len: number | null): number {
  if (len == null) return 0.85
  return len >= 250 ? 1.2 : len >= 150 ? 1.05 : len >= 60 ? 0.9 : 0.75
}

export const SHIP_KIND_LABEL: Record<ShipKind, string> = {
  tanker: 'Tanker', cargo: 'Cargo ship', passenger: 'Passenger ship', fishing: 'Fishing vessel', military: 'Navy or coast guard', other: 'Ship',
}

/** AIS navigational status, in plain words */
export const NAV_STATUS: Record<number, string> = {
  0: 'Under way', 1: 'At anchor', 2: 'Not under command', 3: 'Restricted in how it can move', 4: 'Held by its draught',
  5: 'Moored', 6: 'Aground', 7: 'Fishing', 8: 'Under sail', 14: 'Distress beacon active',
}

/**
 * A ship at rest (Dec 8, 2026): moored or at anchor by its own AIS status, or making under half a knot. It's drawn as
 * a dot, not a hull pointing somewhere: a ship tied up has no course to show, and its heading is often stale
 */
export function shipResting(sog: number | null | undefined, nav: number | null | undefined): boolean {
  if (nav === 1 || nav === 5) return true
  return typeof sog === 'number' && sog >= 0 && sog < 0.5
}

/** Its icon: a hull in its kind's colour, or the same colour's dot when it's resting (fishing boats their own since Dec 8) */
export function liveShipIconId(kind: ShipKind, resting = false): string {
  if (kind === 'tanker') return (resting ? MAP_ICON.restTanker : MAP_ICON.shipTanker).id
  if (kind === 'cargo') return (resting ? MAP_ICON.restCargo : MAP_ICON.shipCargo).id
  if (kind === 'passenger') return (resting ? MAP_ICON.restPassenger : MAP_ICON.shipPassenger).id
  if (kind === 'fishing') return (resting ? MAP_ICON.restFishing : MAP_ICON.shipFishing).id
  if (kind === 'military') return (resting ? MAP_ICON.restMilitary : MAP_ICON.shipMilitary).id
  return (resting ? MAP_ICON.restOther : MAP_ICON.shipOther).id
}

/** Where the arrow points: the bow's heading when the ship sends it, else its course, else north */
export function shipRotation(heading: number | null | undefined, cog: number | null | undefined): number {
  if (typeof heading === 'number' && heading >= 0 && heading < 360) return heading
  if (typeof cog === 'number' && cog >= 0 && cog < 360) return cog
  return 0
}

function ago(iso: string | null, now: number): string {
  const t = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(t)) return ''
  const min = Math.max(0, Math.round((now - t) / 60_000))
  return min < 1 ? 'just now' : `${min} min ago`
}

/** "400 m × 59 m, draught 14.5 m" */
export function shipSize(p: Pick<LiveShipProps, 'len' | 'beam' | 'draught'>): string {
  const size = p.len ? `${p.len} m${p.beam ? ` × ${p.beam} m` : ''}` : ''
  return [size, p.draught ? `draught ${p.draught} m` : ''].filter(Boolean).join(', ')
}

/** The popup: what the ship is, how it's moving, where it's going, how big it is, and when it was last heard */
export function liveShipPopupHtml(p: LiveShipProps, now = Date.now()): string {
  const moving = [
    p.sog != null ? `${p.sog.toFixed(1)} kn` : '',
    p.sog != null && p.sog >= 0.5 && p.cog != null ? `course ${Math.round(p.cog)}°` : '',
    p.nav != null && NAV_STATUS[p.nav] ? NAV_STATUS[p.nav] : '',
  ].filter(Boolean).join(' · ')
  const bound = p.dest ? `Bound for ${p.dest}${p.eta ? `, expected ${p.eta} UTC` : ''}` : ''
  // the dashed line on the map: rough, through open sea, not the lane it will sail
  const way = p.to && p.to.km > 0 ? `Rough way there: ${seaWayLabel(p.to)}` : ''
  const size = shipSize(p)
  const place = [p.area, p.seen ? `heard ${ago(p.seen, now)}` : ''].filter(Boolean).join(' · ')
  const ids = [`MMSI ${p.mmsi}`, p.imo ? `IMO ${p.imo}` : ''].filter(Boolean).join(' · ')
  return `
    <div style="max-width:260px">
      <div style="font:700 10px/1 system-ui;letter-spacing:.08em;color:#2dd4bf;margin-bottom:6px;padding-right:20px">⚓ LIVE SHIP · ${escapeHtml(SHIP_KIND_LABEL[p.kind] ?? 'Ship').toUpperCase()}</div>
      <div style="font:600 13px/1.4 system-ui;color:#e2e8f0">${escapeHtml(p.name || `MMSI ${p.mmsi}`)}</div>
      ${moving ? `<div style="font:11px/1.5 system-ui;color:#cbd5e1;margin-top:2px">${escapeHtml(moving)}</div>` : ''}
      ${bound ? `<div style="font:11px/1.5 system-ui;color:#cbd5e1">${escapeHtml(bound)}</div>` : ''}
      ${way ? `<div style="font:11px/1.5 system-ui;color:#fcd34d">${escapeHtml(way)}</div>` : ''}
      ${size ? `<div style="font:11px/1.5 system-ui;color:#94a3b8">${escapeHtml(size)}</div>` : ''}
      ${place ? `<div style="font:11px/1.5 system-ui;color:#94a3b8">${escapeHtml(place)}</div>` : ''}
      <div style="font:10px/1.5 system-ui;color:#64748b;margin-top:4px">${escapeHtml(ids)} · live AIS via aisstream.io</div>
    </div>`
}
