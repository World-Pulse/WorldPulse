/**
 * The World Map's newer layers (Oct 21, 2026): each API answer becomes points
 * and a safe popup, and OverlayLayers keeps MapLibre in step with the switches.
 * The answers are shaped like the live API's of Oct 21.
 */
import { describe, it, expect, vi } from 'vitest'
import { OVERLAYS, OVERLAY_KEYS, isOverlayKey, pointAt } from '../map-overlays'
import { people } from '../displaced'
import { OverlayLayers } from '@/components/map/OverlayLayers'

describe('pointAt', () => {
  it('takes real coordinates, as [lng, lat]', () => {
    expect(pointAt(9.07, 7.49)).toEqual([7.49, 9.07])
    expect(pointAt('41.33', '19.82')).toEqual([19.82, 41.33])
  })
  it('refuses 0,0, out-of-range and missing values', () => {
    expect(pointAt(0, 0)).toBeNull()
    expect(pointAt(91, 10)).toBeNull()
    expect(pointAt(10, 181)).toBeNull()
    expect(pointAt(null, 10)).toBeNull()
    expect(pointAt('', 10)).toBeNull()
  })
})

describe('the news layers (protests, outbreaks, displacement)', () => {
  const answer = {
    success: true, topic: 'outbreaks', hours: 72, type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [7.4951, 9.0579] },
        properties: { id: 'abc-1', title: 'Nigeria confirms first Ebola case as outbreak spreads', place: 'Abuja, Nigeria', severity: 'high', created_at: '2026-10-21T09:00:00.000Z' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { id: 'x', title: 'Null Island' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [10, 10] }, properties: { id: 'y' } },
    ],
  }

  it('keeps reports with a title and a place', () => {
    const f = OVERLAYS.outbreaks.toFeatures(answer)
    expect(f).toHaveLength(1)
    expect(f[0].geometry.coordinates).toEqual([7.4951, 9.0579])
    expect(f[0].properties).toMatchObject({ id: 'abc-1', place: 'Abuja, Nigeria', severity: 'high' })
  })

  it('reads nothing from an answer of another shape', () => {
    expect(OVERLAYS.protests.toFeatures(null)).toEqual([])
    expect(OVERLAYS.protests.toFeatures({ features: 'no' })).toEqual([])
  })

  it('popup: the layer, the severity, the headline and a link to the story, escaped', () => {
    const html = OVERLAYS.protests.popup({ id: 'a b', title: '<img src=x onerror=alert(1)> Riots in Milan', place: 'Milan, Italy', severity: 'critical', at: new Date().toISOString() })
    expect(html).toContain('PROTESTS &amp; UNREST')
    expect(html).toContain('CRITICAL')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img src=x')
    expect(html).toContain('href="/signals/a%20b"')
    expect(html).toContain('Milan, Italy')
  })

  it('point at the topics route, each with its window', () => {
    expect(OVERLAYS.protests.path).toBe('/api/v1/map/topics/protests')
    expect(OVERLAYS.displacement.description).toContain('72 h')
  })
})

describe('internet outages', () => {
  const answer = { success: true, data: { count: 1, hours: 24, events: [{
    id: 'ce679d68', title: 'Internet outage in North Korea, detected by IODA',
    summary: 'IODA, Georgia Tech’s internet outage monitor, detected an internet outage in North Korea from 07:50 UTC on Oct 21.',
    severity: 'medium', location_name: 'North Korea', country_code: 'KP', lat: 39.0392, lng: 125.7625,
    published_at: '2026-10-21T07:50:00.000Z', source_url: 'https://ioda.inetintel.cc.gatech.edu/country/KP',
  }] } }

  it('one point per outage, where IODA puts the country', () => {
    const f = OVERLAYS.outages.toFeatures(answer)
    expect(f).toHaveLength(1)
    expect(f[0].geometry.coordinates).toEqual([125.7625, 39.0392])
  })

  it('popup links the story and IODA, and only http(s) links', () => {
    const p = OVERLAYS.outages.toFeatures(answer)[0].properties
    const html = OVERLAYS.outages.popup(p)
    expect(html).toContain('INTERNET OUTAGE')
    expect(html).toContain('href="/signals/ce679d68"')
    expect(html).toContain('href="https://ioda.inetintel.cc.gatech.edu/country/KP"')
    const bad = OVERLAYS.outages.popup({ ...p, source: 'javascript:alert(1)' })
    expect(bad).not.toContain('javascript:')
  })
})

