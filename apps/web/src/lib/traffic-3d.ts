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

/** At or above this pitch the map draws planes and ships in 3D; below RELEASE_PITCH it goes back to flat icons */
export const TILT_3D = 25
export const RELEASE_PITCH = 20
/** From this zoom planes are drawn at their real height */
export const TRUE_HEIGHT_ZOOM = 8
/** …and never more than this many times taller */
export const MAX_HEIGHT_SCALE = 12

export const FEET = 0.3048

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
export function planeSpan(tier: PlaneTier, mpp: number, minPx = 20): number {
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

export function planeColour(tier: PlaneTier): RGBA {
  if (tier === 3) return [239, 68, 68, 255]
  if (tier === 2) return [245, 158, 11, 255]
  if (tier === 1) return [241, 245, 249, 255]
  return [203, 213, 225, 235]
}

export function shipColour(kind: ShipKind): RGBA {
  if (kind === 'tanker') return [239, 68, 68, 255]
  if (kind === 'cargo') return [34, 197, 94, 255]
  if (kind === 'passenger') return [59, 130, 246, 255]
  if (kind === 'military') return [245, 158, 11, 255]
  return [203, 213, 225, 255]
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

/** A ship, bow to the north (+y), one unit long: a hull pointed at the bow and a bridge aft */
export function hullMesh(): Mesh {
  return merge([
    slab([[0, 0.5], [-0.085, 0.3], [-0.085, -0.5], [0.085, -0.5], [0.085, 0.3]], 0, 0.05),
    box(0, -0.36, 0.09, 0.13, 0.12, 0.08),
  ])
}
