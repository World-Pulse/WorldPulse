/**
 * The map's search box (Dec 9, 2026): what is compared, satellites from the layer's list, the API's planes and ships as
 * the box lists them, the order (planes first for a flight number), and waiting for a layer to have what was picked.
 */
import { describe, it, expect, vi } from 'vitest'
import { FIND_ZOOM, findEverything, findKey, findQuery, findSatellites, planeFound, shipFound } from '../map-find'
import { publishTraffic, whenTraffic } from '../traffic-store'

const sats = [
  { name: 'ISS DEB', norad: 49044 }, { name: 'ISS (ZARYA)', norad: 25544 }, { name: 'STARLINK-1007', norad: 44713 },
  { name: 'NOAA 19', norad: 33591 },
] as unknown as Parameters<typeof findSatellites>[0]

describe('what is compared', () => {
  it('capitals, letters and digits', () => {
    expect(findKey(' iss (zarya) ')).toBe('ISSZARYA')
    expect(findQuery('b')).toBeNull()
    expect(findQuery(' ba 117 ')).toBe('BA117')
  })
})

describe('satellites, from the Satellites layer', () => {
  it('by name or catalogue number, the closest names first', () => {
    expect(findSatellites(sats, 'iss').map(s => s.id)).toEqual(['25544', '49044'])
    expect(findSatellites(sats, '25544')[0]).toEqual({ kind: 'sat', id: '25544', name: 'ISS (ZARYA)', detail: 'Satellite 25544', at: null })
    expect(findSatellites(sats, 'noaa 19').map(s => s.name)).toEqual(['NOAA 19'])
    expect(findSatellites(sats, 'x')).toEqual([])
  })
})

describe("the API's planes and ships, as the box lists them", () => {
  it('a plane: its call sign, then type, operator, registration and height', () => {
    expect(planeFound({ hex: '406a93', callsign: 'BAW117', reg: 'G-XLEA', type: 'A388', operator: 'British Airways', lng: -30, lat: 55, alt: 36000 }))
      .toEqual({ kind: 'plane', id: '406a93', name: 'BAW117', detail: 'A388 · British Airways · G-XLEA · 36,000 ft', at: [-30, 55] })
    expect(planeFound({ hex: '406a93', callsign: null, reg: null, type: null, operator: null, lng: 1, lat: 2, alt: 'ground' }).name).toBe('406A93')
  })
  it('a ship: its name, kind, destination and IMO number; none without a place', () => {
    expect(shipFound({ mmsi: '219018271', name: 'MAERSK ESSEN', kind: 'cargo', lng: 3.9, lat: 51.9, dest: 'NLRTM', imo: 9456771 }))
      .toEqual({ kind: 'ship', id: '219018271', name: 'Maersk Essen', detail: 'Cargo · bound for NLRTM · IMO 9456771', at: [3.9, 51.9] })
    expect(shipFound({ mmsi: '1', name: null, kind: null, lng: null, lat: 1, dest: null, imo: null })).toBeNull()
  })
})

describe('findEverything', () => {
  const fake = (planes: unknown[], ships: unknown[], failShips = false) => vi.fn(async (url: string) => {
    if (url.includes('/aircraft/find')) return new Response(JSON.stringify({ planes }), { status: 200 })
    if (failShips) throw new Error('offline')
    return new Response(JSON.stringify({ ships }), { status: 200 })
  }) as unknown as typeof fetch
  const plane = { hex: '406a93', callsign: 'BAW117', reg: 'G-XLEA', type: 'A388', operator: null, lng: -30, lat: 55, alt: 36000 }
  const ship = { mmsi: '219018271', name: 'BAW SEA', kind: 'cargo', lng: 3.9, lat: 51.9, dest: null, imo: null }

  it('lists planes first for a flight number, ships first otherwise, satellites last', async () => {
    const f = fake([plane], [ship])
    expect((await findEverything('BAW117', { apiUrl: 'https://api', sats, fetchImpl: f })).map(x => x.kind)).toEqual(['plane', 'ship'])
    expect((await findEverything('baw sea', { apiUrl: 'https://api', sats, fetchImpl: f })).map(x => x.kind)).toEqual(['ship', 'plane'])
    expect(String((f as unknown as { mock: { calls: string[][] } }).mock.calls[0]![0])).toBe('https://api/api/v1/aircraft/find?q=BAW117')
    const iss = await findEverything('iss', { apiUrl: 'https://api', sats, fetchImpl: fake([], []) })
    expect(iss.map(x => x.name)).toEqual(['ISS (ZARYA)', 'ISS DEB'])
  })
  it('keeps what one list found when the other fails, and asks nothing for a word too short', async () => {
    expect((await findEverything('BAW117', { apiUrl: 'https://api', sats: null, fetchImpl: fake([plane], [], true) })).map(x => x.id)).toEqual(['406a93'])
    const f = fake([plane], [ship])
    expect(await findEverything('b', { apiUrl: 'https://api', sats: null, fetchImpl: f })).toEqual([])
    expect(f).not.toHaveBeenCalled()
  })
  it('flies closer for a ship than a plane, and stays far enough out for a satellite', () => {
    expect(FIND_ZOOM.ship).toBeGreaterThan(FIND_ZOOM.plane)
    expect(FIND_ZOOM.sat).toBeLessThan(FIND_ZOOM.plane)
  })
})

describe('waiting for a layer to have what was picked', () => {
  it('answers at once when it is there, when it comes, or no when time runs out', async () => {
    publishTraffic({ planes: [] })
    expect(await whenTraffic(() => true, 10)).toBe(true)
    const coming = whenTraffic(() => (globalThis as { __p?: boolean }).__p === true, 1_000)
    ;(globalThis as { __p?: boolean }).__p = true
    publishTraffic({ planes: [] })
    expect(await coming).toBe(true)
    expect(await whenTraffic(() => false, 20)).toBe(false)
    delete (globalThis as { __p?: boolean }).__p
  })
})
