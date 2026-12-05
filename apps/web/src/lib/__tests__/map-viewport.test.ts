/**
 * The part of the world the map asks the server about (Dec 1, 2026; lib/map-viewport.ts)
 */
import { describe, it, expect } from 'vitest'
import { WORLD_ZOOM, areaFor, areaParam, covers, gridStep, viewLimit } from '../map-viewport'

describe('the area asked for', () => {
  it('is the whole world zoomed out', () => {
    expect(areaFor({ west: -100, south: -50, east: 100, north: 50 }, 2)).toMatchObject({ world: true })
    expect(areaParam(areaFor({ west: -100, south: -50, east: 100, north: 50 }, 2))).toBeNull()
    expect(areaFor({ west: -170, south: -50, east: 170, north: 50 }, 4)).toMatchObject({ world: true })   // most of the world in view
  })

  it('is the view padded by a quarter and snapped to a grid finer as the map zooms in', () => {
    const a = areaFor({ west: 50, south: 20, east: 60, north: 30 }, 6)
    expect(gridStep(6)).toBeCloseTo(1.40625)
    expect(a.west).toBeLessThanOrEqual(47.5)
    expect(a.east).toBeGreaterThanOrEqual(62.5)
    expect(a.west % gridStep(6)).toBeCloseTo(0)
    expect(areaParam(a)).toBe('46.40625,16.875,63.28125,33.75')
    expect(areaParam({ west: 1.000001, south: 2.000001, east: 3.000001, north: 4.000001, zoom: 12, world: false })).toBe('1,2,3.00001,4.00001')
  })

  it('needs asking again only when the map leaves it or changes zoom level', () => {
    const a = areaFor({ west: 50, south: 20, east: 60, north: 30 }, 6.2)
    expect(covers(a, { west: 51, south: 21, east: 61, north: 31 }, 6.8)).toBe(true)
    expect(covers(a, { west: 70, south: 21, east: 80, north: 31 }, 6.8)).toBe(false)
    expect(covers(a, { west: 51, south: 21, east: 61, north: 31 }, 7.1)).toBe(false)
    expect(covers(null, { west: 51, south: 21, east: 61, north: 31 }, 6)).toBe(false)
    const world = areaFor({ west: -180, south: -85, east: 180, north: 85 }, 1)
    expect(covers(world, { west: -100, south: -50, east: 100, north: 50 }, WORLD_ZOOM - 0.5)).toBe(true)
    expect(covers(world, { west: 50, south: 20, east: 60, north: 30 }, 6)).toBe(false)
    // a view turned across the date line, written 360° on
    const pacific = areaFor({ west: 170, south: -10, east: 190, north: 10 }, 5)
    expect(covers(pacific, { west: -185, south: -5, east: -175, north: 5 }, 5.5)).toBe(true)
  })

  it('asks for fewer on a phone', () => {
    expect(viewLimit(390)).toBeLessThan(viewLimit(1400))
  })
})
