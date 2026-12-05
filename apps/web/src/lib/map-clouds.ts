/**
 * Weather satellites on the map (Dec 1, 2026; the map roadmap's "Live weather-satellite view"): the whole Earth's
 * clouds as the weather satellites in geostationary orbit see them, from NOAA's Global Mosaic of Geostationary
 * Satellite Imagery (GMGSI): GOES-East and West, Himawari and Meteosat, stitched into one picture of the world every
 * hour. The longwave infrared mosaic, so the clouds show by day and by night: the colder a cloud's top, the higher it
 * reaches and the whiter it is drawn. NOAA serves it through nowCOAST's map service (no fees, no access constraints,
 * open to any browser) for about the last 7 hours; the layer shows the newest and says its time.
 *
 * Each picture tile is redrawn in the browser so that only the clouds show (a map protocol of our own, wpclouds://):
 * warm ground and sea become see-through, cloud tops white, the mosaic's fill beyond the satellites' view (255) left
 * out. Above about 70 degrees north and south the satellites see the Earth too slantwise: the mosaic stops there.
 */

export const CLOUDS_WMS = 'https://nowcoast.noaa.gov/geoserver/satellite/wms'
export const CLOUDS_WMS_LAYER = 'global_longwave_imagery_mosaic'
export const CLOUDS_PROTOCOL = 'wpclouds'
/** The mosaic is about 8 km a pixel: past zoom 5 a tile only enlarges it */
export const CLOUDS_MAX_ZOOM = 5
export const CLOUDS_TILE = 256
/** How often an open map looks for a newer mosaic (NOAA makes one an hour) */
export const CLOUDS_CHECK_MS = 15 * 60_000

const HALF = 20_037_508.342789244

/** A map tile's corners in web mercator metres: [west, south, east, north] */
export function tileBbox(z: number, x: number, y: number): [number, number, number, number] {
  const size = (2 * HALF) / 2 ** z
  const west = -HALF + x * size, north = HALF - y * size
  return [west, north - size, west + size, north]
}

/** NOAA's picture for one map tile at `time` (ISO, one of the mosaic's hours) */
export function cloudsWmsUrl(z: number, x: number, y: number, time: string): string {
  const [w, s, e, n] = tileBbox(z, x, y)
  const p = new URLSearchParams({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: CLOUDS_WMS_LAYER, STYLES: '', FORMAT: 'image/png',
    TRANSPARENT: 'true', CRS: 'EPSG:3857', WIDTH: String(CLOUDS_TILE), HEIGHT: String(CLOUDS_TILE),
    BBOX: [w, s, e, n].map(v => v.toFixed(2)).join(','), TIME: time,
  })
  return `${CLOUDS_WMS}?${p.toString()}`
}

/** The map's tile address for the mosaic of `time` (the protocol below turns it into NOAA's) */
export function cloudsTileTemplate(time: string): string {
  return `${CLOUDS_PROTOCOL}://${encodeURIComponent(time)}/{z}/{x}/{y}`
}

/** The tile and time a wpclouds:// address asks for; null when it isn't one */
export function parseCloudsUrl(url: string): { time: string; z: number; x: number; y: number } | null {
  const m = new RegExp(`^${CLOUDS_PROTOCOL}://([^/]+)/(\\d+)/(\\d+)/(\\d+)$`).exec(String(url ?? ''))
  if (!m) return null
  const time = decodeURIComponent(m[1]!)
  const z = Number(m[2]), x = Number(m[3]), y = Number(m[4])
  if (!Number.isFinite(Date.parse(time)) || z > 22 || x >= 2 ** z || y >= 2 ** z) return null
  return { time, z, x, y }
}

/** Below this grey level (warm ground and sea) nothing shows; from FULL up, a cloud top is drawn at its whitest */
export const CLEAR_BELOW = 115
export const FULL_FROM = 225
/** The most opaque a cloud is drawn: the map, its borders and names, stay readable through the thickest */
export const MAX_ALPHA = 0.8
/** The mosaic's fill where no satellite sees the Earth (at its northern edge): left out */
export const NO_DATA = 255

