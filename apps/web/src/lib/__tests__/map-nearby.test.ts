/**
 * Click a dot (Nov 30, 2026; lib/map-nearby.ts): the verified stories near a dot, for its pop-up.
 */
import { describe, it, expect } from 'vitest'
import { distanceKm, distanceText, lngLatOf, nearbyHtml, nearbyRadiusKm, nearbyVerified, onTopic, overlayTopic, type NearbyPoint } from '../map-nearby'

const now = Date.now()
const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString()
const point = (id: string, lat: number, lng: number, extra: Partial<NearbyPoint> = {}): NearbyPoint => ({
  id, title: `Story ${id}`, lat, lng, status: 'verified', location_name: null, created_at: hoursAgo(1), ...extra,
})

// A tanker in the Strait of Hormuz
const HORMUZ = { lat: 26.57, lng: 56.25 }

describe('distanceKm', () => {
  it('measures along the Earth', () => {
    expect(distanceKm(51.5074, -0.1278, 48.8566, 2.3522)).toBeGreaterThan(340)   // London to Paris, about 344 km
    expect(distanceKm(51.5074, -0.1278, 48.8566, 2.3522)).toBeLessThan(348)
    expect(distanceKm(0, 179.9, 0, -179.9)).toBeLessThan(25)                      // across the date line
    expect(distanceKm(10, 10, 10, 10)).toBe(0)
  })
})

describe('nearbyRadiusKm', () => {
  it('reaches a region zoomed out and a city close in', () => {
    expect(nearbyRadiusKm(2)).toBe(300)
    expect(nearbyRadiusKm(5)).toBe(150)
    expect(nearbyRadiusKm(8)).toBe(75)
    expect(nearbyRadiusKm(Number.NaN)).toBe(300)
  })
})

describe('lngLatOf', () => {
  it("reads MapLibre's places and GeoJSON points", () => {
    expect(lngLatOf({ lng: 56.25, lat: 26.57 })).toEqual({ lng: 56.25, lat: 26.57 })
    expect(lngLatOf([56.25, 26.57])).toEqual({ lng: 56.25, lat: 26.57 })
    expect(lngLatOf(null)).toBeNull()
    expect(lngLatOf({ lng: 'x', lat: 1 })).toBeNull()
    expect(lngLatOf([10, 95])).toBeNull()
  })
})

