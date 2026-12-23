/**
 * A ship's rough line by sea to the port it is bound for (Dec 9, 2026; lib/sea-route.ts): the destination as crews
 * type it read as a port, and the way by sea through the graph (lib/sea-routes-data.ts)
 */
import { describe, it, expect } from 'vitest'
import { destinationCodes, kmBetween, seaRoute } from '../lib/sea-route'

const near = (line: Array<[number, number]>, lat: number, lng: number, km: number) =>
  line.some(([x, y]) => kmBetween({ lat: y, lng: ((x + 540) % 360) - 180 }, { lat, lng }) <= km)

describe('a destination read as a port', () => {
  it('reads UN/LOCODEs however they are typed', () => {
    expect(destinationCodes('SGSIN')).toEqual(['SGSIN'])
    expect(destinationCodes('SG SIN')).toEqual(['SGSIN'])
    expect(destinationCodes('SGSIN PEBGA')).toEqual(['SGSIN'])
    expect(destinationCodes('ESALG>MAPTM')).toEqual(['MAPTM'])
    expect(destinationCodes('PA BLB')).toEqual(['PABLB'])
  })

  it('reads names, with the words around them left out', () => {
    expect(destinationCodes('ROTTERDAM')).toEqual(['NLRTM'])
    expect(destinationCodes('FUJAIRAH ANCH')).toEqual(['AEFJR'])
    expect(destinationCodes('Hamburg')).toEqual(['DEHAM'])
    expect(destinationCodes('BALBOA PANAMA')).toEqual(['PABLB'])
    expect(destinationCodes('ANTWERPEN')).toEqual(['BEANR'])
    expect(destinationCodes('PORT SAID')).toContain('EGPSD')
  })

  it("reads Singapore's anchorages, a code typed the other way round, and a canal as both its ends", () => {
    expect(destinationCodes('AEPB')).toEqual(['SGSIN'])
    expect(destinationCodes('SG PEBGA')).toEqual(['SGSIN'])
    expect(destinationCodes('CTB PA')).toEqual(['PACTB'])
    expect(destinationCodes('PANAMA CANAL')).toEqual(['PACTB', 'PABLB'])
  })

  it('reads "from - to" as its end, and gives none when the end is a port it does not know (Dec 9, 2026)', () => {
    expect(destinationCodes('US LAX - US OAK')).toEqual(['USOAK'])
    expect(destinationCodes('ROTTERDAM - HAMBURG')).toEqual(['DEHAM'])
    expect(destinationCodes('SINGAPORE TO ROTTERDAM')).toEqual(['NLRTM'])
    expect(destinationCodes('NLRTM-DEHAM')).toEqual(['DEHAM'])
    // the ship was at Singapore, bound for CN JIN: not Singapore
    expect(destinationCodes('SG SIN - CN JIN')).toEqual([])
    // a name's own dash, and a code's, are not from-to
    expect(destinationCodes('PORT-SAID')).toEqual(['EGPSD'])
    expect(destinationCodes('LE-HAVRE')).toEqual(['FRLEH'])
    expect(destinationCodes('CN-SHA')).toEqual(['CNSHA'])
  })

  it('names no port for orders, fishing or nothing', () => {
    for (const d of ['FOR ORDERS', 'TBA', 'FISHING', '', null, undefined, 'ZZ ZZZ', 'PACIFIC OCEAN', 'RED SEA', 'NORTH XYZ']) expect(destinationCodes(d)).toEqual([])
  })
})

