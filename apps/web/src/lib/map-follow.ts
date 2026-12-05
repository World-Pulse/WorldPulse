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