/** How opaque a pixel of the mosaic is drawn (0 to 1), from its grey level (0 to 255; colder is brighter) */
export function cloudAlpha(grey: number): number {
  if (!(grey > CLEAR_BELOW) || grey >= NO_DATA) return 0
  const t = Math.min(1, (grey - CLEAR_BELOW) / (FULL_FROM - CLEAR_BELOW))
  return MAX_ALPHA * t * t * (3 - 2 * t)
}

/**
 * Redraws one tile's pixels in place (RGBA, as a canvas gives them): every pixel white to light grey, as opaque as
 * its cloud (cloudAlpha), times the mosaic's own transparency beyond its edge
 */
export function cloudPixels(rgba: Uint8ClampedArray): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const grey = rgba[i]!, own = rgba[i + 3]! / 255
    const a = own * cloudAlpha(grey)
    const t = a / MAX_ALPHA
    const c = Math.round(215 + 40 * t)
    rgba[i] = c; rgba[i + 1] = c; rgba[i + 2] = c
    rgba[i + 3] = Math.round(255 * a)
  }
}

/** The newest hour of the mosaic, from the map service's description of itself (its time dimension's default) */
export function latestCloudsTime(capabilitiesXml: string): string | null {
  const xml = String(capabilitiesXml ?? '')
  const at = xml.indexOf(`<Name>${CLOUDS_WMS_LAYER}</Name>`)
  if (at < 0) return null
  const m = /<Dimension[^>]*name="time"[^>]*default="([^"]+)"/.exec(xml.slice(at, at + 4_000))
  const t = m?.[1]
  return t && Number.isFinite(Date.parse(t)) ? new Date(Date.parse(t)).toISOString() : null
}

/** Asks NOAA's map service for the newest hour of the mosaic; null when it doesn't answer */
export async function fetchLatestCloudsTime(fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(`${CLOUDS_WMS}?SERVICE=WMS&REQUEST=GetCapabilities&VERSION=1.3.0`)
    return res.ok ? latestCloudsTime(await res.text()) : null
  } catch {
    return null
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MapLib = { addProtocol: (name: string, fn: (params: { url: string }, abort: AbortController) => Promise<{ data: any }>) => void }
let registered = false

/** Teaches the map library wpclouds:// (once): NOAA's tile, fetched, its clouds redrawn, given back as a PNG */
export function registerCloudsProtocol(lib: MapLib): void {
  if (registered) return
  registered = true
  lib.addProtocol(CLOUDS_PROTOCOL, async (params, abort) => {
    const tile = parseCloudsUrl(params.url)
    if (!tile) throw new Error(`Not a clouds tile: ${params.url}`)
    const res = await fetch(cloudsWmsUrl(tile.z, tile.x, tile.y, tile.time), { signal: abort.signal })
    if (!res.ok) throw new Error(`Clouds tile: HTTP ${res.status}`)
    const bitmap = await createImageBitmap(await res.blob())
    const canvas: OffscreenCanvas | HTMLCanvasElement = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(bitmap.width, bitmap.height)
      : Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height })
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null
    if (!ctx) throw new Error('Clouds tile: no canvas')
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
    cloudPixels(img.data)
    ctx.putImageData(img, 0, 0)
    const blob = 'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type: 'image/png' })
      : await new Promise<Blob>((resolve, reject) => (canvas as HTMLCanvasElement).toBlob(b => (b ? resolve(b) : reject(new Error('Clouds tile: no PNG'))), 'image/png'))
    return { data: await blob.arrayBuffer() }
  })
}

/** "16:00 UTC" and how long ago, for the layer's note */
export function cloudsTimeLabel(time: string, now = Date.now()): string {
  const t = Date.parse(time)
  if (!Number.isFinite(t)) return ''
  const d = new Date(t)
  const hhmm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`
  const mins = Math.max(0, Math.round((now - t) / 60_000))
  const ago = mins < 90 ? `${mins} minutes ago` : `${Math.round(mins / 60)} hours ago`
  return `Clouds at ${hhmm}, ${ago}`
}
