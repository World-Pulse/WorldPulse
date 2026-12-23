import { describe, it, expect, vi } from 'vitest'
import {
  cmrUrl, parseScenes, pickNearest, findScenes, tileUrl, pixelAt, tilesAround, sceneLabel, sceneCredit, ZOOM, type Scene,
} from '../sat-before-after'

const scene = (at: string, cloud: number, product: Scene['product'] = 'HLSS30'): Scene =>
  ({ product, at, day: at.slice(0, 10), cloud, granule: `g-${at}` })

describe('cmrUrl (NASA\'s picture catalogue, Dec 7, 2026)', () => {
  it('asks for one product over the point, the window and little cloud', () => {
    const u = new URL(cmrUrl('HLSS30', 41.01, 29.03, new Date('2026-11-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'), true))
    expect(u.origin + u.pathname).toBe('https://cmr.earthdata.nasa.gov/search/granules.json')
    expect(u.searchParams.get('short_name')).toBe('HLSS30')
    expect(u.searchParams.get('version')).toBe('2.0')
    expect(u.searchParams.get('point')).toBe('29.03000,41.01000')
    expect(u.searchParams.get('temporal')).toBe('2026-11-01T00:00:00.000Z,2026-12-01T00:00:00.000Z')
    expect(u.searchParams.get('cloud_cover')).toBe('0,30')
    expect(u.searchParams.get('sort_key')).toBe('-start_date')
  })
})

describe('parseScenes', () => {
  it('reads the time, day and cloud of each picture, and skips broken ones', () => {
    const json = { feed: { entry: [
      { time_start: '2026-11-22T09:08:54.698Z', cloud_cover: '26', producer_granule_id: 'HLS.S30.T35TPF.2026326T090301.v2.0' },
      { time_start: 'nope', cloud_cover: '3' },
      { time_start: '2026-11-27T09:08:58.212Z', cloud_cover: 'x' },
    ] } }
    expect(parseScenes(json, 'HLSS30')).toEqual([
      { product: 'HLSS30', at: '2026-11-22T09:08:54.698Z', day: '2026-11-22', cloud: 26, granule: 'HLS.S30.T35TPF.2026326T090301.v2.0' },
    ])
    expect(parseScenes(null, 'HLSL30')).toEqual([])
    expect(parseScenes({ feed: {} }, 'HLSL30')).toEqual([])
  })
})

describe('pickNearest', () => {
  const event = new Date('2026-11-25T00:00:00Z')
  it('takes the clearest of the three nearest on each side, a near one when about as clear', () => {
    const all = [
      scene('2026-11-24T09:00:00Z', 22), scene('2026-11-20T09:00:00Z', 4), scene('2026-11-15T09:00:00Z', 0), scene('2026-11-01T09:00:00Z', 0),
      scene('2026-11-26T09:00:00Z', 18), scene('2026-11-28T09:00:00Z', 15), scene('2026-12-03T09:00:00Z', 1),
    ]
    expect(pickNearest(all, event, 'before')?.at).toBe('2026-11-20T09:00:00Z')
    // 15 is not clearer than 18 by more than 5 points: the nearer one stays
    expect(pickNearest(all.filter(s => s.at !== '2026-12-03T09:00:00Z'), event, 'after')?.at).toBe('2026-11-26T09:00:00Z')
    expect(pickNearest(all, event, 'after')?.at).toBe('2026-12-03T09:00:00Z')
    expect(pickNearest([], event, 'before')).toBeNull()
  })
})

