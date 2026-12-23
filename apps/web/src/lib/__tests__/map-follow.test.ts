/**
 * Follow a plane, ship or satellite (Dec 1, 2026): the Follow button in a pop-up says what to follow, safely written
 * whatever the name holds; a click anywhere on the button (or inside it) is read back; the map keeps the followed
 * thing in the middle from where the map has it now (a plane moved on along its track, a satellite worked out from
 * its orbit).
 */
import { describe, it, expect, beforeEach } from 'vitest'
import * as satellite from 'satellite.js'
import { followButtonHtml, followOf, FOLLOW_LOST_S, FOLLOW_MIN_ZOOM, planeFacts, routeNote, satFacts, shipFacts } from '../map-follow'
import { prepareWith } from '../map-satellites'
import { publishTraffic, traffic } from '../traffic-store'
import { followedAt, followFacts } from '@/components/map/useFollow'

/** A stand-in for the button the browser would make from the html (attributes read back unescaped) */
function button(html: string) {
  const attrs: Record<string, string> = {}
  for (const m of html.matchAll(/data-follow-(kind|id|name)="([^"]*)"/g)) {
    attrs[`data-follow-${m[1]}`] = m[2]!.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  }
  const el = { getAttribute: (k: string) => attrs[k] ?? null, closest: (sel: string) => (sel === '[data-follow-kind]' ? el : null) }
  return el as unknown as Element
}

describe('the Follow button', () => {
  it('says what to follow, the name written safely', () => {
    const html = followButtonHtml('plane', '4ca7b5', 'RYR <b>"88"</b>')
    expect(html).toContain('data-follow-kind="plane"')
    expect(html).toContain('data-follow-id="4ca7b5"')
    expect(html).not.toContain('<b>')
    expect(followOf(button(html))).toEqual({ kind: 'plane', id: '4ca7b5', name: 'RYR <b>"88"</b>' })
  })

  it('reads a click inside the button, and nothing from elsewhere', () => {
    const inside = { closest: () => button(followButtonHtml('sat', '25544', 'ISS (ZARYA)')) } as unknown as Element
    expect(followOf(inside)).toEqual({ kind: 'sat', id: '25544', name: 'ISS (ZARYA)' })
    expect(followOf({ closest: () => null } as unknown as Element)).toBeNull()
    expect(followOf(null)).toBeNull()
  })

  it('gives up on something gone for a while, not at once', () => {
    expect(FOLLOW_LOST_S).toBeGreaterThanOrEqual(10)
  })
})

describe('where the followed thing is now', () => {
  beforeEach(() => { publishTraffic({ planes: [], ships: [], sats: null, readAt: 0, follow: null }) })

  it('a plane: moved on along its track since it was read', () => {
    const readAt = Date.parse('2026-12-02T12:00:00Z')
    publishTraffic({
      readAt,
      planes: [{ hex: 'abc123', lng: 0, lat: 0, alt: 35000, track: 90, speed: 480, tier: 0, type: 'A320', callsign: 'TEST1', vrate: 0, why: null, seen: 0 }] as never,
    })
    const at = followedAt({ kind: 'plane', id: 'abc123', name: 'TEST1' }, readAt + 60_000)!
    expect(at[1]).toBeCloseTo(0, 3)
    // 480 knots for a minute, due east: about 14.8 km, 0.133° at the equator
    expect(at[0]).toBeGreaterThan(0.12)
    expect(at[0]).toBeLessThan(0.15)
    expect(followedAt({ kind: 'plane', id: 'ffffff', name: 'x' }, readAt)).toBeNull()
  })

  it('a ship: where it was last reported', () => {
    publishTraffic({ ships: [{ mmsi: '235000001', lng: 1.5, lat: 51.1, kind: 'cargo', heading: 40, cog: 40, sog: 12, nav: 0, len: 200, name: 'NORTH STAR' }] as never })
    expect(followedAt({ kind: 'ship', id: '235000001', name: 'NORTH STAR' })).toEqual([1.5, 51.1])
  })

  it('a satellite: worked out from its orbit, and nothing with the layer off', () => {
    const ISS = {
      name: 'ISS (ZARYA)', norad: 25544, group: 'stations',
      tle1: '1 25544U 98067A   26294.04791053  .00009575  00000+0  18188-3 0  9996',
      tle2: '2 25544  51.6327  37.2623 0006759 289.5321  70.4938 15.48967427591263',
    }
    const f = { kind: 'sat' as const, id: '25544', name: 'ISS (ZARYA)' }
    const when = Date.parse('2026-10-21T12:00:00Z')
    expect(followedAt(f, when)).toBeNull()
    publishTraffic({ sats: prepareWith(satellite, { satellites: [ISS] }) })
    const a = followedAt(f, when)!, b = followedAt(f, when + 1_000)!
    expect(Math.abs(a[1])).toBeLessThanOrEqual(52)
    // about 7.7 km a second along its orbit: a little under 0.1° of the globe
    const moved = Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1])
    expect(moved).toBeGreaterThan(0.04)
    expect(moved).toBeLessThan(0.1)
    expect(traffic.follow).toBeNull()
  })
})


describe('following made plain (Dec 9, 2026)', () => {
  it("says a plane's route by its cities and codes, its height and speed", () => {
    expect(routeNote({ name: 'London Heathrow Airport', place: 'London', iata: 'LHR' }, { name: 'John F Kennedy International Airport', place: 'New York', iata: 'JFK' }))
      .toBe('London (LHR) → New York (JFK)')
    expect(routeNote({ name: 'Alpha Field', icao: 'EG03' }, { name: 'Beta', place: null, iata: null, icao: null })).toBe('Alpha Field (EG03) → Beta')
    expect(routeNote(null, { name: 'X' })).toBeNull()
    expect(planeFacts({ alt: 36000, speed: 470 })).toEqual(['36,000 ft', '470 kt'])
    expect(planeFacts({ alt: 'ground', speed: 12 })).toEqual(['on the ground'])
    expect(shipFacts({ sog: 12.4 })).toEqual(['12 kn'])
    expect(shipFacts({ sog: 7.25 })).toEqual(['7.3 kn'])
    expect(shipFacts({ sog: 0.1 })).toEqual(['at rest'])
    expect(satFacts(417.6)).toEqual(['418 km up'])
    expect(satFacts(null)).toEqual([])
  })

  it("the pill: the note its pop-up left, for it only, then what the map's list says", () => {
    publishTraffic({
      planes: [{ hex: '406a93', lng: -30, lat: 55, alt: 36000, track: 270, speed: 470, tier: 1, type: 'A388', callsign: 'BAW117', vrate: 0, why: null, seen: 0 }],
      readAt: Date.now(), noteOf: '406a93', note: 'London (LHR) → New York (JFK)',
    })
    expect(followFacts({ kind: 'plane', id: '406a93', name: 'BAW117' })).toEqual(['London (LHR) → New York (JFK)', '36,000 ft', '470 kt'])
    publishTraffic({ noteOf: 'other', note: 'bound for ROTTERDAM' })
    expect(followFacts({ kind: 'plane', id: '406a93', name: 'BAW117' })).toEqual(['36,000 ft', '470 kt'])
    expect(followFacts({ kind: 'ship', id: '1', name: 'X' })).toEqual([])
  })

  it('zooms in to a plane, closer to a ship, and keeps a satellite far out', () => {
    expect(FOLLOW_MIN_ZOOM.ship).toBeGreaterThan(FOLLOW_MIN_ZOOM.plane)
    expect(FOLLOW_MIN_ZOOM.sat).toBeLessThan(FOLLOW_MIN_ZOOM.plane)
  })
})
