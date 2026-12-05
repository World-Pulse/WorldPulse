/**
 * Click a dot (Nov 30, 2026; the map roadmap's "Click any dot to see the verified stories there"): a ship, a plane, a
 * camera, a quake or any other dot on the map opens with the verified stories near it, from the stories the map has
 * loaded for its time window. Other maps' dots are raw feeds; ours lead to what outlets have confirmed. Pure
 * functions (the page puts the section in the dot's pop-up), so they are tested without a map.
 */

import { escapeHtml, timeAgo } from './map-utils'

export interface NearbyPoint {
  id: string
  title: string
  lat: number
  lng: number
  status: string
  location_name: string | null
  created_at: string
  category?: string
}

export interface NearbyStory<T extends NearbyPoint = NearbyPoint> { point: T; km: number }

/** At most this many stories in a pop-up */
export const NEARBY_MAX = 3

/** How far "near" reaches at a zoom: a region when most of the world shows, a city's surroundings close in */
export function nearbyRadiusKm(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom < 5) return 300
  if (zoom < 7) return 150
  return 75
}

const EARTH_KM = 6371
const rad = (d: number) => (d * Math.PI) / 180

/** Distance along the Earth's surface, in km */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = rad(lat2 - lat1)
  const dLng = rad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)))
}

/** A place as MapLibre gives it ({ lng, lat }) or as a GeoJSON point ([lng, lat]) */
export function lngLatOf(at: unknown): { lng: number; lat: number } | null {
  const pair = Array.isArray(at) ? { lng: Number(at[0]), lat: Number(at[1]) }
    : at && typeof at === 'object' ? { lng: Number((at as { lng?: unknown }).lng), lat: Number((at as { lat?: unknown }).lat) }
      : null
  if (!pair || !Number.isFinite(pair.lng) || !Number.isFinite(pair.lat) || Math.abs(pair.lat) > 90) return null
  return pair
}

/**
 * What a dot is about, so the stories on its subject come first: by a tanker in the Strait of Hormuz, the tankers hit
 * there before the politics of the towns on its shores. Words in English mostly (the stories' own languages vary: a
 * Turkish "petrol tankeri" still says tanker), and for some subjects the stories' categories too.
 */
export type NearbyTopic = 'sea' | 'air' | 'hazard' | 'strike' | 'signal'
const TOPIC_WORDS: Record<NearbyTopic, RegExp> = {
  sea: /tanker|\bships?\b|vessel|\bboats?\b|ferry|strait|\bports?\b|harbou?r|\bnav(?:y|al)\b|maritime|cargo|freight|shipping|houthi|\bcanal\b|coast ?guard/i,
  air: /\bplanes?\b|aircraft|\bjets?\b|flight|airport|airline|air ?force|airspace|drone|helicopter|pilot/i,
  hazard: /earthquake|quake|tremor|tsunami|volcan|eruption|landslide|flood|wildfire|storm|cyclone|hurricane|typhoon|heat ?wave/i,
  strike: /missile|drone|rocket|air ?strike|airstrike|\bstrikes?\b|attack|air ?raid|shell(?:ing|ed)|intercept|explosion|blast/i,
  signal: /\bgps\b|gnss|jamm|spoof|navigation|electronic warfare/i,
}
const TOPIC_CATEGORIES: Partial<Record<NearbyTopic, readonly string[]>> = { hazard: ['disaster', 'climate'] }

/** Whether a story is on the dot's subject */
export function onTopic(p: Pick<NearbyPoint, 'title' | 'category'>, topic: NearbyTopic | undefined): boolean {
  if (!topic) return false
  return TOPIC_WORDS[topic].test(p.title) || (!!p.category && (TOPIC_CATEGORIES[topic] ?? []).includes(p.category))
}