describe('the line by sea', () => {
  it('from Bab el-Mandeb to Rotterdam: up the Red Sea, through Suez and the Mediterranean, past Gibraltar', () => {
    const r = seaRoute('ROTTERDAM', { lat: 12.6, lng: 43.3 })!
    expect(r.to.code).toBe('NLRTM')
    expect(r.line[0]).toEqual([43.3, 12.6])
    expect(r.line.at(-1)).toEqual([r.to.lng, r.to.lat])
    expect(near(r.line, 30.0, 32.55, 60)).toBe(true) // Suez
    expect(near(r.line, 35.95, -5.55, 60)).toBe(true) // Gibraltar
    expect(r.km).toBeGreaterThan(7_000)
    expect(r.km).toBeLessThan(11_000)
  })

  it('from Colón to Shanghai: through the Panama Canal and across the Pacific, not by Suez', () => {
    const r = seaRoute('CNSHA', { lat: 9.4, lng: -79.9 })!
    expect(near(r.line, 8.8, -79.5, 60)).toBe(true) // Balboa, the canal's Pacific end
    expect(r.line.some(([x]) => x < -150 || x > 150)).toBe(true)
    expect(near(r.line, 30.0, 32.55, 300)).toBe(false)
    // one line: no jump of half the world between two of its points
    for (let i = 1; i < r.line.length; i++) expect(Math.abs(r.line[i]![0] - r.line[i - 1]![0])).toBeLessThan(180)
  })

  it('from the Strait of Hormuz to Singapore round India, through the Strait of Malacca', () => {
    const r = seaRoute('SGSIN PEBGA', { lat: 26.5, lng: 56.3 })!
    expect(r.to.code).toBe('SGSIN')
    expect(near(r.line, 2.9, 100.95, 150)).toBe(true) // the Strait of Malacca
    expect(r.km).toBeLessThan(9_000)
  })

  it('a name several ports share is the one nearest by sea', () => {
    expect(seaRoute('MANZANILLO', { lat: 18.5, lng: -105.5 })!.to.code).toBe('MXZLO')
    expect(seaRoute('MANZANILLO', { lat: 19.8, lng: -77.6 })!.to.code).toBe('CUMZO')
  })

  it('bound for a canal: the end nearer by sea', () => {
    expect(seaRoute('PANAMA CANAL', { lat: 9.6, lng: -79.95 })!.to.code).toBe('PACTB')
    expect(seaRoute('PANAMA CANAL', { lat: 8.6, lng: -79.4 })!.to.code).toBe('PABLB')
  })

  it('close to its port: a straight line', () => {
    const r = seaRoute('ESALG', { lat: 36.05, lng: -5.4 })!
    expect(r.line).toHaveLength(2)
  })

  it('no line when the destination names no port', () => {
    expect(seaRoute('FOR ORDERS', { lat: 12.6, lng: 43.3 })).toBeNull()
    expect(seaRoute(null, { lat: 12.6, lng: 43.3 })).toBeNull()
  })
})

describe('a code Wikidata files on an airport or a railway station (Dec 9, 2026: CNSHA read "Shanghai Hongqiao International Airport")', () => {
  it('is the town the airport serves: its name, and its place on the map', () => {
    const at = { lat: 30.5, lng: 123.5 } // the East China Sea, off the Yangtze
    for (const [code, name, lat, lng] of [
      ['CNSHA', 'Shanghai', 31.23, 121.47], ['CNCAN', 'Guangzhou', 23.13, 113.26], ['CNTAO', 'Qingdao', 36.1, 120.4],
      ['CNTSN', 'Tianjin', 39.13, 117.2], ['CNXMN', 'Xiamen', 24.48, 118.08], ['CNNKG', 'Nanjing', 32.06, 118.78],
    ] as const) {
      const r = seaRoute(code, at)!
      expect(r.to.code).toBe(code)
      expect(r.to.name).toBe(name)
      expect(kmBetween(r.to, { lat, lng })).toBeLessThan(20)
    }
  })

  it('a station: its town, and its own name never read as a port', () => {
    expect(seaRoute('CNSHZ', { lat: 30.5, lng: 123.5 })!.to.name).toBe('Shanghai')
    expect(destinationCodes('SHANGHAI RAILWAY STATION')).not.toContain('CNSHZ') // read as Shanghai, the city
    expect(destinationCodes('NANJING')).toEqual(['CNNKG'])
  })
})