describe('undersea cable landings', () => {
  const answer = { success: true, total_countries: 1, total_landing_points: 2, data: [{
    country: 'United States', country_code: 'US', points: [
      { name: 'Virginia Beach', lat: 36.85, lng: -75.98, cables: ['MAREA', 'Dunant', 'Jupiter'] },
      { name: 'Lynn', lat: 42.47, lng: -70.95, cables: ['Amitié'] },
    ],
  }] }

  it('one point per landing, with its cables', () => {
    const f = OVERLAYS['cable-landings'].toFeatures(answer)
    expect(f).toHaveLength(2)
    expect(f[0].properties).toMatchObject({ name: 'Virginia Beach', country: 'United States', cables: 'MAREA · Dunant · Jupiter', cableCount: 3 })
  })

  it('popup counts the cables', () => {
    const [many, one] = OVERLAYS['cable-landings'].toFeatures(answer)
    expect(OVERLAYS['cable-landings'].popup(many.properties)).toContain('3 cables: MAREA · Dunant · Jupiter')
    expect(OVERLAYS['cable-landings'].popup(one.properties)).toContain('Cable: Amitié')
  })
})

describe('AI data centers', () => {
  const answer = { success: true, total: 1, filtered: 1, data: [{
    id: 'ms-phoenix-az', name: 'Microsoft Phoenix Campus', operator: 'Microsoft', country: 'United States', country_code: 'US',
    city: 'Phoenix, AZ', lat: 33.4484, lng: -112.074, capacity_mw: 500, status: 'operational', gpu_type: 'NVIDIA H100',
  }] }

  it('a point per site, with what the popup shows', () => {
    const f = OVERLAYS['ai-dc'].toFeatures(answer)
    expect(f).toHaveLength(1)
    const html = OVERLAYS['ai-dc'].popup(f[0].properties)
    expect(html).toContain('Microsoft Phoenix Campus')
    expect(html).toContain('Phoenix, AZ, United States')
    expect(html).toContain('Microsoft · 500 MW · operational · NVIDIA H100')
  })
})

describe('the keys', () => {
  it('every layer has a definition and a colour of its own', () => {
    expect(OVERLAY_KEYS.every(k => OVERLAYS[k].key === k)).toBe(true)
    expect(new Set(OVERLAY_KEYS.map(k => OVERLAYS[k].color)).size).toBe(OVERLAY_KEYS.length)
    expect(isOverlayKey('outages')).toBe(true)
    expect(isOverlayKey('wind')).toBe(false)
  })
})

/** A stand-in for MapLibre: sources, layers and handlers */
function fakeMap() {
  const sources = new Map<string, { data: unknown; setData: (d: unknown) => void }>()
  const layers = new Map<string, unknown>()
  const handlers: Array<[string, string]> = []
  const map = {
    style: { _loaded: true },
    getSource: (id: string) => sources.get(id),
    addSource: (id: string, def: { data: unknown }) => {
      const src = { data: def.data, setData(d: unknown) { src.data = d } }
      sources.set(id, src)
    },
    removeSource: (id: string) => { sources.delete(id) },
    getLayer: (id: string) => layers.get(id),
    addLayer: (def: { id: string }) => { layers.set(def.id, def) },
    removeLayer: (id: string) => { layers.delete(id) },
    on: (type: string, id: string) => { handlers.push([type, id]) },
    off: (type: string, id: string) => {
      const i = handlers.findIndex(([t, l]) => t === type && l === id)
      if (i >= 0) handlers.splice(i, 1)
    },
    getCanvas: () => ({ style: {} }),
  }
  return { map, sources, layers, handlers }
}

const json = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response)
const outageAnswer = { data: { events: [{ id: 'o1', title: 'Internet outage in Iraq', lat: 33.3, lng: 44.4, published_at: '2026-10-21T10:00:00Z' }] } }

