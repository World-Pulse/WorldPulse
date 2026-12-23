/**
 * Map icons for planes, ships and cameras (plan M4): the map font has no
 * emoji, so these layers draw SVG icons.
 */
import { describe, it, expect } from 'vitest'
import { iconSvg, MAP_ICON, ensureMapIcon, PLANE_TIER_COLOR, SHIP_KIND_COLOR, VESSEL_PATH } from '../map-icons'

describe('iconSvg', () => {
  it('draws a ringed disc in the layer colour with the glyph inside', () => {
    const svg = iconSvg('plane', '#22d3ee')
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).toContain('stroke="#22d3ee"')
    expect(svg).toContain('<circle')
    expect(svg).toContain('M17.8 19.2') // the plane's outline
  })

  it('has an icon for each emoji the layers used to draw', () => {
    // (planeMil and planeSos: the live aircraft's military and emergency colours, Oct 19, 2026; airliner: every other plane, Dec 1, 2026;
    // tv: the live TV news channels, Dec 7, 2026; the live ships' hulls and resting dots by kind, fishing boats their own, Dec 8, 2026)
    expect(Object.keys(MAP_ICON).sort()).toEqual([
      'airliner', 'camera', 'plane', 'planeMil', 'planeSos',
      'restCargo', 'restFishing', 'restMilitary', 'restOther', 'restPassenger', 'restTanker',
      'ship', 'shipCargo', 'shipFishing', 'shipMilitary', 'shipOther', 'shipPassenger', 'shipTanker', 'tv',
    ])
    for (const icon of Object.values(MAP_ICON)) expect(icon.id.startsWith('wp-icon-')).toBe(true)
    expect(new Set(Object.values(MAP_ICON).map(i => i.id)).size).toBe(Object.keys(MAP_ICON).length)
  })
})

// Dec 8, 2026 (Devon: the map's planes and ships were "visually unappealing"): shapes alone, no disc, with a glow
describe('the live planes and ships', () => {
  const traffic = [MAP_ICON.airliner, MAP_ICON.planeMil, MAP_ICON.planeSos, MAP_ICON.shipTanker, MAP_ICON.shipCargo, MAP_ICON.shipPassenger,
    MAP_ICON.shipFishing, MAP_ICON.shipMilitary, MAP_ICON.shipOther, MAP_ICON.restTanker, MAP_ICON.restOther]

  it('are the shape alone, filled in their colour over a soft blur of itself, with a thin dark edge and no disc', () => {
    for (const icon of traffic) {
      expect(icon.glow).toBe(true)
      const svg = iconSvg(icon.glyph, icon.color, false, false, true)
      expect(svg.startsWith('<svg')).toBe(true)
      expect(svg).toContain('<feGaussianBlur')
      expect(svg).toContain(`fill="${icon.color}" fill-opacity="0.75" filter="url(#g)"`)
      expect(svg).toContain(`fill="${icon.color}" stroke="#020617"`)
      expect(svg).not.toContain('r="12"')   // the old disc
    }
  })

  it('every plane is the airliner, each ship a slim hull or, resting, a dot; colours by what it is', () => {
    expect([MAP_ICON.airliner, MAP_ICON.planeMil, MAP_ICON.planeSos].map(i => i.glyph)).toEqual(['airliner', 'airliner', 'airliner'])
    expect(MAP_ICON.planeSos.color).toBe(PLANE_TIER_COLOR[3])
    expect(MAP_ICON.planeMil.color).toBe(PLANE_TIER_COLOR[2])
    for (const k of ['Tanker', 'Cargo', 'Passenger', 'Fishing', 'Military', 'Other'] as const) {
      expect(MAP_ICON[`ship${k}`].glyph).toBe('vessel')
      expect(MAP_ICON[`rest${k}`].glyph).toBe('rest')
      expect(MAP_ICON[`rest${k}`].color).toBe(MAP_ICON[`ship${k}`].color)
    }
    expect(MAP_ICON.shipTanker.color).toBe(SHIP_KIND_COLOR.tanker)
    expect(MAP_ICON.shipFishing.color).toBe(SHIP_KIND_COLOR.fishing)
  })

  it('draws the hull bow up, as the 3D view does (one shape for both)', () => {
    expect(iconSvg('vessel', '#fff', false, false, true)).toContain(VESSEL_PATH)
    // the bow is the hull's highest point, in the middle
    expect(VESSEL_PATH.startsWith('M12 1.6')).toBe(true)
  })

  it('leave the other icons as they were', () => {
    expect(iconSvg('plane', '#22d3ee')).toContain('stroke-width="1.6"')
    expect(iconSvg('plane', '#22d3ee')).toContain('fill="none"')
    expect(iconSvg('arrow', '#ef4444', false, true)).toContain('scale(0.66)" fill="#ef4444"')
    expect(iconSvg('airliner', '#dbe4f0', true)).toContain('stroke="#0b1220" stroke-width="1.1"')
  })

  it('are drawn with their glow when added to the map', async () => {
    const OriginalImage = globalThis.Image
    let src = ''
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(v: string) { src = v; queueMicrotask(() => this.onload?.()) }
      get src() { return src }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(globalThis as any).Image = FakeImage
    try {
      const added: string[] = []
      const map = { hasImage: (id: string) => added.includes(id), addImage: (id: string) => { added.push(id) } }
      expect(await ensureMapIcon(map, MAP_ICON.shipCargo)).toBe(true)
      expect(added).toEqual(['wp-icon-vessel-cargo'])
      expect(decodeURIComponent(src)).toContain('<feGaussianBlur')
      expect(decodeURIComponent(src)).toContain(VESSEL_PATH)
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(globalThis as any).Image = OriginalImage
    }
  })
})

describe('ensureMapIcon', () => {
  it('does nothing when the map already has the image', async () => {
    let added = 0
    const map = { hasImage: () => true, addImage: () => { added++ } }
    expect(await ensureMapIcon(map, MAP_ICON.ship)).toBe(true)
    expect(added).toBe(0)
  })
})
