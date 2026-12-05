/**
 * The part of the world the map asks the server about (Dec 1, 2026; ships worldwide and all planes): the view, padded
 * by a quarter on each side and snapped to a grid that gets finer as the map zooms in, so panning a little needs no
 * new request and the same areas are asked for again (the server's answers are cached for 30 to 60 seconds).
 * Zoomed out (below WORLD_ZOOM) the whole world is asked for.
 */

export interface Bounds { west: number; south: number; east: number; north: number }

export interface Area extends Bounds {
  zoom:  number
  world: boolean
}

/** Below this zoom the map asks for the whole world */
export const WORLD_ZOOM = 3
const PAD = 0.25

/** The grid step in degrees at a zoom: about an eighth of the view's width */
export function gridStep(zoom: number): number {
  return 360 / 2 ** (Math.max(0, Math.floor(zoom)) + 2)
}

/** What to ask for, for the map's bounds and zoom (longitudes may run past ±180 when the map is turned across the date line) */
export function areaFor(b: Bounds, zoom: number): Area {
  const width = b.east - b.west
  if (!Number.isFinite(zoom) || zoom < WORLD_ZOOM || !(width > 0) || width >= 300) {
    return { west: -180, south: -90, east: 180, north: 90, zoom, world: true }
  }
  const step = gridStep(zoom)
  const padW = width * PAD
  const padH = (b.north - b.south) * PAD
  const west = Math.floor((b.west - padW) / step) * step
  const east = Math.ceil((b.east + padW) / step) * step
  const south = Math.max(-90, Math.floor((b.south - padH) / step) * step)
  const north = Math.min(90, Math.ceil((b.north + padH) / step) * step)
  if (east - west >= 360) return { west: -180, south, east: 180, north, zoom, world: false }
  return { west, south, east, north, zoom, world: false }
}

/** The bbox query value for an area (none for the whole world), rounded outwards to 5 decimals */
export function areaParam(a: Area): string | null {
  if (a.world) return null
  const down = (v: number) => Math.floor(v * 1e5) / 1e5
  const up = (v: number) => Math.ceil(v * 1e5) / 1e5
  return `${down(a.west)},${down(a.south)},${up(a.east)},${up(a.north)}`
}

/** Whether the area last asked for still covers the map: the same zoom level, and the view inside it */
export function covers(a: Area | null, b: Bounds, zoom: number): boolean {
  if (!a) return false
  if (a.world) return zoom < WORLD_ZOOM
  if (zoom < WORLD_ZOOM || Math.floor(zoom) !== Math.floor(a.zoom)) return false
  if (b.south < a.south || b.north > a.north) return false
  // the same longitude can be written 360° apart; try the view as given and shifted a turn either way
  return [0, 360, -360].some(shift => b.west + shift >= a.west && b.east + shift <= a.east)
}

/** The map's bounds as plain numbers (MapLibre's LngLatBounds) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function boundsOf(map: any): Bounds | null {
  try {
    const b = map.getBounds()
    const out = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }
    return Object.values(out).every(Number.isFinite) ? out : null
  } catch {
    return null
  }
}

/** How many things to ask for at once: fewer on a phone */
export function viewLimit(width: number): number {
  return width < 768 ? 1_500 : 3_000
}