describe('OverlayLayers', () => {
  it('draws a layer when switched on, and takes it all away when switched off', async () => {
    const { map, sources, layers, handlers } = fakeMap()
    const counts: Array<[string, number | null]> = []
    const layer = new OverlayLayers(map, {
      apiUrl: 'https://api.test', popup: vi.fn(), loading: vi.fn(), count: (k, n) => counts.push([k, n]),
      fetchImpl: vi.fn(() => json(outageAnswer)) as unknown as typeof fetch,
    })
    layer.set('outages', true)
    await vi.waitFor(() => expect(layers.has('wp-overlay-outages-dots')).toBe(true))
    expect(counts.at(-1)).toEqual(['outages', 1])
    expect(handlers.filter(([, id]) => id === 'wp-overlay-outages-dots').map(([t]) => t).sort()).toEqual(['click', 'mouseenter', 'mouseleave'])
    layer.set('outages', false)
    expect(layers.size).toBe(0)
    expect(sources.size).toBe(0)
    expect(handlers).toHaveLength(0)
    expect(counts.at(-1)).toEqual(['outages', 0])
    layer.destroy()
  })

  it('drops an answer that arrives after the layer was switched off', async () => {
    const { map, layers } = fakeMap()
    let release: (v: Response) => void = () => {}
    const slow = new Promise<Response>(r => { release = r })
    const layer = new OverlayLayers(map, { apiUrl: '', popup: vi.fn(), loading: vi.fn(), count: vi.fn(), fetchImpl: (() => slow) as unknown as typeof fetch })
    layer.set('outages', true)
    layer.set('outages', false)
    release({ ok: true, json: () => Promise.resolve(outageAnswer) } as Response)
    await new Promise(r => setTimeout(r, 10))
    expect(layers.size).toBe(0)
    layer.destroy()
  })

  it('says when a layer could not load', async () => {
    const { map } = fakeMap()
    const count = vi.fn()
    const layer = new OverlayLayers(map, { apiUrl: '', popup: vi.fn(), loading: vi.fn(), count,
      fetchImpl: (() => Promise.resolve({ ok: false, status: 503 } as Response)) as unknown as typeof fetch })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    layer.set('protests', true)
    await vi.waitFor(() => expect(count).toHaveBeenCalledWith('protests', null))
    layer.destroy()
  })

  it('updates the points in place on a reload', async () => {
    vi.useFakeTimers()
    const { map, sources } = fakeMap()
    let n = 0
    const fetchImpl = vi.fn(() => json({ data: { events: Array.from({ length: ++n }, (_, i) => ({ id: `o${i}`, title: 'Outage', lat: 10 + i, lng: 10 })) } }))
    const layer = new OverlayLayers(map, { apiUrl: '', popup: vi.fn(), loading: vi.fn(), count: vi.fn(), fetchImpl: fetchImpl as unknown as typeof fetch })
    layer.set('outages', true)
    await vi.waitFor(() => expect(sources.has('wp-overlay-outages')).toBe(true))
    await vi.advanceTimersByTimeAsync(OVERLAYS.outages.refreshMs)
    await vi.waitFor(() => expect((sources.get('wp-overlay-outages')!.data as { features: unknown[] }).features).toHaveLength(2))
    layer.destroy()
    vi.useRealTimers()
  })
})

describe('the Wikidata layers (files on our server)', () => {
  const plants = { type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [-2.4091, 55.968] }, properties: { name: 'Torness Nuclear Power Station', country: 'United Kingdom', wikidata: 'Q1068785', status: 'operating', mw: 1190, operator: 'EDF Energy' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [8.4153, 49.71] }, properties: { name: 'Biblis Nuclear Power Plant', country: 'Germany', wikidata: 'Q1', status: 'shut down', mw: 2525 } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 1] }, properties: { name: 'Odd', wikidata: 'javascript:alert(1)' } },
  ] }

  it('come from the site itself, not the API', () => {
    expect(OVERLAYS.nuclear).toMatchObject({ base: 'site', path: '/geo/nuclear-plants.v1.geojson' })
    expect(OVERLAYS.bases.path).toBe('/geo/military-bases.v1.geojson')
    expect(OVERLAYS.spaceports.path).toBe('/geo/spaceports.v1.geojson')
  })

  it('colour a plant by its status, and keep only Wikidata ids that look like ids', () => {
    const f = OVERLAYS.nuclear.toFeatures(plants)
    expect(f.map(x => x.properties.color)).toEqual(['#facc15', '#64748b', null])
    expect(f[2].properties.wikidata).toBeNull()
  })

  it('popup: name, country, status, power, operator, a Wikidata link', () => {
    const html = OVERLAYS.nuclear.popup(OVERLAYS.nuclear.toFeatures(plants)[0].properties)
    expect(html).toContain('NUCLEAR POWER PLANT')
    expect(html).toContain('Torness Nuclear Power Station')
    expect(html).toContain('operating · 1,190 MW · EDF Energy')
    expect(html).toContain('href="https://www.wikidata.org/wiki/Q1068785"')
    expect(OVERLAYS.nuclear.popup(OVERLAYS.nuclear.toFeatures(plants)[2].properties)).not.toContain('wikidata.org')
  })

  it('the files the site serves read as layers', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    for (const key of ['nuclear', 'bases', 'spaceports'] as const) {
      const json = JSON.parse(readFileSync(resolve(__dirname, '../../../public', OVERLAYS[key].path.slice(1)), 'utf8'))
      const f = OVERLAYS[key].toFeatures(json)
      expect(f.length, key).toBeGreaterThan(50)
      expect(f.length, key).toBe(json.features.length)
      expect(json.about, key).toContain('Wikidata (CC0)')
    }
  })
})

