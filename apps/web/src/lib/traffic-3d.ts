/**
 * The 3D map's planes and ships (Dec 1, 2026; the map roadmap's "3D planes and ships: tilt the map and planes fly at
 * their real altitude"): the shapes, sizes and heights, with no drawing library here (components/map/traffic3d.ts
 * draws them with deck.gl, loaded only when the map is tilted).
 *
 * Heights: a plane flies at its reported altitude. Zoomed out, 11 km is too little to see next to a view a
 * thousand kilometres wide, so below zoom 8 heights are drawn taller (heightScale), and the map says by how much.
 * Sizes: a plane or ship is drawn at its real size when that is big enough to see, and never smaller than a few
 * pixels, so a tanker is a tanker close in and a mark zoomed out.
 */

import type { PlaneTier } from './map-aircraft'
import type { ShipKind } from './map-ships-live'
import { PLANE_TIER_COLOR, SHIP_KIND_COLOR } from './map-icons'

/** At or above this pitch the map draws planes and ships in 3D; below RELEASE_PITCH it goes back to flat icons */
export const TILT_3D = 25
export const RELEASE_PITCH = 20
/** From this zoom planes are drawn at their real height */
export const TRUE_HEIGHT_ZOOM = 8
/** …and never more than this many times taller */
export const MAX_HEIGHT_SCALE = 12

export const FEET = 0.3048

/**
 * Below this zoom a tilted map draws planes as glowing dots at their height, not airliner shapes (Dec 8, 2026: zoomed
 * out, shapes 20 pixels across and 12 times taller made a jagged white band along the edge of the globe)
 */
export const PLANE_SHAPES_ZOOM = 6
/** Below this zoom a tilted map draws ships as flat hulls on the water, the flat map's shapes; from it, 3D hulls */
export const SHIP_HULLS_ZOOM = 10

/** How much taller than real heights are drawn at a zoom: 1 from zoom 8 in, doubling each zoom level out */
export function heightScale(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.min(MAX_HEIGHT_SCALE, Math.max(1, 2 ** (TRUE_HEIGHT_ZOOM - zoom)))
}

/** "Heights shown 4× taller at this zoom", or "Real heights" */
export function heightNote(zoom: number): string {
  const k = heightScale(zoom)
  if (k <= 1.05) return 'Planes at their real height'
  return `Heights shown ${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}× taller at this zoom`
}

/** Metres on the ground per screen pixel at a zoom and latitude (MapLibre's 512-pixel tiles) */
export function metresPerPixel(zoom: number, lat: number): number {
  return (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom)
}

/** A plane's height above the ground in metres as drawn (on the ground: 0) */
export function drawnHeight(alt: number | 'ground' | null, zoom: number): number {
  if (alt === 'ground' || alt == null || !(alt > 0)) return 0
  return alt * FEET * heightScale(zoom)
}

/** A plane's wingspan as drawn, metres: its real size (a wide-body 65 m, others 36 m) or at least `minPx` pixels */
export function planeSpan(tier: PlaneTier, mpp: number, minPx = 18): number {
  const real = tier === 1 ? 65 : 36
  const min = (tier >= 2 ? minPx * 1.15 : tier === 1 ? minPx * 1.1 : minPx) * mpp
  return Math.max(real, min)
}

/** A ship's length as drawn, metres: its real length or at least `minPx` pixels */
export function shipLength(len: number | null, mpp: number, minPx = 14): number {
  const real = len && len > 0 ? len : 80
  return Math.max(real, minPx * mpp)
}

/** The yaw that turns a model whose nose points north to a heading (clockwise from north) */
export function yawOf(headingDeg: number | null): number {
  return headingDeg == null || !Number.isFinite(headingDeg) ? 0 : -headingDeg
}

export type RGBA = [number, number, number, number]

/** '#a5b4fc' as [165, 180, 252] */
export function hexRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [226, 232, 240]
}

/** A plane's colour, the flat map's (lib/map-icons.ts PLANE_TIER_COLOR, Dec 8, 2026) */
export function planeColour(tier: PlaneTier): RGBA {
  return [...hexRgb(PLANE_TIER_COLOR[tier]), tier >= 1 ? 255 : 240]
}

/** A ship's colour, the flat map's (lib/map-icons.ts SHIP_KIND_COLOR, Dec 8, 2026) */
export function shipColour(kind: ShipKind): RGBA {
  return [...hexRgb(SHIP_KIND_COLOR[kind] ?? SHIP_KIND_COLOR.other), 255]
}

// ─── Shapes: small meshes made here, one unit long ────────────────────────────

export interface Mesh {
  positions: Float32Array
  normals:   Float32Array
  indices:   Uint16Array
}

interface Part { pos: number[]; nor: number[]; idx: number[] }

