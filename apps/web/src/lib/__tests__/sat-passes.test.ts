/**
 * Satellite passes over a story's place (Dec 1, 2026; lib/sat-passes.ts). The expected passes come from an independent
 * check made with other tools: python sgp4 for the orbits, its own TEME → WGS84 conversion, a brute-force search at
 * 1-second steps over 5 days, and PyEphem for the sun (Nov 30, 2026: all 19 daylight passes over 9 places found, none
 * extra, within 0.7 s and 0.4 km; the sun within 0.006°). The element sets are made-up sun-synchronous orbits like the
 * real satellites', fixed here so the test never changes.
 */
import { describe, it, expect } from 'vitest'
import * as lib from 'satellite.js'
import { prepareWith } from '../map-satellites'
import { groundKm, imagerOf, passesOver, passesPlace, sunElevation, HORIZON_DAYS } from '../sat-passes'

const TLES = [
  { name: 'LANDSAT 8', norad: 39084, group: 'resource', tle1: '1 39084U          26335.00000000  .00000000  00000-0  20000-4 0    02', tle2: '2 39084  98.1900  31.0000 0001200  90.0000  10.0000 14.57114000    03' },
  { name: 'LANDSAT 9', norad: 49260, group: 'resource', tle1: '1 49260U          26335.00000000  .00000000  00000-0  20000-4 0    09', tle2: '2 49260  98.2000  31.2000 0001200  90.0000 190.0000 14.57114000    03' },
  { name: 'SENTINEL-2A', norad: 40697, group: 'resource', tle1: '1 40697U          26335.00000000  .00000000  00000-0  20000-4 0    04', tle2: '2 40697  98.5600  38.0000 0001200  90.0000  60.0000 14.30818000    00' },
  { name: 'SENTINEL-2B', norad: 42063, group: 'resource', tle1: '1 42063U          26335.00000000  .00000000  00000-0  20000-4 0    03', tle2: '2 42063  98.5700  37.6000 0001200  90.0000 240.0000 14.30818000    05' },
  { name: 'SENTINEL-2C', norad: 60989, group: 'resource', tle1: '1 60989U          26335.00000000  .00000000  00000-0  20000-4 0    00', tle2: '2 60989  98.5700  37.8000 0001200  90.0000 150.0000 14.30818000    04' },
  // not an imager: left out
  { name: 'ISS (ZARYA)', norad: 25544, group: 'resource', tle1: '1 25544U          26335.00000000  .00000000  00000-0  20000-4 0    08', tle2: '2 25544  51.6400 120.0000 0001200  30.0000   0.0000 15.50000000    08' },
]
const prepared = prepareWith(lib as never, { satellites: TLES })
const START = new Date('2026-12-01T12:00:00Z')

/** [satellite, closest moment, km off the line under it, the sun's height] from the independent check */
const KYIV: Array<[string, string, number, number]> = [
  ['Sentinel-2B', '2026-12-02T08:37:38Z', 119.4, 15.96],
  ['Sentinel-2C', '2026-12-03T08:32:40Z', 20.5, 15.56],
  ['Landsat 9', '2026-12-04T08:03:49Z', 10.7, 13.74],
  ['Sentinel-2A', '2026-12-04T08:27:42Z', 78.0, 15.16],
  ['Landsat 8', '2026-12-05T07:57:41Z', 80.5, 13.16],
]

describe('passesOver', () => {
  it("finds the independent check's daylight passes over Kyiv, and no others", () => {
    const got = passesOver(prepared, 50.45, 30.52, START, HORIZON_DAYS)
    expect(got.map(p => p.satellite)).toEqual(KYIV.map(k => k[0]))
    got.forEach((p, i) => {
      const [, at, off, sun] = KYIV[i]!
      expect(Math.abs(p.at.getTime() - Date.parse(at))).toBeLessThan(2_000)
      expect(Math.abs(p.offKm - off)).toBeLessThan(1)
      expect(Math.abs(p.sunDeg - sun)).toBeLessThan(0.05)
    })
    // the night passes (Landsat 9 at 18:43 UTC on Dec 1, the sun 44° down) are left out
    expect(got.some(p => Math.abs(p.at.getTime() - Date.parse('2026-12-01T18:43:43Z')) < 60_000)).toBe(false)
  })

  it('finds a pass almost straight over the equator (Quito), and stays within a strip\'s half width', () => {
    const got = passesOver(prepared, -0.18, -78.47, START, HORIZON_DAYS)
    expect(got).toHaveLength(1)
    expect(got[0]!.satellite).toBe('Sentinel-2B')
    expect(Math.abs(got[0]!.at.getTime() - Date.parse('2026-12-03T15:04:38Z'))).toBeLessThan(2_000)
    expect(got[0]!.offKm).toBeLessThan(145)
  })

  it('finds none in the polar night (Tromsø in December: 18 passes in the strip, the sun never above the horizon)', () => {
    expect(passesOver(prepared, 69.65, 18.96, START, HORIZON_DAYS)).toEqual([])
  })

  it('looks only as far ahead as asked', () => {
    // to Dec 2, 12:00 UTC, then to Dec 3, 12:00
    expect(passesOver(prepared, 50.45, 30.52, START, 1).map(p => p.satellite)).toEqual(['Sentinel-2B'])
    expect(passesOver(prepared, 50.45, 30.52, START, 2).map(p => p.satellite)).toEqual(['Sentinel-2B', 'Sentinel-2C'])
  })
})

describe('the parts', () => {
  it('knows the imagers by their CelesTrak names', () => {
    expect(imagerOf('LANDSAT 9')).toEqual({ label: 'Landsat 9', swathKm: 185 })
    expect(imagerOf('SENTINEL-2C')).toEqual({ label: 'Sentinel-2C', swathKm: 290 })
    expect(imagerOf('SENTINEL-1A')).toBeNull()   // a radar: it looks to one side, not under it
    expect(imagerOf('LANDSAT 7')).toBeNull()
    expect(imagerOf('ISS (ZARYA)')).toBeNull()
  })

  it("works out the sun's height as PyEphem does", () => {
    // Kyiv, Dec 2, 2026 08:37:38 UTC: 15.96° (PyEphem, no refraction)
    expect(sunElevation(new Date('2026-12-02T08:37:38Z'), 50.45, 30.52)).toBeCloseTo(15.96, 1)
    expect(sunElevation(new Date('2026-12-03T15:04:38Z'), -0.18, -78.47)).toBeCloseTo(53.62, 1)
  })

  it('measures distances on the ground', () => {
    expect(groundKm(0, 0, 0, 1)).toBeCloseTo(111.19, 1)
    expect(groundKm(50.45, 30.52, 50.45, 30.52)).toBe(0)
  })
})

describe('passesPlace', () => {
  it('takes towns, cities and straits, not a whole country, a continent or a region', () => {
    expect(passesPlace('Kharkiv', 'Ukraine')).toBe(true)
    expect(passesPlace('Kharkiv, Ukraine', 'Ukraine')).toBe(true)
    expect(passesPlace('Strait of Hormuz', null)).toBe(true)
    expect(passesPlace('Ukraine', 'Ukraine')).toBe(false)
    expect(passesPlace('United States', 'United States')).toBe(false)
    expect(passesPlace('the United States', 'United States')).toBe(false)
    expect(passesPlace('Lebanon', 'Israel')).toBe(false)    // another country's name
    expect(passesPlace('Middle East', null)).toBe(false)
    expect(passesPlace('Sahel', 'Mali')).toBe(false)
    expect(passesPlace('', 'Mali')).toBe(false)
    expect(passesPlace(null, 'Mali')).toBe(false)
  })
})