describe('the layer manager asks the site for files and the API for the rest', () => {
  it('uses the right address', async () => {
    const { map } = fakeMap()
    const fetchImpl = vi.fn(() => json({ type: 'FeatureCollection', features: [] }))
    const layer = new OverlayLayers(map, { apiUrl: 'https://api.test', popup: vi.fn(), loading: vi.fn(), count: vi.fn(), fetchImpl: fetchImpl as unknown as typeof fetch })
    layer.set('bases', true)
    layer.set('protests', true)
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2))
    expect(fetchImpl.mock.calls.map(c => (c as unknown[])[0])).toEqual(['/geo/military-bases.v1.geojson', 'https://api.test/api/v1/map/topics/protests'])
    layer.destroy()
  })
})

describe('displaced people (UNHCR\'s figures, plan R4)', () => {
  // shaped like public/geo/unhcr-displacement.v1.geojson, made by scripts/map-data/unhcr-displacement.py
  const file = { type: 'FeatureCollection', source: 'UNHCR Refugee Data Finder (api.unhcr.org), CC BY 4.0', year: 2025, features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [29.863, 15.991] }, properties: { iso3: 'SDN', iso2: 'SD', name: 'Sudan', inside: 9139309, abroad: 3761034, hosted: 859963, stateless: 0, returned: 0, size: 1 } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [10.4, 51.1] }, properties: { iso3: 'DEU', iso2: 'DE', name: 'Germany', inside: 0, abroad: 953, hosted: 2952694, stateless: 28315, returned: 0, size: 0.0086 } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [35.2, 31.9] }, properties: { iso3: 'PSE', iso2: 'PS', name: 'Palestine', inside: 0, abroad: 65049, hosted: 0, stateless: 0, returned: 24, size: 0.071 } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 1] }, properties: { iso2: '<b>', name: '<img src=x onerror=alert(1)>', inside: 5000, size: 7 } },
  ] }

  it('comes from the site, as circles sized by the people displaced', () => {
    expect(OVERLAYS.displaced).toMatchObject({ base: 'site', path: '/geo/unhcr-displacement.v1.geojson', sized: true, bySeverity: false })
    const f = OVERLAYS.displaced.toFeatures(file)
    expect(f.map(x => x.properties.name)).toEqual(['Sudan', 'Germany', 'Palestine', '<img src=x onerror=alert(1)>'])
    expect(f[0]!.geometry.coordinates).toEqual([29.863, 15.991])
    expect(f[0]!.properties).toMatchObject({ year: 2025, inside: 9139309, abroad: 3761034, hosted: 859963, size: 1 })
    // a size out of range is held to 0..1, and an odd code is dropped
    expect(f[3]!.properties).toMatchObject({ size: 1, iso2: null })
  })

  it('says each group in plain numbers, links the country\'s page and credits UNHCR', () => {
    const [sudan, germany, palestine, odd] = OVERLAYS.displaced.toFeatures(file)
    const html = OVERLAYS.displaced.popup(sudan!.properties)
    expect(html).toContain('DISPLACED PEOPLE · 2025')
    expect(html).toContain('9.1 million displaced inside the country')
    expect(html).toContain('3.8 million refugees and asylum-seekers abroad')
    expect(html).toContain('Hosts 859,963 from elsewhere')
    expect(html).toContain('href="/countries/sd"')
    expect(html).toContain('https://www.unhcr.org/refugee-statistics/')
    const de = OVERLAYS.displaced.popup(germany!.properties)
    expect(de).toContain('Hosts 3 million from elsewhere')
    expect(de).toContain('28,315 stateless people')
    expect(de).not.toContain('displaced inside')
    // UNHCR's figures leave out the Palestine refugees UNRWA serves: the popup says so
    expect(OVERLAYS.displaced.popup(palestine!.properties)).toContain('UNRWA')
    const bad = OVERLAYS.displaced.popup(odd!.properties)
    expect(bad).not.toContain('<img')
    expect(bad).not.toContain('/countries/')
  })

  it('reads big numbers as millions', () => {
    expect(people(9139309)).toBe('9.1 million')
    expect(people(2952694)).toBe('3 million')
    expect(people(270007)).toBe('270,007')
  })

  it('draws see-through circles whose area follows the count, the small ones on top', async () => {
    const { map, layers } = fakeMap()
    const layer = new OverlayLayers(map, { apiUrl: 'https://api.test', popup: vi.fn(), loading: vi.fn(), count: vi.fn(),
      fetchImpl: vi.fn(() => json(file)) as unknown as typeof fetch })
    layer.set('displaced', true)
    await vi.waitFor(() => expect(layers.has('wp-overlay-displaced-dots')).toBe(true))
    const def = layers.get('wp-overlay-displaced-dots') as { layout?: Record<string, unknown>; paint: Record<string, unknown> }
    expect(JSON.stringify(def.paint['circle-radius'])).toContain('"size"')
    expect(def.paint['circle-opacity']).toBeLessThan(0.6)
    expect(def.layout?.['circle-sort-key']).toEqual(['-', 1, ['coalesce', ['get', 'size'], 0]])
    layer.destroy()
  })
})


