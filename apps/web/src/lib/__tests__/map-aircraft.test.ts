import { describe, it, expect } from 'vitest'
import { aircraftPopupHtml, altitudeLabel, planeRotation } from '../map-aircraft'

describe('map aircraft', () => {
  it('turns the plane icon to its heading (the glyph points north-east)', () => {
    expect(planeRotation(45)).toBe(0)
    expect(planeRotation(0)).toBe(315)
    expect(planeRotation(180)).toBe(135)
    expect(planeRotation(null)).toBe(0)
  })
  it('altitudes read as flight levels up high', () => {
    expect(altitudeLabel(31000)).toBe('FL310 (31,000 ft)')
    expect(altitudeLabel(4500)).toBe('4,500 ft')
    expect(altitudeLabel('ground')).toBe('On the ground')
    expect(altitudeLabel(null)).toBe('')
  })
  it('the popup names it, says what it is, and escapes what it shows', () => {
    const html = aircraftPopupHtml({ hex: 'ae1234', callsign: 'RCH123', reg: '07-7180', type: 'C17', desc: '<b>C-17</b>', operator: 'USAF',
      alt: 31000, speed: 452, track: 93, squawk: '7700', emergency: 'Emergency', military: true }, '2026-10-19T17:40:00.000Z')
    expect(html).toContain('EMERGENCY · SQUAWK 7700')
    expect(html).toContain('RCH123')
    expect(html).toContain('&lt;b&gt;C-17&lt;/b&gt; · USAF')
    expect(html).toContain('FL310 (31,000 ft) · 452 kt · heading 93°')
    expect(html).toContain('17:40 UTC')
    expect(html).toContain('adsb.lol (ODbL)')
  })
})

// ── All planes, with what matters lit up (Dec 1, 2026) ─────────────────────────
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  MAX_ADVANCE_S, PLANE_VIEW_FIELDS, advance, climbLabel, greatCircle, placeNow, planeIcon, planeIconRotation, planesFromRows, routeLabel,
} from '../map-aircraft'
import { MAP_ICON } from '../map-icons'

describe('all planes on the map', () => {
  it('asks for the same fields the API sends', () => {
    const api = readFileSync(join(__dirname, '../../../../api/src/routes/aircraft.ts'), 'utf8')
    const list = api.match(/PLANE_VIEW_FIELDS = (\[[^\]]+\])/)![1]!
    expect(JSON.parse(list.replace(/'/g, '"'))).toEqual([...PLANE_VIEW_FIELDS])
  })

  it('reads the rows by field name, skipping rows without a place', () => {
    const planes = planesFromRows([...PLANE_VIEW_FIELDS], [
      ['ae1234', 8.6543, 50.1235, 31000, 93.2, 452, 2, 'C17', 'RCH123', null, 'Military transport', 3],
      ['3c6445', 11.78, 48.35, 'ground', null, 0, 0, 'A320', null, null, null, 0],
      ['bad', null, 1, 1, 1, 1, 0, null, null, null, null, 0],
    ])
    expect(planes).toHaveLength(2)
    expect(planes[0]).toMatchObject({ hex: 'ae1234', tier: 2, why: 'Military transport', alt: 31000, seen: 3 })
    expect(planes[1]).toMatchObject({ alt: 'ground', tier: 0 })
  })

  it('every plane is the airliner shape in the colour of what it is, turned to its track (Dec 8, 2026: no ringed discs)', () => {
    expect(planeIcon(3)).toBe(MAP_ICON.planeSos.id)
    expect(planeIcon(2)).toBe(MAP_ICON.planeMil.id)
    expect(planeIcon(1)).toBe(MAP_ICON.airliner.id)
    expect(planeIcon(0)).toBe(MAP_ICON.airliner.id)
    for (const icon of [MAP_ICON.planeSos, MAP_ICON.planeMil, MAP_ICON.airliner]) expect(icon.glyph).toBe('airliner')
    expect(planeIconRotation(2, 90)).toBe(90)   // the airliner shape points north, whatever the plane
    expect(planeIconRotation(0, 90)).toBe(90)
    expect(planeIconRotation(3, -90)).toBe(270)
    expect(planeIconRotation(0, null)).toBe(0)
  })

  it('carries a plane forward along its track, but not too far, and not one on the ground', () => {
    // 480 knots east for 60 seconds at the equator: 8 nautical miles, about 0.133°
    const [lng, lat] = advance(0, 10, 90, 480, 60)
    expect(lat).toBeCloseTo(0, 4)
    expect(lng).toBeCloseTo(10.1333, 3)
    expect(advance(0, 10, null, 480, 60)).toEqual([10, 0])
    const p = { hex: 'x', lng: 10, lat: 0, alt: 30000, track: 90, speed: 480, tier: 0 as const, type: null, callsign: null, vrate: null, why: null, seen: 10 }
    expect(placeNow(p, 0, 50_000)[0]).toBeCloseTo(10.1333, 3)       // 50 s since the read plus 10 s old
    expect(placeNow(p, 0, 3_600_000)[0]).toBeCloseTo(10 + (480 * MAX_ADVANCE_S) / 3600 / 60, 2)
    expect(placeNow({ ...p, alt: 'ground' }, 0, 60_000)).toEqual([10, 0])
    // across the date line
    expect(advance(0, 179.99, 90, 480, 60)[0]).toBeLessThan(-179)
  })

  it('says how it climbs and where it is going', () => {
    expect(climbLabel(1088)).toBe('climbing 1,100 ft/min')
    expect(climbLabel(-768)).toBe('descending 800 ft/min')
    expect(climbLabel(128)).toBe('')
    const LHR = { icao: 'EGLL', iata: 'LHR', name: 'London Heathrow', place: 'London', lat: 51.47, lng: -0.46 }
    const JFK = { icao: 'KJFK', iata: 'JFK', name: 'John F Kennedy International', place: 'New York', lat: 40.64, lng: -73.78 }
    expect(routeLabel(LHR, JFK)).toBe('London Heathrow (LHR) → John F Kennedy International (JFK)')
    expect(routeLabel(null, JFK)).toBe('')
    const html = aircraftPopupHtml({ hex: 'abc', callsign: 'BAW117', reg: null, type: 'B77W', desc: null, operator: null, alt: 36000, speed: 480,
      track: 270, squawk: null, emergency: null, military: false, tier: 1, vrate: -1100, route: routeLabel(LHR, JFK) }, null)
    expect(html).toContain('WIDE-BODY AIRCRAFT')
    expect(html).toContain('descending 1,100 ft/min')
    expect(html).toContain('London Heathrow (LHR) → John F Kennedy International (JFK)')
    expect(aircraftPopupHtml({ hex: 'a', callsign: 'X', reg: null, type: 'K35R', desc: null, operator: null, alt: 1, speed: 1, track: 1,
      squawk: null, emergency: null, military: true, tier: 2, why: 'Air-refuelling tanker' }, null)).toContain('AIR-REFUELLING TANKER')
  })

  it('draws a route along the great circle, across the date line without a jump', () => {
    const line = greatCircle({ lat: 35.55, lng: 139.78 }, { lat: 37.62, lng: -122.38 }, 32)   // Tokyo to San Francisco
    expect(line[0]).toEqual([139.78, 35.55])
    expect(line.at(-1)![0]).toBeCloseTo(237.62, 1)                                          // -122.38 + 360
    expect(Math.max(...line.map(p => p[1]))).toBeGreaterThan(45)                            // north over the Pacific
    for (let i = 1; i < line.length; i++) expect(Math.abs(line[i]![0] - line[i - 1]![0])).toBeLessThan(10)
  })
})
