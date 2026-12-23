/**
 * The same place from space, before and after a story (Dec 7, 2026; the map roadmap's "Before-and-after satellite
 * pictures on a story's page", which Devon OK'd that morning, the pictures' credit on them included).
 *
 * On a click, the browser asks NASA's catalogue (CMR) for the Harmonized Landsat and Sentinel-2 pictures (HLS, 30 m a
 * pixel) of the story's place: the clearest one in the 60 days before the story's first report, and the clearest one
 * since. The pictures are NASA's own map tiles of those days (GIBS), so nothing is asked of our server. HLS reaches
 * GIBS two to four days after a satellite passes, so a story of the last few days may have no "after" yet.
 *
 * Sentinel-2's pictures (HLSS30) come from the EU's Copernicus programme, whose licence asks for its notice on what is
 * shown; Landsat's (HLSL30) are the US government's and ask for none.
 */

export type HlsProduct = 'HLSS30' | 'HLSL30'

export interface Scene {
  product: HlsProduct
  /** When the satellite took it (UTC) */
  at:      string
  /** Its day (UTC), the day of NASA's map tiles that show it */
  day:     string
  /** The share of the picture's 110 km tile under cloud, as NASA gives it (0-100) */
  cloud:   number
  granule: string
}

export const CMR_URL = 'https://cmr.earthdata.nasa.gov/search/granules.json'
const LAYER: Record<HlsProduct, string> = {
  HLSS30: 'HLS_S30_Nadir_BRDF_Adjusted_Reflectance',
  HLSL30: 'HLS_L30_Nadir_BRDF_Adjusted_Reflectance',
}
/** Pictures with more cloud than this over their tile are left out */
export const MAX_CLOUD = 30
/** How far back the "before" picture may be */
export const BEFORE_DAYS = 60
/** NASA's tiles of HLS go to zoom 12 (about 38 m a pixel at the equator, the data's own 30 m) */
export const ZOOM = 12
const TILE = 256

const DAY_MS = 86_400_000

/** The catalogue's address for one product's pictures over a point in a time window, newest or oldest first */
export function cmrUrl(product: HlsProduct, lat: number, lng: number, from: Date, to: Date, newestFirst: boolean): string {
  const q = new URLSearchParams({
    short_name: product,
    version:    '2.0',
    point:      `${lng.toFixed(5)},${lat.toFixed(5)}`,
    temporal:   `${from.toISOString()},${to.toISOString()}`,
    cloud_cover: `0,${MAX_CLOUD}`,
    page_size:  '20',
    sort_key:   newestFirst ? '-start_date' : 'start_date',
  })
  return `${CMR_URL}?${q.toString()}`
}

/** The pictures in a catalogue answer (feed.entry: time_start, cloud_cover, producer_granule_id) */
export function parseScenes(json: unknown, product: HlsProduct): Scene[] {
  const entries = (json as { feed?: { entry?: unknown } })?.feed?.entry
  if (!Array.isArray(entries)) return []
  const out: Scene[] = []
  for (const e of entries as Array<Record<string, unknown>>) {
    const at = typeof e.time_start === 'string' ? e.time_start : ''
    const t = Date.parse(at)
    const cloud = Number(e.cloud_cover)
    if (!Number.isFinite(t) || !Number.isFinite(cloud)) continue
    out.push({
      product,
      at:      new Date(t).toISOString(),
      day:     new Date(t).toISOString().slice(0, 10),
      cloud,
      granule: String(e.producer_granule_id ?? e.title ?? ''),
    })
  }
  return out
}

/**
 * Of the pictures on one side of the story, the one to show: among the three nearest the story in time, the clearest
 * (a near one first when two are as clear)
 */