describe('airports, seaports and big power plants: open data kept as files (Nov 21, 2026)', () => {
  const read = async (key: 'airports' | 'ports' | 'power') => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    return JSON.parse(readFileSync(resolve(__dirname, '../../../public', OVERLAYS[key].path.slice(1)), 'utf8'))
  }

  it('come from the site, each with its source in the file and its credit in the description', async () => {
    const credits = { airports: 'OurAirports (public domain)', ports: 'Natural Earth 1:10m ports (public domain)', power: 'WRI Global Power Plant Database v1.3.0 (CC BY 4.0)' }
    for (const key of ['airports', 'ports', 'power'] as const) {
      expect(OVERLAYS[key]).toMatchObject({ base: 'site', bySeverity: false })
      const json = await read(key)
      const f = OVERLAYS[key].toFeatures(json)
      expect(f.length, key).toBeGreaterThan(1000)
      expect(f.length, key).toBe(json.features.length)
      expect(json.about, key).toContain(credits[key])
    }
    expect(OVERLAYS.power.description).toContain('CC BY 4.0')
    expect(OVERLAYS.power.description).toContain('last updated 2021')
  })

  it('airports: name, codes, city and country, and its Wikipedia page', () => {
    const [f] = OVERLAYS.airports.toFeatures({ features: [
      { geometry: { coordinates: [-84.4281, 33.6367] }, properties: { name: 'Hartsfield-Jackson Atlanta International Airport', code: 'ATL · KATL', city: 'Atlanta', country: 'United States', link: 'https://en.wikipedia.org/wiki/Hartsfield–Jackson_Atlanta_International_Airport' } },
    ] })
    const html = OVERLAYS.airports.popup(f!.properties)
    expect(html).toContain('AIRPORT')
    expect(html).toContain('ATL · KATL')
    expect(html).toContain('Atlanta, United States')
    expect(html).toContain('href="https://en.wikipedia.org/wiki/Hartsfield%E2%80%93Jackson_Atlanta_International_Airport"')
  })

  it('popups escape what the files say, and drop a link that is not a web address', () => {
    const [f] = OVERLAYS.ports.toFeatures({ features: [
      { geometry: { coordinates: [1, 1] }, properties: { name: '<img src=x onerror=alert(1)>', country: '<b>', link: 'javascript:alert(1)' } },
    ] })
    expect(f!.properties).toMatchObject({ link: null })
    const html = OVERLAYS.ports.popup(f!.properties)
    expect(html).not.toContain('<img')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('&lt;img')
  })

  it('seaports: countries as the UN sees them', async () => {
    const ports = OVERLAYS.ports.toFeatures(await read('ports'))
    const at = (name: string) => ports.filter(p => p.properties.name === name).map(p => p.properties.country)
    // Natural Earth draws Crimea as Russia's, Northern Cyprus and Somaliland apart, Western Sahara as Morocco's
    expect(at('Sevastopol')).toEqual(['Ukraine'])
    expect(at('Kerch')).toEqual(['Ukraine'])
    expect(at('Famagusta')).toEqual(['Cyprus'])
    expect(at('Berbera')).toEqual(['Somalia'])
    expect(at('Dakhla')).toEqual(['Western Sahara'])
    expect(at('Gibraltar')).toEqual(['Gibraltar'])
    expect(ports.every(p => p.properties.country)).toBe(true)
    const rotterdam = ports.find(p => p.properties.name === 'Rotterdam')!
    expect(rotterdam.properties.country).toBe('Netherlands')
    expect(OVERLAYS.ports.popup(rotterdam.properties)).toContain('SEAPORT')
  })

  it('power plants: 1,000 MW or more, no nuclear (its own layer), coloured by fuel and sized by power, credited', async () => {
    const plants = OVERLAYS.power.toFeatures(await read('power'))
    expect(plants.every(p => Number(p.properties.mw) >= 1000)).toBe(true)
    expect(plants.some(p => p.properties.fuel === 'Nuclear')).toBe(false)
    const gorges = plants.find(p => p.properties.name === 'Three Gorges Dam')!
    expect(gorges.properties).toMatchObject({ country: 'China', fuel: 'Hydro', mw: 22500, size: 1, color: '#38bdf8' })
    const html = OVERLAYS.power.popup(gorges.properties)
    expect(html).toContain('POWER PLANT')
    expect(html).toContain('Hydro · 22,500 MW · since 2003')
    expect(html).toContain('WRI Global Power Plant Database (CC BY 4.0), last updated 2021')
    const [gw] = OVERLAYS.power.toFeatures({ features: [{ geometry: { coordinates: [10, 50] }, properties: { name: 'A', fuel: 'Coal', mw: 1000 } }] })
    expect(gw!.properties.size).toBeCloseTo(Math.sqrt(1000 / 22500), 6)
    expect(gw!.properties.color).toBe('#a8a29e')
    expect(OVERLAYS.power.sized).toBe(true)
  })

  it('are in the Layers panel: airports and seaports with aircraft and ships, power plants with infrastructure', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const page = readFileSync(resolve(__dirname, '../../app/map/MapView.tsx'), 'utf8')
    const movement = page.slice(page.indexOf("title: 'Movement'"), page.indexOf("title: 'Earth & context'"))
    expect(movement).toContain("overlayItem('airports', PlaneLanding)")
    expect(movement).toContain("overlayItem('ports', Container)")
    const infrastructure = page.slice(page.indexOf("title: 'Infrastructure'"), page.indexOf("title: 'Space'"))
    expect(infrastructure).toContain("overlayItem('power', Factory)")
  })
})