describe('nearbyVerified', () => {
  const points = [
    point('far', 32.4, 53.7),                                                      // Iran's middle, ~650 km
    point('bandar', 27.18, 56.27, { location_name: 'Bandar Abbas', created_at: hoursAgo(3) }),   // ~70 km
    point('bandar-new', 27.19, 56.28, { location_name: 'Bandar Abbas', created_at: hoursAgo(1) }),
    point('pending', 26.6, 56.3, { status: 'pending' }),                           // not verified
    point('dubai', 25.2, 55.27),                                                   // ~180 km
    point('muscat', 23.6, 58.4),                                                   // ~390 km
  ]

  it("only verified stories within reach, nearest first and the newest first on the same town", () => {
    const found = nearbyVerified(points, HORMUZ.lng, HORMUZ.lat, 300)
    expect(found.map(f => f.point.id)).toEqual(['bandar-new', 'bandar', 'dubai'])
    expect(found[0]!.km).toBeGreaterThan(60)
    expect(found[0]!.km).toBeLessThan(80)
  })

  it('at most three, one per headline, and never the dot\'s own story', () => {
    const many = [
      ...Array.from({ length: 6 }, (_, i) => point(`n${i}`, 26.6 + i * 0.05, 56.3)),
      point('dup', 26.58, 56.26, { title: 'Story n0' }),
    ]
    const found = nearbyVerified(many, HORMUZ.lng, HORMUZ.lat, 300)
    expect(found).toHaveLength(3)
    expect(new Set(found.map(f => f.point.title)).size).toBe(3)
    expect(nearbyVerified(many, HORMUZ.lng, HORMUZ.lat, 300, 3, 'dup').some(f => f.point.id === 'dup')).toBe(false)
  })

  it("puts the stories on the dot's subject first: by a tanker, the tankers hit before the town's politics", () => {
    const shore = [
      point('politics', 27.18, 56.27, { title: 'Minister visits Bandar Abbas' }),                        // ~70 km
      point('tanker', 25.9, 56.9, { title: "Hürmüz Boğazı'nda 3 petrol tankeri mayına çarptı" }),        // ~100 km
      point('quake', 27.0, 56.0, { title: 'Sismo sacude el sur de Irán', category: 'disaster' }),
    ]
    expect(nearbyVerified(shore, HORMUZ.lng, HORMUZ.lat, 300, 3, undefined, 'sea').map(f => f.point.id)).toEqual(['tanker', 'quake', 'politics'])
    // a quake's dot: by category when the words are in another language
    expect(nearbyVerified(shore, HORMUZ.lng, HORMUZ.lat, 300, 1, undefined, 'hazard').map(f => f.point.id)).toEqual(['quake'])
    // no subject: the nearest
    expect(nearbyVerified(shore, HORMUZ.lng, HORMUZ.lat, 300).map(f => f.point.id)[0]).toBe('quake')
    expect(overlayTopic('ports')).toBe('sea')
    expect(overlayTopic('storms')).toBe('hazard')
    expect(overlayTopic('protests')).toBeUndefined()
    expect(onTopic({ title: 'Houthis say they struck Jeddah port' }, 'sea')).toBe(true)
    expect(onTopic({ title: 'GPS jamming over the Baltic' }, 'signal')).toBe(true)
    expect(onTopic({ title: 'Election results' }, undefined)).toBe(false)
  })

  it('finds nothing out at sea', () => {
    expect(nearbyVerified(points, -30, 35, 300)).toEqual([])
  })
})

describe('distanceText', () => {
  it('rounds to what a reader needs', () => {
    expect(distanceText(2)).toBe('under 5 km')
    expect(distanceText(71)).toBe('70 km')
    expect(distanceText(186)).toBe('190 km')
    expect(distanceText(1234)).toBe('1,230 km')
  })
})

describe('nearbyHtml', () => {
  it('links each story, with its place, distance and age, its words escaped', () => {
    const html = nearbyHtml(
      [{ point: point('a/1', 27.18, 56.27, { title: 'Tanker <seized> & "held"', location_name: 'Bandar Abbas', created_at: hoursAgo(3) }), km: 69 }],
      { radiusKm: 300, windowLabel: 'last 24 hours' },
    )
    expect(html).toContain('VERIFIED NEAR HERE')
    expect(html).toContain('href="/signals/a%2F1"')
    expect(html).toContain('data-nearby="1"')
    expect(html).toContain('Tanker &lt;seized&gt; &amp; &quot;held&quot;')
    expect(html).toContain('Bandar Abbas · 70 km · 3h ago')
    expect(html).not.toContain('<seized>')
  })

  it('says so when there are none within reach in the time window', () => {
    const html = nearbyHtml([], { radiusKm: 150, windowLabel: 'last 24 hours' })
    expect(html).toContain('data-nearby="none"')
    expect(html).toContain('No verified stories within 150 km in the last 24 hours.')
  })

  it('opens the story on WorldPulse in a new tab from an embedded map', () => {
    const html = nearbyHtml([{ point: point('b2', 0, 0), km: 10 }], { radiusKm: 300, windowLabel: 'last 24 hours', embedOrigin: 'https://world-pulse.io' })
    expect(html).toContain('href="https://world-pulse.io/signals/b2?utm_source=embed&amp;utm_campaign=map" target="_blank" rel="noopener"')
  })

  it('shortens a long headline', () => {
    const html = nearbyHtml([{ point: point('c', 0, 0, { title: 'x'.repeat(200) }), km: 10 }], { radiusKm: 300, windowLabel: 'last 7 days' })
    expect(html).toContain(`${'x'.repeat(89)}…`)
  })
})
