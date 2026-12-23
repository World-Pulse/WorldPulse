import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { COUNTRY_PLACE_NAME, foldName, gatherCountryWide, isCountryWide, visualMiddle, type ShapeGeometry } from '../map-countrywide'

// Stories about a whole country, drawn as the country (Dec 8, 2026; the map accuracy kit's plan, item 1)

const WEB = join(__dirname, '..', '..', '..')
const COLLECTOR_NAMES = join(WEB, '..', 'scraper', 'src', 'pipeline', 'world-countries.ts')
const SHAPES = join(WEB, 'public', 'geo', 'ne_110m_admin_0_countries.v1.geojson')

/** The collector's names: KNOWN_COUNTRY_NAMES first, then MORE_COUNTRIES (countryNameOf's order) */
function collectorNames(): Record<string, string> {
  const src = readFileSync(COLLECTOR_NAMES, 'utf8')
  const out: Record<string, string> = {}
  const known = src.slice(src.indexOf('KNOWN_COUNTRY_NAMES'), src.indexOf('export function countryNameOf'))
  for (const m of known.matchAll(/\b([A-Z]{2}): '([^']+)'/g)) out[m[1]!] = m[2]!
  for (const m of src.matchAll(/\bc\('([A-Z]{2})',\s*'([^']+)'/g)) out[m[1]!] ??= m[2]!
  return out
}

function inside(x: number, y: number, geometry: ShapeGeometry): boolean {
  const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) as number[][][][]
  const inRing = (ring: number[][]) => {
    let c = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i] as [number, number]
      const [xj, yj] = ring[j] as [number, number]
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
    }
    return c
  }
  return polygons.some(poly => inRing(poly[0]!) && !poly.slice(1).some(inRing))
}

describe('which stories are about a whole country', () => {
  it('knows every country by the name the collector gives it', () => {
    const names = collectorNames()
    expect(Object.keys(names).length).toBeGreaterThan(200)
    expect(COUNTRY_PLACE_NAME).toEqual(names)
  })

  it("is a story whose place is its own country's name", () => {
    expect(isCountryWide({ location_name: 'United States', country_code: 'US' })).toBe(true)
    expect(isCountryWide({ location_name: 'united states', country_code: 'us' })).toBe(true)
    expect(isCountryWide({ location_name: 'Sao Tome and Principe', country_code: 'ST' })).toBe(true)
    expect(foldName('São Tomé and Príncipe')).toBe(foldName('Sao Tome and Principe'))
  })

  it('is not a story in a town, nor one whose country is another', () => {
    expect(isCountryWide({ location_name: 'Washington', country_code: 'US' })).toBe(false)
    expect(isCountryWide({ location_name: 'Washington D.C., USA', country_code: 'US' })).toBe(false)
    expect(isCountryWide({ location_name: 'China', country_code: 'US' })).toBe(false)
    expect(isCountryWide({ location_name: null, country_code: 'US' })).toBe(false)
    expect(isCountryWide({ location_name: 'Atlantis', country_code: 'ZZ' })).toBe(false)
  })

  it('gathers them by country, the most first, and leaves the rest as they were', () => {
    const stories = [
      { id: 'a', location_name: 'United States', country_code: 'US', lat: 38.9, lng: -77.04, severity: 'medium', status: 'verified' },
      { id: 'b', location_name: 'Washington', country_code: 'US', lat: 38.9, lng: -77.04, severity: 'low', status: 'pending' },
      { id: 'c', location_name: 'United States', country_code: 'US', lat: 38.9, lng: -77.04, severity: 'high', status: 'pending' },
      { id: 'd', location_name: 'Ukraine', country_code: 'UA', lat: 48.4, lng: 31.2, severity: 'critical', status: 'verified' },
      { id: 'e', location_name: 'Kyiv', country_code: 'UA', lat: 50.45, lng: 30.52, severity: 'high', status: 'verified' },
    ]
    const { wide, rest } = gatherCountryWide(stories)
    expect(rest.map(s => s.id)).toEqual(['b', 'e'])
    expect(wide).toEqual([
      { code: 'US', name: 'United States', count: 2, sev: 3, verified: 1, pin: [-77.04, 38.9] },
      { code: 'UA', name: 'Ukraine', count: 1, sev: 4, verified: 1, pin: [31.2, 48.4] },
    ])
  })
})

describe("a country's middle", () => {
  const shapes = JSON.parse(readFileSync(SHAPES, 'utf8')) as { features: Array<{ properties: Record<string, string>; geometry: ShapeGeometry }> }

  it('is on land in the country, for every country outline', () => {
    const off = shapes.features.filter(f => {
      const m = visualMiddle(f.geometry)
      return !m || !inside(m[0], m[1], f.geometry)
    }).map(f => f.properties.adm0_a3)
    expect(off).toEqual([])
  })

  it('is in the middle of the mainland, not the average of far-off islands', () => {
    const at = (a3: string) => visualMiddle(shapes.features.find(f => f.properties.adm0_a3 === a3)!.geometry)!
    const [usLng, usLat] = at('USA')
    expect(usLng).toBeGreaterThan(-104); expect(usLng).toBeLessThan(-90)   // the Great Plains, not Alaska's pull
    expect(usLat).toBeGreaterThan(35); expect(usLat).toBeLessThan(43)
    const [frLng, frLat] = at('FRA')
    expect(frLng).toBeGreaterThan(-1); expect(frLng).toBeLessThan(5)       // France, not French Guiana
    expect(frLat).toBeGreaterThan(44); expect(frLat).toBeLessThan(49)
  })

  it('is nothing for no shape', () => {
    expect(visualMiddle(null)).toBeNull()
  })
})

