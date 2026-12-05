/**
 * The map's planes and ships as features (Dec 1, 2026; useLivePlanes, useLiveShips)
 */
import { describe, it, expect } from 'vitest'
import { GROUND_ZOOM, planeFeatures } from '../useLivePlanes'
import { shipFeatures } from '../useLiveShips'
import { MAP_ICON } from '@/lib/map-icons'

const plane = (o: Record<string, unknown> = {}) => ({
  hex: 'ae1234', lng: 10, lat: 50, alt: 31000 as number | 'ground', track: 90, speed: 450, tier: 2 as const, type: 'C17', callsign: 'RCH123',
  vrate: null, why: 'Military transport', seen: 0, ...o,
})

describe('planes as features', () => {
  it('places each plane where it is now and lights it by tier', () => {
    const [f] = planeFeatures([plane()], 0, 60_000, 5)
    expect(f!.geometry.coordinates[0]).toBeGreaterThan(10.1)
    expect(f!.properties).toMatchObject({ hex: 'ae1234', tier: 2, icon: MAP_ICON.planeMil.id, why: 'Military transport', alt: '31000' })
  })

  it('shows planes on the ground only close in, where airports are', () => {
    const parked = plane({ hex: 'aaaaaa', alt: 'ground', tier: 0 })
    expect(planeFeatures([parked], 0, 0, GROUND_ZOOM - 1)).toHaveLength(0)
    expect(planeFeatures([parked], 0, 60_000, GROUND_ZOOM)[0]!.geometry.coordinates).toEqual([10, 50])
  })
})

describe('ships as features', () => {
  it('an arrow by kind, turned to the heading and sized by length', () => {
    const [f] = shipFeatures([{ mmsi: '244000000', lng: 4, lat: 51.9, kind: 'tanker', heading: null, cog: 90, sog: 11.5, nav: 0, len: 300, name: 'X' }])
    expect(f!.properties).toMatchObject({ mmsi: '244000000', icon: MAP_ICON.shipTanker.id, rotate: 90, scale: 1.2 })
  })
})
