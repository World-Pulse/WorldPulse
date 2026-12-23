import { describe, it, expect } from 'vitest'
import { liveShipIconId, liveShipPopupHtml, seaWayLabel, shipResting, shipRotation, type LiveShipProps } from '../map-ships-live'
import { MAP_ICON } from '../map-icons'

const ship = (o: Partial<LiveShipProps> = {}): LiveShipProps => ({
  mmsi: '353136000', name: 'EVER GIVEN', kind: 'tanker', sog: 12.34, cog: 87.5, heading: 88, nav: 0,
  dest: 'FUJAIRAH', area: 'Strait of Hormuz', seen: '2026-10-20T03:00:00.000Z', ...o,
})

describe('live ships on the map', () => {
  it('colours a ship by what it is (fishing boats their own since Dec 8, 2026)', () => {
    expect(liveShipIconId('tanker')).toBe(MAP_ICON.shipTanker.id)
    expect(liveShipIconId('cargo')).toBe(MAP_ICON.shipCargo.id)
    expect(liveShipIconId('fishing')).toBe(MAP_ICON.shipFishing.id)
    expect(liveShipIconId('other')).toBe(MAP_ICON.shipOther.id)
  })

  it('draws a resting ship as a dot in its colour: moored, at anchor or under half a knot (Dec 8, 2026)', () => {
    expect(shipResting(0.1, 0)).toBe(true)
    expect(shipResting(12, 5)).toBe(true)      // moored, by its own status
    expect(shipResting(null, 1)).toBe(true)    // at anchor
    expect(shipResting(8.5, 0)).toBe(false)
    expect(shipResting(null, null)).toBe(false) // nothing said: a hull, as before
    expect(liveShipIconId('tanker', true)).toBe(MAP_ICON.restTanker.id)
    expect(liveShipIconId('fishing', true)).toBe(MAP_ICON.restFishing.id)
    expect(MAP_ICON.restTanker.glyph).toBe('rest')
    expect(MAP_ICON.restTanker.color).toBe(MAP_ICON.shipTanker.color)
  })

  it('points the arrow at the heading, else the course, else north', () => {
    expect(shipRotation(88, 87.5)).toBe(88)
    expect(shipRotation(null, 87.5)).toBe(87.5)
    expect(shipRotation(null, null)).toBe(0)
  })

  it('says what the ship is, how it moves, where it goes and when it was heard', () => {
    const html = liveShipPopupHtml(ship(), Date.parse('2026-10-20T03:04:00Z'))
    for (const t of ['LIVE SHIP · TANKER', 'EVER GIVEN', '12.3 kn', 'course 88°', 'Under way', 'Bound for FUJAIRAH', 'Strait of Hormuz', 'heard 4 min ago', 'aisstream.io']) expect(html).toContain(t)
  })

  it('says the rough way by sea to the port its destination names, in nautical miles and kilometres (Dec 9, 2026)', () => {
    expect(seaWayLabel({ code: 'NLRTM', name: 'Rotterdam', km: 8659 })).toBe('about 4,680 nm (8,660 km) by sea to Rotterdam (NLRTM)')
    expect(seaWayLabel({ code: 'AEFJR', name: null, km: 159 })).toBe('about 90 nm (160 km) by sea to AEFJR')
    const html = liveShipPopupHtml(ship({ to: { code: 'AEFJR', name: 'Fujairah <x>', km: 159 } }), Date.parse('2026-10-20T03:04:00Z'))
    expect(html).toContain('Rough way there: about 90 nm (160 km) by sea to Fujairah &lt;x&gt; (AEFJR)')
    expect(liveShipPopupHtml(ship(), Date.parse('2026-10-20T03:04:00Z'))).not.toContain('Rough way')
  })

  it("leaves out a moored ship's course, and escapes what the ship sends", () => {
    const html = liveShipPopupHtml(ship({ sog: 0, nav: 5, name: '<b>X</b>', dest: null }), Date.parse('2026-10-20T03:00:20Z'))
    expect(html).toContain('Moored')
    expect(html).not.toContain('course')
    expect(html).not.toContain('<b>X</b>')
    expect(html).toContain('heard just now')
  })
})

// ── Ships worldwide (Dec 1, 2026) ─────────────────────────────────────────────
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SHIP_VIEW_FIELDS, shipScale, shipSize, shipsFromRows } from '../map-ships-live'

describe('ships worldwide on the map', () => {
  it('asks for the same fields the API sends', () => {
    const api = readFileSync(join(__dirname, '../../../../api/src/routes/maritime.ts'), 'utf8')
    const list = api.match(/SHIP_VIEW_FIELDS = (\[[^\]]+\])/)![1]!
    expect(JSON.parse(list.replace(/'/g, '"'))).toEqual([...SHIP_VIEW_FIELDS])
  })

  it('reads the rows by field name, skipping rows that are not ships', () => {
    const ships = shipsFromRows([...SHIP_VIEW_FIELDS], [
      ['244000000', 4, 51.9, 'tanker', 91, 90, 11.5, 0, 250, 'NORDIC X'],
      ['366000000', -74, 40.6, 'spaceship', null, null, null, null, null, null],
      ['12', 1, 1, 'cargo', null, null, null, null, null, null],
    ])
    expect(ships).toEqual([
      { mmsi: '244000000', lng: 4, lat: 51.9, kind: 'tanker', heading: 91, cog: 90, sog: 11.5, nav: 0, len: 250, name: 'NORDIC X' },
      { mmsi: '366000000', lng: -74, lat: 40.6, kind: 'other', heading: null, cog: null, sog: null, nav: null, len: null, name: null },
    ])
  })

  it('draws bigger ships bigger, and gives a ship its size, destination and ETA in its pop-up', () => {
    expect(shipScale(400)).toBeGreaterThan(shipScale(100))
    expect(shipScale(null)).toBeGreaterThan(shipScale(20))
    expect(shipSize({ len: 400, beam: 59, draught: 14.5 })).toBe('400 m × 59 m, draught 14.5 m')
    expect(shipSize({ len: null, beam: null, draught: null })).toBe('')
    const html = liveShipPopupHtml(ship({ eta: '12-03 14:30', len: 400, beam: 59, draught: 14.5, imo: 9811000 }), Date.parse('2026-10-20T03:04:00Z'))
    for (const t of ['Bound for FUJAIRAH, expected 12-03 14:30 UTC', '400 m × 59 m, draught 14.5 m', 'IMO 9811000']) expect(html).toContain(t)
  })
})
