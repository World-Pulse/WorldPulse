/**
 * The map's planes and ships as features (Dec 1, 2026; useLivePlanes, useLiveShips)
 */
import { describe, it, expect } from 'vitest'
import { GROUND_ZOOM, pickFeatures, planeFeatures } from '../useLivePlanes'
import { shipFeatures, shipPickFeatures } from '../useLiveShips'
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

describe('the picked plane drawn: its trail, and its route through it (Dec 9, 2026)', () => {
  const JFK = { icao: 'KJFK', iata: 'JFK', name: 'John F Kennedy International Airport', place: 'New York', lat: 40.6398, lng: -73.7789 }
  const TLV = { icao: 'LLBG', iata: 'TLV', name: 'Ben Gurion International Airport', place: 'Tel Aviv', lat: 32.0114, lng: 34.8867 }
  // ELY010 over Ireland, about 300 km north of the great circle from JFK to Tel Aviv (which crosses 9.9°W at 50.9°N)
  const now: [number, number] = [-7.844, 53.373]
  const trail: Array<[number, number, number | null, number]> = [[-9.937, 53.7536, 36975, 1765323480]]

  it('draws the route as two legs that meet at the plane, wherever it is off the great circle', () => {
    const f = pickFeatures({ trail, route: { plausible: true, from: JFK, to: TLV } }, now)
    const flown = f.find(x => x.properties.kind === 'route' && 'leg' in x.properties && x.properties.leg === 'flown')!
    const ahead = f.find(x => x.properties.kind === 'route' && 'leg' in x.properties && x.properties.leg === 'ahead')!
    const line = (x: typeof flown) => x.geometry.coordinates as Array<[number, number]>
    expect(line(flown)[0]![0]).toBeCloseTo(JFK.lng, 3)
    expect(line(flown)[0]![1]).toBeCloseTo(JFK.lat, 3)
    expect(line(flown).at(-1)![0]).toBeCloseTo(now[0], 2)
    expect(line(flown).at(-1)![1]).toBeCloseTo(now[1], 2)
    expect(line(ahead)[0]![0]).toBeCloseTo(now[0], 2)
    expect(line(ahead)[0]![1]).toBeCloseTo(now[1], 2)
    expect(line(ahead).at(-1)![0]).toBeCloseTo(TLV.lng, 2)
    expect(line(ahead).at(-1)![1]).toBeCloseTo(TLV.lat, 2)
    // each airport marked with its code
    expect(f.filter(x => x.properties.kind === 'airport').map(x => ('label' in x.properties ? x.properties.label : ''))).toEqual(['JFK', 'TLV'])
  })

  it('draws the trail up to where the plane is now', () => {
    const t = pickFeatures({ trail, route: null }, now).find(x => x.properties.kind === 'trail')!
    expect(t.geometry.coordinates).toEqual([[-9.937, 53.7536], now])
  })

  it('no route drawn when the route is not plausible, and no trail when there is none', () => {
    expect(pickFeatures({ trail, route: { plausible: false, from: JFK, to: TLV } }, now).map(x => x.properties.kind)).toEqual(['trail'])
    expect(pickFeatures({ trail: [], route: null }, now)).toEqual([])
  })

  it("an airport without a three-letter code is marked with its four-letter one", () => {
    const f = pickFeatures({ trail: [], route: { plausible: true, from: { ...JFK, iata: null }, to: TLV } }, now)
    expect(f.filter(x => x.properties.kind === 'airport').map(x => ('label' in x.properties ? x.properties.label : ''))).toEqual(['KJFK', 'TLV'])
  })
})

describe('ships as features', () => {
  it('an arrow by kind, turned to the heading and sized by length', () => {
    const [f] = shipFeatures([{ mmsi: '244000000', lng: 4, lat: 51.9, kind: 'tanker', heading: null, cog: 90, sog: 11.5, nav: 0, len: 300, name: 'X' }])
    expect(f!.properties).toMatchObject({ mmsi: '244000000', icon: MAP_ICON.shipTanker.id, rotate: 90, scale: 1.2 })
  })
})

describe("the picked ship's rough line by sea to its port (Dec 9, 2026)", () => {
  const route = {
    to: { code: 'NLRTM', name: 'Rotterdam', lat: 51.885, lng: 4.287 }, km: 8659,
    line: [[43.3, 12.6], [43.35, 12.62], [41.2, 16.0], [4.287, 51.885]] as Array<[number, number]>,
  }

  it('draws the line from where the ship is now, and marks the port with its name', () => {
    const [line, port] = shipPickFeatures(route, [43.31, 12.61])
    expect(line!.geometry.coordinates[0]).toEqual([43.31, 12.61])
    expect(line!.geometry.coordinates.slice(1)).toEqual(route.line.slice(1))
    expect(port!.properties).toEqual({ kind: 'port', label: 'Rotterdam' })
    expect(port!.geometry.coordinates).toEqual([4.287, 51.885])
  })

  it('marks a port without a name with its code, and keeps a line across the date line one piece', () => {
    const across = { to: { code: 'USLAX', name: null, lat: 33.7, lng: -118.3 }, km: 9000, line: [[179.5, 40], [181.2, 41], [241.7, 33.7]] as Array<[number, number]> }
    const [line, port] = shipPickFeatures(across, [-179.9, 40.1])
    expect(line!.geometry.coordinates[0]).toEqual([180.1, 40.1])
    expect(port!.properties.label).toBe('USLAX')
  })
})
