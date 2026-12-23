import { describe, expect, it } from 'vitest'
import { LAYER_KINDS, LAYER_NOTE, legendKinds } from '../map-legend'
import { MAX_STARS, STAR_AREA, seeded, starField } from '../map-stars'
import { PLANE_TIER_COLOR, SHIP_KIND_COLOR } from '../map-icons'
import { DENSE_GROUPS, SAT_GROUP_COLOR } from '../map-satellites'

describe('the legend says what the colours mean (Dec 8, 2026)', () => {
  it('lists every ship kind in the colour it is drawn in', () => {
    const colours = LAYER_KINDS.ships.map(k => k.color)
    expect(colours.sort()).toEqual(Object.values(SHIP_KIND_COLOR).sort())
    expect(LAYER_NOTE.ships).toMatch(/dot/i)
  })

  it('lists every satellite group in the colour it is drawn in', () => {
    const colours = LAYER_KINDS.satellites.map(k => k.color)
    expect(colours.sort()).toEqual(Object.values(SAT_GROUP_COLOR).sort())
  })

  it('lists the planes that are lit up, and the rest, in their colours', () => {
    const colours = LAYER_KINDS.aircraft.map(k => k.color)
    expect(colours).toEqual([PLANE_TIER_COLOR[0], PLANE_TIER_COLOR[2], PLANE_TIER_COLOR[3]])
  })

  it('leaves the constellations off on the flat map, where they are not drawn', () => {
    const flat = legendKinds('satellites', false).map(k => k.color)
    const globe = legendKinds('satellites', true).map(k => k.color)
    for (const g of DENSE_GROUPS) {
      expect(globe).toContain(SAT_GROUP_COLOR[g])
      expect(flat).not.toContain(SAT_GROUP_COLOR[g])
    }
    expect(legendKinds('ships', false)).toEqual(LAYER_KINDS.ships)
  })

  it('has nothing to add for a layer with one colour', () => {
    expect(legendKinds('daynight', true)).toEqual([])
    expect(legendKinds('no-such-layer', false)).toEqual([])
  })
})

describe('the stars behind the globe (Dec 8, 2026)', () => {
  it('gives the same sky every time for the same size', () => {
    expect(starField(1440, 900)).toEqual(starField(1440, 900))
    const a = seeded(7), b = seeded(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('scatters about one star per STAR_AREA square pixels, inside the area, up to MAX_STARS', () => {
    const stars = starField(1440, 900)
    expect(stars.length).toBe(Math.round((1440 * 900) / STAR_AREA))
    for (const s of stars) {
      expect(s.x).toBeGreaterThanOrEqual(0); expect(s.x).toBeLessThan(1440)
      expect(s.y).toBeGreaterThanOrEqual(0); expect(s.y).toBeLessThan(900)
      expect(s.r).toBeGreaterThan(0.3); expect(s.r).toBeLessThanOrEqual(1.5)
      expect(s.a).toBeGreaterThan(0.15); expect(s.a).toBeLessThanOrEqual(0.9)
    }
    expect(starField(8000, 5000).length).toBe(MAX_STARS)
  })

  it('makes most stars faint and only a few bright ones glow', () => {
    const stars = starField(1920, 1080)
    const faint = stars.filter(s => s.a < 0.4).length
    const glowing = stars.filter(s => s.glow).length
    expect(faint / stars.length).toBeGreaterThan(0.6)
    expect(glowing).toBeGreaterThan(0)
    expect(glowing / stars.length).toBeLessThan(0.15)
  })

  it('draws nothing for an empty area', () => {
    expect(starField(0, 900)).toEqual([])
    expect(starField(Number.NaN, 10)).toEqual([])
  })
})

describe('ship news waits for a continent’s view (Dec 8, 2026)', () => {
  it('shows from SHIP_NEWS_ZOOM, above the whole-world view and below a region’s', async () => {
    const { SHIP_NEWS_ZOOM, SIGNAL_ICON_ZOOM } = await import('../map-style')
    expect(SHIP_NEWS_ZOOM).toBeGreaterThan(2.2)
    expect(SHIP_NEWS_ZOOM).toBeLessThan(SIGNAL_ICON_ZOOM)
  })

  it('applies it to the ship-news discs, their numbers and the single stories', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const page = readFileSync(resolve(__dirname, '../../app/map/MapView.tsx'), 'utf8')
    for (const id of ['MARITIME_CLUSTERS', 'MARITIME_CLUSTER_COUNT', 'MARITIME_SHIPS']) {
      expect(page).toMatch(new RegExp(`id:\\s+${id},\\s*\\n\\s*minzoom: SHIP_NEWS_ZOOM,`))
    }
  })
})
