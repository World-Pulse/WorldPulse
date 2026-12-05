/**
 * Map icons for planes, ships and cameras (plan M4): the map font has no
 * emoji, so these layers draw SVG icons.
 */
import { describe, it, expect } from 'vitest'
import { iconSvg, MAP_ICON, ensureMapIcon } from '../map-icons'

describe('iconSvg', () => {
  it('draws a ringed disc in the layer colour with the glyph inside', () => {
    const svg = iconSvg('plane', '#22d3ee')
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).toContain('stroke="#22d3ee"')
    expect(svg).toContain('<circle')
    expect(svg).toContain('M17.8 19.2') // the plane's outline
  })

  it('has an icon for each emoji the layers used to draw', () => {
    // (planeMil and planeSos: the live aircraft's military and emergency colours, Oct 19, 2026; airliner: every other plane, Dec 1, 2026)
    expect(Object.keys(MAP_ICON).sort()).toEqual(['airliner', 'camera', 'plane', 'planeMil', 'planeSos', 'ship', 'shipCargo', 'shipMilitary', 'shipOther', 'shipPassenger', 'shipTanker'])
    for (const icon of Object.values(MAP_ICON)) expect(icon.id.startsWith('wp-icon-')).toBe(true)
  })
})

describe('the quiet airliner', () => {
  it('is the shape alone, filled, with no disc behind it', () => {
    const svg = iconSvg(MAP_ICON.airliner.glyph, MAP_ICON.airliner.color, true)
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).not.toContain('<circle')
    expect(svg).toContain(`fill="${MAP_ICON.airliner.color}"`)
    expect(MAP_ICON.airliner.bare).toBe(true)
  })
})

describe('the live ships', () => {
  // Dec 2, 2026: drawn at a third to four fifths of the icon's size, the outlined arrow went faint and soft
  const ships = [MAP_ICON.shipTanker, MAP_ICON.shipCargo, MAP_ICON.shipPassenger, MAP_ICON.shipMilitary, MAP_ICON.shipOther]

  it('fill their arrow in the ship\'s colour inside a heavier ring', () => {
    for (const ship of ships) {
      expect(ship.solid).toBe(true)
      const svg = iconSvg(ship.glyph, ship.color, false, true)
      expect(svg).toContain('<circle')
      expect(svg).toContain(`stroke="${ship.color}" stroke-width="2"`)
      expect(svg).toContain(`<g transform="translate(6.08 6.08) scale(0.66)" fill="${ship.color}"><polygon`)
      expect(svg).not.toContain('fill="none"')
    }
  })

  it('keep the arrow in the middle of the disc, so it turns about its own centre', () => {
    // the arrow's box (x 5-19, y 2-21 of 24) scaled by 0.66 and moved by 6.08 sits around (14, 13.7) of the 28 square
    const x = 6.08 + 0.66 * (5 + 19) / 2
    const y = 6.08 + 0.66 * (2 + 21) / 2
    expect(Math.abs(x - 14)).toBeLessThan(0.05)
    expect(Math.abs(y - 14)).toBeLessThan(0.5)
  })

  it('leave the other icons as they were', () => {
    expect(iconSvg('plane', '#22d3ee')).toContain('stroke-width="1.6"')
    expect(iconSvg('plane', '#22d3ee')).toContain('fill="none"')
  })

  it('are drawn solid when added to the map', async () => {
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
      expect(added).toEqual(['wp-icon-ship-cargo'])
      expect(decodeURIComponent(src)).toContain(`scale(0.66)" fill="${MAP_ICON.shipCargo.color}"`)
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
