/**
 * A news feed for other maps (Nov 30, 2026; the map roadmap's "News feed for Cheyenne and other OSINT maps"):
 * WorldPulse's verified stories that have a place, as GeoJSON any map can load (GET /api/v1/public/map-feed). Each
 * story is a point with its headline, how many independent outlets reported it, its place and its page on WorldPulse,
 * so a map that shows them shows where they come from and links back. Its links carry utm_source=map-feed, so the
 * readers other maps send are counted (scripts/readers.py), and the calls themselves are counted as use from
 * outside (lib/outside-use.ts). Open to every website (lib/cors-policy.ts: /api/v1/public/ is a public read).
 */

export const MAP_FEED_HOURS = 24
export const MAP_FEED_HOURS_MAX = 72
export const MAP_FEED_LIMIT = 500
export const MAP_FEED_LIMIT_MAX = 1000
export const MAP_FEED_SITE = 'https://world-pulse.io'

export interface MapFeedRow {
  id: unknown
  title: unknown
  category: unknown
  severity: unknown
  location_name: unknown
  country_code: unknown
  source_count: unknown
  created_at: unknown
  lng: unknown
  lat: unknown
}

export interface MapFeedFeature {
  type: 'Feature'
  id: string
  geometry: { type: 'Point'; coordinates: [number, number] }
  properties: {
    title: string
    category: string | null
    severity: string | null
    outlets: number
    place: string | null
    country: string | null
    published_at: string | null
    url: string
    source: 'WorldPulse'
  }
}

/** A whole number between min and max, else the default */
export function boundedNumber(v: unknown, fallback: number, min: number, max: number): number {
  if (v === undefined || v === null || v === '') return fallback
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null)
/** A number, or NaN for nothing at all (Number(null) is 0, a real place) */
const coord = (v: unknown): number => (v === null || v === undefined || v === '' ? Number.NaN : Number(v))

/** One story as a GeoJSON point, or null without a usable place or headline */
export function mapFeedFeature(row: MapFeedRow): MapFeedFeature | null {
  const lng = coord(row.lng), lat = coord(row.lat)
  const id = row.id === null || row.id === undefined ? '' : String(row.id)
  const title = text(row.title)
  if (!id || !title || !Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  // a point at 0,0 is a place that was never found, not the Gulf of Guinea
  if (lng === 0 && lat === 0) return null
  const at = row.created_at instanceof Date ? row.created_at.toISOString() : text(row.created_at)
  const code = text(row.country_code)
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: [Math.round(lng * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5] },
    properties: {
      title,
      category: text(row.category),
      severity: text(row.severity),
      // independent outlets (an outlet's sister sites and word-for-word wire copies count once)
      outlets: Math.max(1, Math.round(Number(row.source_count ?? 1)) || 1),
      place: text(row.location_name),
      country: code && /^[A-Za-z]{2}$/.test(code) ? code.toUpperCase() : null,
      published_at: at,
      url: `${MAP_FEED_SITE}/signals/${encodeURIComponent(id)}?utm_source=map-feed&utm_medium=feed`,
      source: 'WorldPulse',
    },
  }
}

export interface MapFeed {
  type: 'FeatureCollection'
  name: string
  attribution: string
  generated_at: string
  hours: number
  count: number
  features: MapFeedFeature[]
}

/** The feed: the stories that have a usable place, newest first, as the query gave them */
export function mapFeed(rows: readonly MapFeedRow[], hours: number, now = new Date()): MapFeed {
  const features = rows.map(mapFeedFeature).filter((f): f is MapFeedFeature => f !== null)
  return {
    type: 'FeatureCollection',
    name: 'WorldPulse verified stories',
    attribution: 'WorldPulse (world-pulse.io): stories verified by independent outlets',
    generated_at: now.toISOString(),
    hours,
    count: features.length,
    features,
  }
}
