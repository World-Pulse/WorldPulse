/**
 * The stars behind the globe (Dec 8, 2026; Devon: "let's keep improving!"): a still sky of small stars, most of them
 * faint, a few bright with a soft glow, mostly white with some blue-white and warm ones. The same seed gives the
 * same sky: on a resize the stars keep their places in proportion instead of jumping about.
 */

export interface Star { x: number; y: number; r: number; a: number; color: string; glow: boolean }

/** One star for this many square pixels of the map (about 500 on a 1440 by 900 window) */
export const STAR_AREA = 2600
/** At most this many, on the biggest screens */
export const MAX_STARS = 1600
const SEED = 20261208
/** Mostly white; one in five blue-white, one in ten warm */
const TINTS = ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#dbeafe', '#dbeafe', '#fef3c7'] as const

/** A small, fast generator of numbers from 0 to 1 that gives the same run for the same seed (mulberry32) */
export function seeded(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let x = Math.imul(t ^ (t >>> 15), 1 | t)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

/** The stars for an area w by h pixels (none for an empty one) */
export function starField(w: number, h: number, seed = SEED): Star[] {
  if (!(w > 0) || !(h > 0)) return []
  const n = Math.min(MAX_STARS, Math.round((w * h) / STAR_AREA))
  const rand = seeded(seed)
  const out: Star[] = []
  for (let i = 0; i < n; i++) {
    const x = rand() * w
    const y = rand() * h
    // brightness: cubed, so most stars are faint and only a few are bright
    const m = rand() ** 3
    const color = TINTS[Math.floor(rand() * TINTS.length)]
    out.push({ x, y, r: 0.35 + m * 1.15, a: 0.2 + m * 0.7, color, glow: m > 0.72 })
  }
  return out
}