describe('the fixed table of country middles', () => {
  it('is what the outlines give today, for every country with an outline', async () => {
    const { COUNTRY_MIDDLE } = await import('../map-countrywide')
    const { countryCodeOf } = await import('../country-shapes')
    const shapes = JSON.parse(readFileSync(SHAPES, 'utf8')) as { features: Array<{ properties: Record<string, string>; geometry: ShapeGeometry }> }
    const want: Record<string, [number, number, number]> = {}
    for (const f of shapes.features) {
      const code = countryCodeOf(f.properties)
      if (!code || want[code]) continue
      const m = visualMiddle(f.geometry)
      if (m) want[code] = m
    }
    expect(COUNTRY_MIDDLE).toEqual(want)
  })
})

describe("where a country's marker goes", async () => {
  const { placeCountryWide, COUNTRY_MIDDLE, WIDE_SMALL, WIDE_ALL_ZOOM } = await import('../map-countrywide')
  // A flat stand-in for the map: 10 px a degree, lng → x, lat → -y
  const place = ([lng, lat]: [number, number]) => ({ x: lng * 10, y: -lat * 10 })
  const unplace = ({ x, y }: { x: number; y: number }) => [x / 10, -y / 10] as [number, number]
  const us = (count: number) => ({ code: 'US', name: 'United States', count, sev: 2, verified: 0, pin: [-77.04, 38.9] as [number, number] })
  const radius = () => 12
  const [usLng, usLat, usRoom] = COUNTRY_MIDDLE.US!

  it("sits at the country's middle when nothing is there", () => {
    const [p] = placeCountryWide([us(212)], 2, place, unplace, [], radius)
    expect(p).toMatchObject({ code: 'US', count: 212, inView: true, at: [usLng, usLat] })
  })

  it('steps aside from a story ring, but no farther than the country reaches', () => {
    const ring = { ...place([usLng, usLat]), r: 20 }
    const [p] = placeCountryWide([us(212)], 2, place, unplace, [ring], radius)
    const at = place(p!.at)
    expect(Math.hypot(at.x - ring.x, at.y - ring.y)).toBeGreaterThanOrEqual(20 + 12 + 2)
    expect(Math.hypot(p!.at[0] - usLng, p!.at[1] - usLat)).toBeLessThanOrEqual(usRoom)
  })

  it('stays put, under the stories, when its country has no room to step aside', () => {
    const tiny = { code: 'SG', name: 'Singapore', count: 9, sev: 2, verified: 0, pin: [103.82, 1.35] as [number, number] }
    const ring = { ...place(tiny.pin), r: 20 }
    const [p] = placeCountryWide([tiny], 2, place, unplace, [ring], radius)
    expect(p!.at).toEqual(tiny.pin)
  })

  it('joins the story group it sits on when its country has no room to step aside', () => {
    const tiny = { code: 'SG', name: 'Singapore', count: 9, sev: 4, verified: 2, pin: [103.82, 1.35] as [number, number] }
    const far = { ...place([0, 0]), r: 10, id: 0 }
    const under = { ...place(tiny.pin), r: 20, id: 1 }
    const [p] = placeCountryWide([tiny], 2, place, unplace, [far, under], radius)
    expect(p).toMatchObject({ code: 'SG', joinedTo: 1, inView: true })
  })

  it('leaves the small ones off the zoomed-out globe, and shows them closer in', () => {
    const few = { ...us(WIDE_SMALL - 1), code: 'BE', name: 'Belgium' }
    expect(placeCountryWide([few], WIDE_ALL_ZOOM - 0.5, place, unplace, [], radius)).toEqual([])
    expect(placeCountryWide([few], WIDE_ALL_ZOOM, place, unplace, [], radius)).toHaveLength(1)
  })

  it('keeps a marker that is off screen (or behind the globe) where it belongs, out of the count in view', () => {
    const [p] = placeCountryWide([us(50)], 2, () => null, unplace, [], radius)
    expect(p).toMatchObject({ inView: false, at: [usLng, usLat] })
  })

  it('places the bigger one first; a smaller one with no room stays on its pin, under it', () => {
    const a = { ...us(100), code: 'DE', name: 'Germany' }
    const b = { ...us(20), code: 'DE2', name: 'Elsewhere', pin: [COUNTRY_MIDDLE.DE![0], COUNTRY_MIDDLE.DE![1]] as [number, number] }
    const [first, second] = placeCountryWide([b, a], 2, place, unplace, [], radius)
    expect(first!.code).toBe('DE')
    expect(second!.code).toBe('DE2')
    // no outline for the made-up one, so no room: it stays on its pin (under the bigger one)
    expect(second!.at).toEqual(b.pin)
  })
})