describe('storms and floods (NASA EONET) and the aurora forecast (NOAA), from the API (Nov 22, 2026)', () => {
  // shaped like GET /api/v1/map/storms (apps/api/src/routes/map/earth-feeds.ts) on Nov 21, 2026
  const storms = { success: true, type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [86.8, 11.4] }, properties: { id: 'EONET_26494', title: 'Tropical Cyclone Akvan', category: 'severeStorms', at: '2026-11-16T18:00:00Z', wind_kts: 35, now: false, source: 'JTWC', link: 'https://www.metoc.navy.mil/jtwc/products/io0526.tcw' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [84.7, 17.2] }, properties: { id: 'EONET_26494', title: 'Tropical Cyclone Akvan', category: 'severeStorms', at: '2026-11-19T18:00:00Z', wind_kts: 70, now: true, positions: 13, since: '2026-11-16T18:00:00Z', source: 'JTWC', link: 'https://www.metoc.navy.mil/jtwc/products/io0526.tcw' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [44.8, 2.8] }, properties: { id: 'EONET_9', title: 'Floods in <Somalia>', category: 'floods', at: '2026-11-20T00:00:00Z', now: true, source: 'GDACS', link: 'javascript:alert(1)' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [140, 36] }, properties: { title: 'M 6.1 Japan', category: 'earthquakes', now: true } },
  ] }

  it('a cyclone at its newest position, sized and coloured by its winds, with its track paler and smaller', () => {
    expect(OVERLAYS.storms).toMatchObject({ path: '/api/v1/map/storms', bySeverity: true })
    const f = OVERLAYS.storms.toFeatures(storms)
    expect(f).toHaveLength(3)
    expect(f.map(x => [x.properties.severity, x.properties.color])).toEqual([['low', '#fda4af'], ['critical', '#f43f5e'], ['medium', '#60a5fa']])
  })

  it('popups: what it is, its winds and when, how long it has been tracked, its source; text escaped, bad links dropped', () => {
    const [, akvan, flood] = OVERLAYS.storms.toFeatures(storms)
    const html = OVERLAYS.storms.popup(akvan!.properties)
    expect(html).toContain('TROPICAL CYCLONE')
    expect(html).toContain('70 kt winds (130 km/h) · as of Nov 19, 18:00 UTC')
    expect(html).toContain('Tracked since Nov 16, 13 positions')
    expect(html).toContain('href="https://www.metoc.navy.mil/jtwc/products/io0526.tcw"')
    expect(html).toContain('NASA EONET')
    const fhtml = OVERLAYS.storms.popup(flood!.properties)
    expect(fhtml).toContain('FLOOD')
    expect(fhtml).toContain('Floods in &lt;Somalia&gt;')
    expect(fhtml).not.toContain('javascript:')
  })

  it("aurora: brighter the likelier, with NOAA's forecast time", () => {
    expect(OVERLAYS.aurora).toMatchObject({ path: '/api/v1/map/aurora', bySeverity: false })
    const f = OVERLAYS.aurora.toFeatures({ features: [
      { geometry: { coordinates: [11, 65] }, properties: { chance: 40, forecast: '2026-11-22T05:20:00Z' } },
      { geometry: { coordinates: [-9, 67] }, properties: { chance: 75, forecast: '2026-11-22T05:20:00Z' } },
      { geometry: { coordinates: [0, 60] }, properties: { chance: 120 } },
    ] })
    expect(f.map(x => x.properties.color)).toEqual(['#4ade80', '#bbf7d0'])
    const html = OVERLAYS.aurora.popup(f[0]!.properties)
    expect(html).toContain('40% chance of aurora overhead')
    expect(html).toContain('NOAA&#39;s forecast for Nov 22, 05:20 UTC')
  })

  it('are in the Layers panel: storms with natural hazards, aurora in Space', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const page = readFileSync(resolve(__dirname, '../../app/map/MapView.tsx'), 'utf8')
    const earth = page.slice(page.indexOf("title: 'Earth & context'"), page.indexOf("title: 'Commodities & trade'"))
    expect(earth).toContain("overlayItem('storms', CloudLightning)")
    const space = page.slice(page.indexOf("title: 'Space'"))
    expect(space).toContain("overlayItem('aurora', Sparkles)")
  })
})

