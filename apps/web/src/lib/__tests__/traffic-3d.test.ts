/**
 * The 3D map's planes and ships (Dec 1, 2026; lib/traffic-3d.ts)
 */
import { describe, it, expect } from 'vitest'
import {
  MAX_HEIGHT_SCALE, TRUE_HEIGHT_ZOOM, airlinerMesh, drawnHeight, heightNote, heightScale, hullMesh, metresPerPixel, planeColour, planeSpan,
  shipColour, shipLength, yawOf,
} from '../traffic-3d'
import { wants3D } from '../../components/map/useTraffic3D'

describe('heights', () => {
  it('real from zoom 8 in, taller zoomed out (doubling per level, at most 12×), and the map says so', () => {
    expect(heightScale(TRUE_HEIGHT_ZOOM)).toBe(1)
    expect(heightScale(12)).toBe(1)
    expect(heightScale(7)).toBe(2)
    expect(heightScale(5)).toBe(8)
    expect(heightScale(1)).toBe(MAX_HEIGHT_SCALE)
    expect(heightNote(10)).toBe('Planes at their real height')
    expect(heightNote(6)).toBe('Heights shown 4× taller at this zoom')
    expect(heightNote(6.5)).toBe('Heights shown 2.8× taller at this zoom')
  })

  it('a plane at 35,000 ft is drawn 10.7 km up close in, and one on the ground on the ground', () => {
    expect(drawnHeight(35_000, 9)).toBeCloseTo(10_668, 0)
    expect(drawnHeight(35_000, 7)).toBeCloseTo(21_336, 0)
    expect(drawnHeight('ground', 9)).toBe(0)
    expect(drawnHeight(null, 9)).toBe(0)
  })
})

describe('sizes', () => {
  it('real size close in, never smaller than a few pixels zoomed out', () => {
    const near = metresPerPixel(16, 0)          // about 0.6 m a pixel
    const far = metresPerPixel(6, 0)            // about 2.4 km a pixel
    expect(planeSpan(1, near)).toBe(65)
    expect(planeSpan(0, near)).toBe(36)
    expect(planeSpan(0, far)).toBeCloseTo(20 * far, 0)
    expect(planeSpan(2, far)).toBeGreaterThan(planeSpan(0, far))
    expect(shipLength(400, near)).toBe(400)
    expect(shipLength(null, near)).toBe(80)
    expect(shipLength(400, far)).toBeCloseTo(14 * far, 0)
    expect(metresPerPixel(0, 0)).toBeCloseTo(78_271.5, 0)
    expect(metresPerPixel(10, 60)).toBeCloseTo(metresPerPixel(10, 0) / 2, 1)
  })

  it('turns a model pointing north to its heading, and colours by kind', () => {
    expect(yawOf(90)).toBe(-90)
    expect(yawOf(null)).toBe(0)
    expect(planeColour(3)[0]).toBe(239)
    expect(shipColour('tanker')).toEqual([239, 68, 68, 255])
  })
})

describe('shapes', () => {
  it('are whole meshes: positions and normals in threes, every index a real vertex', () => {
    for (const m of [airlinerMesh(), hullMesh()]) {
      expect(m.positions.length % 3).toBe(0)
      expect(m.normals.length).toBe(m.positions.length)
      expect(m.indices.length % 3).toBe(0)
      expect(Math.max(...m.indices)).toBeLessThan(m.positions.length / 3)
    }
    // the airliner: a unit of wingspan, nose to the north
    const xs = [...airlinerMesh().positions].filter((_, i) => i % 3 === 0)
    const ys = [...airlinerMesh().positions].filter((_, i) => i % 3 === 1)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(1, 2)
    expect(Math.max(...ys)).toBeGreaterThan(-Math.min(...ys))
  })
})

describe('when to show 3D', () => {
  it('in past 25°, out below 20°, as it was in between', () => {
    expect(wants3D(30, false)).toBe(true)
    expect(wants3D(22, false)).toBe(false)
    expect(wants3D(22, true)).toBe(true)
    expect(wants3D(15, true)).toBe(false)
  })
})
