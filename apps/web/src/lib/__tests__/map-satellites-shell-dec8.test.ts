/**
 * The satellites as a shell round the Earth (Dec 8, 2026; Devon: they should float above the Earth as they do on the
 * globes people compare us with). The constellations come from CelesTrak to the browser after the first satellites
 * are drawn, each group kept two hours; they float in 3D and stay off the flat map; the 3D view places thousands once
 * a second, and draws satellites whether or not the map is tilted.
 */
import { describe, it, expect, vi } from 'vitest'
import * as satellite from 'satellite.js'
import {
  CONSTELLATIONS, CORE_GROUPS, DENSE_GROUPS, SAT_GROUP_COLOR, SAT_GROUP_LABEL, loadConstellations, prepareWith, satelliteFeature,
  satellitePositions, satellitesNow, type KeptStore,
} from '../map-satellites'
import { OVERLAYS } from '../map-overlays'
import { drawn3D } from '@/components/map/useTraffic3D'

const ISS = {
  name: 'ISS (ZARYA)', norad: 25544, group: 'stations',
  tle1: '1 25544U 98067A   26294.04791053  .00009575  00000+0  18188-3 0  9996',
  tle2: '2 25544  51.6327  37.2623 0006759 289.5321  70.4938 15.48967427591263',
}
// a Starlink-like orbit for the test: the ISS's elements under another catalogue number, and a satellite at the
// geostationary height (one turn a day)
const tle = (norad: number, line1: string, line2: string) => [line1.replace(/^1 \d{5}/, `1 ${norad}`), line2.replace(/^2 \d{5}/, `2 ${norad}`)]
const [s1a, s1b] = tle(44713, ISS.tle1, ISS.tle2)
const GEO1 = '1 41866U 16071A   26294.50000000 -.00000100  00000+0  00000+0 0  9990'
const GEO2 = '2 41866   0.0300 270.0000 0001000 100.0000 260.0000  1.00270000 30000'
const memory = (): KeptStore & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v) } }
}
const at = new Date('2026-10-21T12:00:00Z')

describe('the constellations', () => {
  const celestrak = vi.fn(async (url: string) => {
    const group = new URL(url).searchParams.get('GROUP')
    const body = group === 'starlink' ? ['STARLINK-1007', s1a, s1b, 'ISS again', ISS.tle1, ISS.tle2].join('\n')
      : group === 'geo' ? ['GOES 16', GEO1, GEO2].join('\n')
      : 'No GP data found'
    return { ok: true, status: 200, text: async () => body } as unknown as Response
  })

  it('are four of CelesTrak\'s groups, apart from the five the API serves, the thousands of dots only in 3D', () => {
    expect(CONSTELLATIONS.map(([name]) => name)).toEqual(['starlink', 'oneweb', 'kuiper', 'geo'])
    for (const [, group] of CONSTELLATIONS) {
      expect(CORE_GROUPS).not.toContain(group)
      expect(SAT_GROUP_LABEL[group]).toBeTruthy()
      expect(SAT_GROUP_COLOR[group]).toMatch(/^#[0-9a-f]{6}$/)
    }
    expect([...DENSE_GROUPS].sort()).toEqual(['internet', 'starlink'])
  })

  it('are added after the first satellites, each once, from CelesTrak, a group that has none left out', async () => {
    const prepared = prepareWith(satellite, { satellites: [ISS] })
    const store = memory()
    expect(await loadConstellations(prepared, celestrak as unknown as typeof fetch, store)).toBe(3)
    expect(prepared.sats.map(s => [s.norad, s.group])).toEqual([[25544, 'stations'], [44713, 'starlink'], [41866, 'geo']])
    expect(celestrak).toHaveBeenCalledTimes(4)
    expect(celestrak.mock.calls.map(c => new URL(String(c[0])).searchParams.get('GROUP'))).toEqual(['starlink', 'oneweb', 'kuiper', 'geo'])
    // kept two hours in this browser, under CelesTrak's own group name; the empty ones marked, not asked again for 30 minutes
    expect([...store.data.keys()].sort()).toEqual(['wp:celestrak:geo:v1', 'wp:celestrak:kuiper:v1', 'wp:celestrak:oneweb:v1', 'wp:celestrak:starlink:v1'])
    expect(JSON.parse(store.data.get('wp:celestrak:oneweb:v1')!).failed).toBe(true)
  })

  it('float in 3D but stay off the flat map, where thousands of dots would be a carpet; a click on one still opens it', async () => {
    const prepared = prepareWith(satellite, { satellites: [ISS] })
    await loadConstellations(prepared, celestrak as unknown as typeof fetch, memory())
    expect(satellitePositions(prepared, at).map(f => f.properties?.norad)).toEqual([25544, 41866])
    expect(satellitePositions(prepared, at, { dense: true })).toHaveLength(3)
    const now = satellitesNow(prepared, at)
    expect(now.map(s => s.norad)).toEqual([25544, 44713, 41866])
    const geo = now.find(s => s.norad === 41866)!
    expect(geo.km).toBeGreaterThan(35_000)
    expect(geo.km).toBeLessThan(36_500)
    expect(Math.abs(geo.lat)).toBeLessThan(1)
    expect(satelliteFeature(prepared, 44713, at)?.properties).toMatchObject({ norad: 44713, group: 'starlink', kind: 'Internet (Starlink)' })
    expect(satelliteFeature(prepared, 1, at)).toBeNull()
  })

  it('count in the layer\'s total, the flat map leaving them out', async () => {
    const prepared = prepareWith(satellite, { satellites: [ISS] })
    await loadConstellations(prepared, celestrak as unknown as typeof fetch, memory())
    const live = OVERLAYS.satellites.live!
    expect(live.total!(prepared)).toBe(3)
    expect(live.at(prepared, at)).toHaveLength(2)
    expect(live.one!(prepared, 44713, at)?.properties?.name).toBe('STARLINK-1007')
  })
})

describe('the 3D drawing', () => {
  it('is on for satellites whether or not the map is tilted; for planes and ships only tilted', () => {
    expect(drawn3D({ planes: false, ships: false, sats: true }, false)).toEqual({ overlay: true, traffic: false })
    expect(drawn3D({ planes: true, ships: true, sats: true }, false)).toEqual({ overlay: true, traffic: false })
    expect(drawn3D({ planes: true, ships: false, sats: false }, false)).toEqual({ overlay: false, traffic: false })
    expect(drawn3D({ planes: true, ships: false, sats: false }, true)).toEqual({ overlay: true, traffic: true })
    expect(drawn3D({ planes: false, ships: false, sats: false }, true)).toEqual({ overlay: false, traffic: false })
  })
})
