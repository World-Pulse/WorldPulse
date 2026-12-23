/**
 * Satellites in 3D (Dec 1, 2026): each at its real height, and the picked one's next orbit, from real element sets of
 * Oct 21 (CelesTrak, the same as map-satellites.test.ts). The ISS goes round in about 92 minutes, 400-420 km up; a
 * GPS satellite in about 12 hours, about 20,200 km up. An orbit crossing the date line is split exactly there, so no
 * piece of it is drawn the long way round the world.
 */
import { describe, it, expect } from 'vitest'
import * as satellite from 'satellite.js'
import { prepareWith, satellitesNow, orbitAhead, orbitMinutes } from '../map-satellites'

const ISS = {
  name: 'ISS (ZARYA)', norad: 25544, group: 'stations',
  tle1: '1 25544U 98067A   26294.04791053  .00009575  00000+0  18188-3 0  9996',
  tle2: '2 25544  51.6327  37.2623 0006759 289.5321  70.4938 15.48967427591263',
}
const GPS = {
  name: 'GPS BIIR-5  (PRN 22)', norad: 26407, group: 'gnss',
  tle1: '1 26407U 00040A   26294.05710803 -.00000015  00000+0  00000+0 0  9995',
  tle2: '2 26407  54.8302 210.1681 0116263 304.6186 141.5204  2.00558710192477',
}
const prepared = prepareWith(satellite, { satellites: [ISS, GPS] })
const at = new Date('2026-10-21T12:00:00Z')

describe('satellites in 3D', () => {
  it('places each at its height', () => {
    const now = satellitesNow(prepared, at)
    expect(now.map(s => s.norad)).toEqual([25544, 26407])
    const [iss, gps] = now
    expect(iss!.km).toBeGreaterThan(380)
    expect(iss!.km).toBeLessThan(440)
    expect(Math.abs(iss!.lat)).toBeLessThanOrEqual(52)
    expect(gps!.km).toBeGreaterThan(19_500)
    expect(gps!.km).toBeLessThan(21_000)
    expect(iss!.group).toBe('stations')
  })

  it('knows how long each takes to go round', () => {
    const [iss, gps] = prepared.sats
    expect(orbitMinutes(Number(iss!.satrec.no))).toBeGreaterThan(90)
    expect(orbitMinutes(Number(iss!.satrec.no))).toBeLessThan(94)
    expect(orbitMinutes(Number(gps!.satrec.no))).toBeGreaterThan(715)
    expect(orbitMinutes(Number(gps!.satrec.no))).toBeLessThan(725)
    expect(orbitMinutes(0)).toBeNull()
    expect(orbitMinutes(Number.NaN)).toBeNull()
  })

  it("draws the picked one's next orbit at its height, starting where it is now", () => {
    const pieces = orbitAhead(prepared, 25544, at)
    const points = pieces.flat()
    expect(points.length).toBeGreaterThanOrEqual(121)
    for (const [lng, lat, up] of points) {
      expect(Math.abs(lng)).toBeLessThanOrEqual(180)
      // (a map's latitude runs a little past the orbit's 51.6° tilt: the Earth is not quite round)
      expect(Math.abs(lat)).toBeLessThanOrEqual(52)
      expect(up).toBeGreaterThan(380_000)
      expect(up).toBeLessThan(440_000)
    }
    const [here] = satellitesNow(prepared, at)
    expect(pieces[0]![0]![0]).toBeCloseTo(here!.lng, 6)
    expect(pieces[0]![0]![1]).toBeCloseTo(here!.lat, 6)
  })

  it('splits an orbit exactly at the date line, the two pieces meeting there', () => {
    // most of the ISS's orbits cross the date line (each goes 337° round the map): the first one from a few starts
    const starts = Array.from({ length: 12 }, (_, k) => new Date(at.getTime() + k * 10 * 60_000))
    const pieces = starts.map(t => orbitAhead(prepared, 25544, t)).find(p => p.length >= 2) ?? []
    expect(pieces.length).toBeGreaterThanOrEqual(2)
    for (const piece of pieces) {
      for (let i = 1; i < piece.length; i++) expect(Math.abs(piece[i]![0] - piece[i - 1]![0])).toBeLessThan(180)
    }
    for (let i = 1; i < pieces.length; i++) {
      const end = pieces[i - 1]!.at(-1)!, start = pieces[i]![0]!
      expect(Math.abs(end[0])).toBe(180)
      expect(start[0]).toBe(-end[0])
      expect(start[1]).toBe(end[1])
      expect(start[2]).toBe(end[2])
    }
  })

  it('has no orbit for a satellite it does not know', () => {
    expect(orbitAhead(prepared, 1, at)).toEqual([])
  })
})