/** The subject of a newer layer's dots (lib/map-overlays.ts keys), when it has one */
export function overlayTopic(key: unknown): NearbyTopic | undefined {
  switch (key) {
    case 'ports': case 'shipping-news': case 'cable-landings': return 'sea'
    case 'airports': return 'air'
    case 'storms': case 'disaster-maps': return 'hazard'
    case 'bases': return 'strike'
    default: return undefined
  }
}

/**
 * The verified stories within radiusKm of a place: those on the dot's subject first (`topic`), then the nearest, the
 * newest first among those about as near (within 5 km of each other: the stories pinned on one town), one per
 * headline, at most `max`. `skipId`: the dot's own story.
 */
export function nearbyVerified<T extends NearbyPoint>(
  points: readonly T[], lng: number, lat: number, radiusKm: number, max = NEARBY_MAX, skipId?: string, topic?: NearbyTopic,
): NearbyStory<T>[] {
  const found: Array<NearbyStory<T> & { on: boolean }> = []
  for (const p of points) {
    if (p.status !== 'verified' || p.id === skipId || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue
    const km = distanceKm(lat, lng, p.lat, p.lng)
    if (km <= radiusKm) found.push({ point: p, km, on: onTopic(p, topic) })
  }
  const when = (s: NearbyStory<T>) => Date.parse(s.point.created_at) || 0
  found.sort((a, b) => (Number(b.on) - Number(a.on)) || (Math.floor(a.km / 5) - Math.floor(b.km / 5)) || (when(b) - when(a)))
  const seen = new Set<string>()
  const out: NearbyStory<T>[] = []
  for (const s of found) {
    const headline = s.point.title.trim().toLowerCase()
    if (!headline || seen.has(headline)) continue
    seen.add(headline)
    out.push({ point: s.point, km: s.km })
    if (out.length >= max) break
  }
  return out
}

/** "under 5 km", "40 km", "1,200 km" */
export function distanceText(km: number): string {
  if (km < 5) return 'under 5 km'
  const rounded = km < 100 ? Math.round(km / 5) * 5 : Math.round(km / 10) * 10
  return `${rounded.toLocaleString('en-US')} km`
}

const GREEN = '#00e676'

/**
 * The pop-up's section: the verified stories near the dot, each linking to its story, or a line saying there are
 * none within reach in the map's time window ("last 24 hours"). On an embedded map a story opens on WorldPulse in a
 * new tab, as the embed's own pins do.
 */
export function nearbyHtml(items: readonly NearbyStory[], o: { radiusKm: number; windowLabel: string; embedOrigin?: string }): string {
  const head = `<div style="font:700 10px/1 monospace;letter-spacing:1.2px;color:${GREEN};margin:10px 0 6px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08)">✓ VERIFIED NEAR HERE</div>`
  if (items.length === 0) {
    return `<div data-nearby="none">${head}<div style="font:11px/1.4 system-ui;color:#8892a4;max-width:260px">No verified stories within ${escapeHtml(o.radiusKm)} km in the ${escapeHtml(o.windowLabel)}.</div></div>`
  }
  const rows = items.map(({ point: p, km }) => {
    const id = encodeURIComponent(p.id)
    const href = o.embedOrigin ? `${o.embedOrigin}/signals/${id}?utm_source=embed&amp;utm_campaign=map` : `/signals/${id}`
    const target = o.embedOrigin ? ' target="_blank" rel="noopener"' : ''
    const title = p.title.length > 90 ? `${p.title.slice(0, 89)}…` : p.title
    const meta = [p.location_name, distanceText(km), timeAgo(p.created_at)].filter(Boolean).map(escapeHtml).join(' · ')
    return `<a href="${href}"${target} data-nearby-story style="display:block;padding:5px 0;text-decoration:none;max-width:260px">`
      + `<span style="display:block;font:600 12px/1.35 system-ui;color:#e2e6f0">${escapeHtml(title)}</span>`
      + `<span style="display:block;font:10px/1.4 monospace;color:#8892a4;margin-top:2px">${meta}</span></a>`
  }).join('')
  return `<div data-nearby="${items.length}">${head}${rows}</div>`
}
