/**
 * Follow a plane, ship or satellite (Dec 1, 2026; the map roadmap's "Follow a ship or plane" and "Satellites layer:
 * click one and follow it"): a Follow button in its pop-up, then the map keeps it in the middle, moving with it,
 * until the map is dragged or Stop is pressed (components/map/useFollow.ts). No drawing library here.
 */

import { escapeHtml } from './map-utils'
import type { Followed } from './traffic-store'

/** The Follow button at the foot of a pop-up (the map page listens for clicks on it) */
export function followButtonHtml(kind: Followed['kind'], id: string, name: string): string {
  return `<button type="button" data-follow-kind="${kind}" data-follow-id="${escapeHtml(id)}" data-follow-name="${escapeHtml(name)}"
    style="margin-top:8px;display:inline-flex;align-items:center;gap:6px;border:1px solid rgba(34,211,238,.45);border-radius:999px;background:rgba(34,211,238,.08);color:#a5f3fc;font:600 11px/1 system-ui;padding:6px 10px;cursor:pointer">◎ Follow</button>`
}

/** What a click on a Follow button asks to follow (null: not a Follow button) */
export function followOf(el: Element | null): Followed | null {
  const b = el?.closest?.('[data-follow-kind]')
  if (!b) return null
  const kind = b.getAttribute('data-follow-kind'), id = b.getAttribute('data-follow-id'), name = b.getAttribute('data-follow-name')
  if ((kind !== 'plane' && kind !== 'ship' && kind !== 'sat') || !id) return null
  return { kind, id, name: name || id }
}

/** Seconds without a place for what is followed before the map stops following it */
export const FOLLOW_LOST_S = 20

/**
 * Following made plain (Dec 9, 2026; Devon, Dec 8: "it was hard to actually tell you were following a plane"): a ring
 * round what is followed (components/map/useFollow.ts), the map zoomed in to it when it starts far out, and the pill
 * at the bottom saying what it is doing: its route or destination, height and speed.
 */

/** Zoomed out further than this when a follow starts, the map zooms in to it first */
export const FOLLOW_MIN_ZOOM: Record<Followed['kind'], number> = { plane: 6, ship: 8, sat: 3 }

/** The ring's colour: the Follow button's */
export const FOLLOW_RING_COLOR = '#22d3ee'

interface RoutePoint { name: string; place?: string | null; iata?: string | null; icao?: string | null }

/** A route as the pill says it: "London (LHR) → New York (JFK)"; null without both ends */
export function routeNote(from: RoutePoint | null | undefined, to: RoutePoint | null | undefined): string | null {
  if (!from || !to) return null
  const one = (a: RoutePoint) => {
    const code = a.iata || a.icao
    return `${a.place || a.name}${code ? ` (${code})` : ''}`
  }
  return `${one(from)} → ${one(to)}`
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US')

/** What the pill says about a plane: height ("36,000 ft", "on the ground") and speed in knots, "kt" as its pop-up says */
export function planeFacts(p: { alt: number | 'ground' | null; speed: number | null }): string[] {
  const out: string[] = []
  if (p.alt === 'ground') out.push('on the ground')
  else if (typeof p.alt === 'number') out.push(`${fmt(p.alt)} ft`)
  if (typeof p.speed === 'number' && p.alt !== 'ground') out.push(`${fmt(p.speed)} kt`)
  return out
}

/** …about a ship: its speed ("12 kn", "at rest") */
export function shipFacts(s: { sog: number | null }): string[] {
  if (typeof s.sog !== 'number') return []
  return [s.sog < 0.5 ? 'at rest' : `${s.sog.toFixed(s.sog < 10 ? 1 : 0)} kn`]
}

/** …about a satellite: how high it is */
export function satFacts(heightKm: number | null): string[] {
  return typeof heightKm === 'number' && Number.isFinite(heightKm) ? [`${fmt(heightKm)} km up`] : []
}