export function pickNearest(scenes: Scene[], event: Date, side: 'before' | 'after'): Scene | null {
  const t = event.getTime()
  const eligible = scenes
    .filter(s => (side === 'before' ? Date.parse(s.at) < t : Date.parse(s.at) >= t))
    .sort((a, b) => Math.abs(Date.parse(a.at) - t) - Math.abs(Date.parse(b.at) - t))
    .slice(0, 3)
  if (!eligible.length) return null
  return eligible.reduce((best, s) => (s.cloud < best.cloud - 5 ? s : best))
}

/** Both pictures, from both products: the catalogue asked four times at most */
export async function findScenes(
  lat: number, lng: number, event: Date, now = new Date(), fetchImpl: typeof fetch = fetch,
): Promise<{ before: Scene | null; after: Scene | null }> {
  const products: HlsProduct[] = ['HLSS30', 'HLSL30']
  const ask = async (product: HlsProduct, from: Date, to: Date, newestFirst: boolean): Promise<Scene[]> => {
    if (to.getTime() <= from.getTime()) return []
    const res = await fetchImpl(cmrUrl(product, lat, lng, from, to, newestFirst), { headers: { Accept: 'application/json' } })
    if (!res.ok) throw new Error(`catalogue HTTP ${res.status}`)
    return parseScenes(await res.json(), product)
  }
  const beforeFrom = new Date(event.getTime() - BEFORE_DAYS * DAY_MS)
  const [b1, b2, a1, a2] = await Promise.all([
    ask(products[0], beforeFrom, event, true), ask(products[1], beforeFrom, event, true),
    ask(products[0], event, now, false), ask(products[1], event, now, false),
  ])
  return { before: pickNearest([...b1, ...b2], event, 'before'), after: pickNearest([...a1, ...a2], event, 'after') }
}

/** A tile of NASA's map of that day's pictures (png; jpg is tried when a tile has none) */
export function tileUrl(scene: Pick<Scene, 'product' | 'day'>, x: number, y: number, ext: 'png' | 'jpg' = 'png'): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${LAYER[scene.product]}/default/${scene.day}/GoogleMapsCompatible_Level${ZOOM}/${ZOOM}/${y}/${x}.${ext}`
}

/** The point's place on the zoom-12 tile grid, in pixels */
export function pixelAt(lat: number, lng: number): { px: number; py: number } {
  const n = TILE * 2 ** ZOOM
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat))
  const r = (clamped * Math.PI) / 180
  return {
    px: ((lng + 180) / 360) * n,
    py: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n,
  }
}

/**
 * The tiles a view `width` x `height` pixels wide needs with the point in its middle: each tile's grid position and
 * where it goes in the view (left, top), so both pictures line up exactly
 */
export function tilesAround(lat: number, lng: number, width: number, height: number): Array<{ x: number; y: number; left: number; top: number }> {
  const { px, py } = pixelAt(lat, lng)
  const left0 = px - width / 2
  const top0 = py - height / 2
  const max = 2 ** ZOOM
  const out: Array<{ x: number; y: number; left: number; top: number }> = []
  for (let ty = Math.floor(top0 / TILE); ty * TILE < top0 + height; ty++) {
    if (ty < 0 || ty >= max) continue
    for (let tx = Math.floor(left0 / TILE); tx * TILE < left0 + width; tx++) {
      const x = ((tx % max) + max) % max
      out.push({ x, y: ty, left: Math.round(tx * TILE - left0), top: Math.round(ty * TILE - top0) })
    }
  }
  return out
}

/** "Sentinel-2 · Nov 22, 2026" */
export function sceneLabel(scene: Pick<Scene, 'product' | 'day'>): string {
  const day = new Date(`${scene.day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  return `${scene.product === 'HLSS30' ? 'Sentinel-2' : 'Landsat'} · ${day}`
}

/** The line on a picture: NASA's HLS, and the Copernicus notice on Sentinel-2's */
export function sceneCredit(scene: Pick<Scene, 'product' | 'day'>): string {
  return scene.product === 'HLSS30'
    ? `NASA HLS · Contains modified Copernicus Sentinel data ${scene.day.slice(0, 4)}`
    : 'NASA HLS · Landsat (USGS/NASA)'
}