describe('findScenes', () => {
  it('asks both products on both sides and picks one picture for each side', async () => {
    const asked: string[] = []
    const fetchImpl = vi.fn(async (url: string) => {
      asked.push(url)
      const u = new URL(url)
      const product = u.searchParams.get('short_name')
      const newest = u.searchParams.get('sort_key') === '-start_date'
      const entry = product === 'HLSS30'
        ? [{ time_start: newest ? '2026-11-20T09:00:00Z' : '2026-11-27T09:00:00Z', cloud_cover: '5' }]
        : [{ time_start: newest ? '2026-11-23T10:00:00Z' : '2026-11-26T10:00:00Z', cloud_cover: '28' }]
      return new Response(JSON.stringify({ feed: { entry } }), { status: 200 })
    }) as unknown as typeof fetch
    const got = await findScenes(41.01, 29.03, new Date('2026-11-25T00:00:00Z'), new Date('2026-12-07T00:00:00Z'), fetchImpl)
    expect(asked.length).toBe(4)
    expect(got.before?.product).toBe('HLSS30')   // clearer by 23 points than Landsat's nearer one
    expect(got.before?.day).toBe('2026-11-20')
    expect(got.after?.day).toBe('2026-11-27')
  })

  it('has no "after" for a story newer than the pictures, and fails when the catalogue does', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ feed: { entry: [] } }), { status: 200 })) as unknown as typeof fetch
    const got = await findScenes(0, 0, new Date('2026-12-07T00:00:00Z'), new Date('2026-12-07T00:00:00Z'), ok)
    expect(got).toEqual({ before: null, after: null })
    const bad = vi.fn(async () => new Response('busy', { status: 503 })) as unknown as typeof fetch
    await expect(findScenes(0, 0, new Date('2026-11-01T00:00:00Z'), new Date('2026-12-07T00:00:00Z'), bad)).rejects.toThrow('503')
  })
})

describe('tiles', () => {
  it("are NASA's map tiles of that day's pictures", () => {
    expect(tileUrl({ product: 'HLSS30', day: '2026-11-22' }, 2378, 1535)).toBe(
      'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/HLS_S30_Nadir_BRDF_Adjusted_Reflectance/default/2026-11-22/GoogleMapsCompatible_Level12/12/1535/2378.png')
    expect(tileUrl({ product: 'HLSL30', day: '2026-11-23' }, 1, 2, 'jpg')).toContain('/HLS_L30_Nadir_BRDF_Adjusted_Reflectance/default/2026-11-23/GoogleMapsCompatible_Level12/12/2/1.jpg')
  })

  it('put the point in the middle of the view', () => {
    const { px, py } = pixelAt(41.01, 29.03)
    expect(Math.floor(px / 256)).toBe(2378)
    expect(Math.floor(py / 256)).toBe(1535)
    const tiles = tilesAround(41.01, 29.03, 640, 300)
    // every tile that holds the point is placed so the point lands at (320, 150)
    const home = tiles.find(t => t.x === 2378 && t.y === 1535)!
    expect(Math.abs(home.left + (px - 2378 * 256) - 320)).toBeLessThanOrEqual(1)
    expect(Math.abs(home.top + (py - 1535 * 256) - 150)).toBeLessThanOrEqual(1)
    // the view is covered: tiles reach both edges
    expect(Math.min(...tiles.map(t => t.left))).toBeLessThanOrEqual(0)
    expect(Math.max(...tiles.map(t => t.left + 256))).toBeGreaterThanOrEqual(640)
    expect(Math.min(...tiles.map(t => t.top))).toBeLessThanOrEqual(0)
    expect(Math.max(...tiles.map(t => t.top + 256))).toBeGreaterThanOrEqual(300)
    expect(ZOOM).toBe(12)
  })

  it('wrap round the date line', () => {
    const tiles = tilesAround(0, 179.99, 600, 200)
    for (const t of tiles) expect(t.x).toBeGreaterThanOrEqual(0)
    expect(tiles.some(t => t.x === 0)).toBe(true)
  })
})

describe('labels and credits', () => {
  it('name the satellite and the day, and carry the Copernicus notice on Sentinel-2', () => {
    expect(sceneLabel({ product: 'HLSS30', day: '2026-11-22' })).toBe('Sentinel-2 · Nov 22, 2026')
    expect(sceneLabel({ product: 'HLSL30', day: '2026-12-02' })).toBe('Landsat · Dec 2, 2026')
    expect(sceneCredit({ product: 'HLSS30', day: '2026-11-22' })).toBe('NASA HLS · Contains modified Copernicus Sentinel data 2026')
    expect(sceneCredit({ product: 'HLSL30', day: '2026-11-22' })).toBe('NASA HLS · Landsat (USGS/NASA)')
  })
})