describe("satellite disaster maps (Copernicus EMS), from the API (Nov 22, 2026)", () => {
  const answer = { success: true, type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [0.023, 38.8163] }, properties: { code: 'EMSR935', name: 'Flood in Alicante-Valencia Regions, Spain', category: 'Flood', countries: 'Spain', activated_at: '2026-10-19T16:03:00', closed: true, maps: 2, link: 'https://rapidmapping.emergency.copernicus.eu/EMSR935' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [-80.67, 8.0067] }, properties: { code: 'EMSR934', name: 'Earthquake in Los Santos, Panama', category: 'Earthquake', countries: 'Panama', activated_at: '2026-10-09T23:19:00', closed: false, maps: 13, link: 'https://rapidmapping.emergency.copernicus.eu/EMSR934' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 1] }, properties: { code: '<img>', name: 'x' } },
  ] }

  it('each activation, bigger while still being mapped, coloured by the kind of disaster, credited', () => {
    expect(OVERLAYS['disaster-maps']).toMatchObject({ path: '/api/v1/map/satellite-maps', bySeverity: true })
    const f = OVERLAYS['disaster-maps'].toFeatures(answer)
    expect(f.map(x => [x.properties.code, x.properties.severity, x.properties.color])).toEqual([['EMSR935', 'medium', '#60a5fa'], ['EMSR934', 'high', '#f97316']])
    const html = OVERLAYS['disaster-maps'].popup(f[1]!.properties)
    expect(html).toContain('SATELLITE DISASTER MAPS · EMSR934')
    expect(html).toContain('Earthquake · Panama · activated Oct 9')
    expect(html).toContain('Still being mapped: 13 maps so far')
    expect(html).toContain('href="https://rapidmapping.emergency.copernicus.eu/EMSR934"')
    expect(html).toContain('Copernicus Emergency Management Service (© European Union)')
  })
})