/** A box centred at (cx, cy, cz) */
function box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): Part {
  const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2
  const p = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]
  const faces: Array<[number, number, number, number, number[]]> = [
    [0, 3, 2, 1, [0, 0, -1]], [4, 5, 6, 7, [0, 0, 1]], [0, 1, 5, 4, [0, -1, 0]], [1, 2, 6, 5, [1, 0, 0]], [2, 3, 7, 6, [0, 1, 0]], [3, 0, 4, 7, [-1, 0, 0]],
  ]
  const out: Part = { pos: [], nor: [], idx: [] }
  for (const [a, b, c, d, n] of faces) {
    const base = out.pos.length / 3
    for (const v of [a, b, c, d]) { out.pos.push(...p[v]!); out.nor.push(...n) }
    out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return out
}

/** A convex outline in the x-y plane, given anticlockwise, made solid from z0 to z1 */
function slab(outline: Array<[number, number]>, z0: number, z1: number): Part {
  const out: Part = { pos: [], nor: [], idx: [] }
  const n = outline.length
  // top, then bottom (wound the other way)
  let base = 0
  for (const [x, y] of outline) { out.pos.push(x, y, z1); out.nor.push(0, 0, 1) }
  for (let i = 1; i + 1 < n; i++) out.idx.push(base, base + i, base + i + 1)
  base = out.pos.length / 3
  for (const [x, y] of outline) { out.pos.push(x, y, z0); out.nor.push(0, 0, -1) }
  for (let i = 1; i + 1 < n; i++) out.idx.push(base, base + i + 1, base + i)
  // the sides
  for (let i = 0; i < n; i++) {
    const [ax, ay] = outline[i]!, [bx, by] = outline[(i + 1) % n]!
    const len = Math.hypot(bx - ax, by - ay) || 1
    const nx = (by - ay) / len, ny = -(bx - ax) / len
    base = out.pos.length / 3
    out.pos.push(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z1)
    for (let k = 0; k < 4; k++) out.nor.push(nx, ny, 0)
    out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return out
}

function merge(parts: Part[]): Mesh {
  const pos: number[] = [], nor: number[] = [], idx: number[] = []
  for (const p of parts) {
    const base = pos.length / 3
    pos.push(...p.pos)
    nor.push(...p.nor)
    for (const i of p.idx) idx.push(i + base)
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: new Uint16Array(idx) }
}

/** An airliner, nose to the north (+y), one unit of wingspan: fuselage, swept wings, tailplane and fin */
export function airlinerMesh(): Mesh {
  return merge([
    box(0, 0, 0, 0.085, 0.92, 0.09),
    box(0, 0.47, -0.005, 0.06, 0.04, 0.07),
    slab([[0.04, 0.1], [0.04, -0.06], [0.5, -0.17], [0.5, -0.12]], -0.012, 0.012),
    slab([[-0.04, 0.1], [-0.5, -0.12], [-0.5, -0.17], [-0.04, -0.06]], -0.012, 0.012),
    slab([[0.03, -0.33], [0.03, -0.41], [0.18, -0.45], [0.18, -0.42]], -0.008, 0.008),
    slab([[-0.03, -0.33], [-0.18, -0.42], [-0.18, -0.45], [-0.03, -0.41]], -0.008, 0.008),
    // the fin: a thin slab standing up at the tail
    slab([[-0.006, -0.3], [-0.006, -0.46], [0.006, -0.46], [0.006, -0.3]], 0.04, 0.2),
  ])
}

/**
 * The flat map's ship shape as a thin plate, bow to the north (+y), one unit long (Dec 8, 2026): what a tilted map
 * draws on the water until SHIP_HULLS_ZOOM, so a ship looks the same flat and tilted. Its outline is the icon's
 * (lib/map-icons.ts VESSEL_PATH: a pointed bow, straight sides, a rounded stern)
 */
export function vesselMesh(): Mesh {
  // the icon's outline in its 24-unit square (bow at y 1.6, stern at 22.4), anticlockwise, made one unit long
  const outline: Array<[number, number]> = [
    [12, 1.6], [8.3, 8.4], [8.3, 21], [8.7, 22.05], [9.7, 22.4], [14.3, 22.4], [15.3, 22.05], [15.7, 21], [15.7, 8.4],
  ]
  return merge([slab(outline.map(([x, y]) => [(x - 12) / 20.8, (12 - y) / 20.8]), 0, 0.02)])
}

/** A resting ship's dot as a thin round plate, one unit across (Dec 8, 2026) */
export function restMesh(sides = 16): Mesh {
  const outline: Array<[number, number]> = []
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2
    outline.push([Math.cos(a) * 0.5, Math.sin(a) * 0.5])
  }
  return merge([slab(outline, 0, 0.02)])
}

/** A ship, bow to the north (+y), one unit long: a hull pointed at the bow and a bridge aft */
export function hullMesh(): Mesh {
  return merge([
    slab([[0, 0.5], [-0.085, 0.3], [-0.085, -0.5], [0.085, -0.5], [0.085, 0.3]], 0, 0.05),
    box(0, -0.36, 0.09, 0.13, 0.12, 0.08),
  ])
}
