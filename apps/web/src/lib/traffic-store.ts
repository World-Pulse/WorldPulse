/**
 * The planes, ships and satellites the map has now, shared between the flat layers that fetch them
 * (components/map/useLivePlanes, useLiveShips, OverlayLayers for satellites) and the 3D view that draws them when the
 * map is tilted (components/map/useTraffic3D). One map per page, so one store.
 */

import type { ViewPlane } from './map-aircraft'
import type { ViewShip } from './map-ships-live'
import type { PreparedSats } from './map-satellites'

export interface TrafficState {
  planes:  ViewPlane[]
  /** When the planes were read on the server (ms) */
  readAt:  number
  ships:   ViewShip[]
  /** The Satellites layer's satellites, ready to place at any moment (null: the layer is off; lib/map-satellites.ts) */
  sats:    PreparedSats | null
  /** The satellite picked in 3D (its orbit is drawn), by catalogue number */
  satPicked: number | null
  /** The picked plane and its earlier positions: [lng, lat, feet or null, seconds] */
  trailOf: string | null
  trail:   Array<[number, number, number | null, number]>
  /** Open a plane's or ship's pop-up at a place (the flat layers set these) */
  openPlane: ((hex: string, at: [number, number]) => void) | null
  openShip:  ((mmsi: string, at: [number, number]) => void) | null
  openSat:   ((norad: number, at: [number, number]) => void) | null
  /** In 3D: whether a plane or ship is under a screen point (so a click there isn't a click on the country) */
  hit3D:     ((x: number, y: number) => boolean) | null
  /** In 3D: when a plane or ship was last clicked (ms; the 3D view hears the click just before the map does) */
  picked3DAt: number
  /** What the map follows, keeping it in the middle (components/map/useFollow.ts): a plane, ship or satellite */
  follow: Followed | null
  /**
   * What the open pop-up learned about its plane or ship that the map's list doesn't hold (Dec 9, 2026): a plane's
   * route ("London (LHR) → New York (JFK)"), a ship's destination ("bound for ROTTERDAM"), for `noteOf` (its hex or
   * MMSI); the follow pill shows it
   */
  noteOf: string | null
  note:   string | null
}

export interface Followed { kind: 'plane' | 'ship' | 'sat'; id: string; name: string }

export const traffic: TrafficState = {
  planes: [], readAt: 0, ships: [], sats: null, satPicked: null, trailOf: null, trail: [],
  openPlane: null, openShip: null, openSat: null, hit3D: null, picked3DAt: 0, follow: null, noteOf: null, note: null,
}

/** A click the 3D view took for a plane or ship, as the map hears the same click: neither the country's brief nor closing its pop-up */
export const PICK_CLAIM_MS = 500

export function clickTaken3D(x: number, y: number, now = Date.now()): boolean {
  return now - traffic.picked3DAt < PICK_CLAIM_MS || !!traffic.hit3D?.(x, y)
}

const listeners = new Set<() => void>()

export function publishTraffic(patch: Partial<TrafficState>): void {
  Object.assign(traffic, patch)
  for (const fn of listeners) {
    try { fn() } catch { /* one listener's trouble is its own */ }
  }
}

/** Called after every change; returns the unsubscribe */
export function onTraffic(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/**
 * Waits until the store holds what `ready` looks for (checked now and after every change), at most `ms`: true when
 * it came (the search box waits so for a plane, ship or satellite to be in its layer before opening it)
 */
export function whenTraffic(ready: () => boolean, ms: number): Promise<boolean> {
  if (ready()) return Promise.resolve(true)
  return new Promise(resolve => {
    let done = false
    const finish = (ok: boolean) => {
      if (done) return
      done = true
      clearTimeout(timer)
      off()
      resolve(ok)
    }
    const off = onTraffic(() => { if (ready()) finish(true) })
    const timer = setTimeout(() => finish(ready()), ms)
  })
}
