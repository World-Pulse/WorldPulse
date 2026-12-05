/**
 * Privacy-safe counters (Nov 30, 2026; the map roadmap's "Privacy-safe counters: daily totals only, no cookies or
 * personal data"): how often readers use what the roadmap ships, so each upgrade has the number that shows whether it
 * worked (the tracker's last column). The website asks POST /api/v1/public/count/<name> when a reader copies a post's
 * text or saves its picture, opens a dot on the map or a story from it, or turns a map layer on
 * (apps/web/src/lib/counts.ts).
 *
 * Kept in Redis as a hash per UTC day, count:<YYYY-MM-DD>: name → count, for 400 days; /ops-status.json shows the
 * last 8 days (scripts/ops-status.sh, pipeline.uses). The name is all that is counted, and only the names listed
 * here: no cookie, address, identifier or user agent is kept, nor which page or story. Only readers' browsers on
 * world-pulse.io pages count, and never WorldPulse's own checks, so checking a number never moves it.
 */
import type Redis from 'ioredis'

export const COUNTS_KEEP_S = 400 * 86_400

export const countsKey = (now = new Date()): string => `count:${now.toISOString().slice(0, 10)}`

/** The pages a share menu is on (share.copy.<page>, share.picture.<page>) */
export const SHARE_PAGES = ['story', 'country', 'entity', 'entities', 'under-reported', 'week', 'day', 'map', 'other'] as const

/**
 * The map's layers (map.layer.<key>), by the keys its share links use (apps/web/src/lib/map-permalink.ts, LayerKey,
 * and lib/map-overlays.ts, OVERLAY_KEYS). A layer missing here is not counted; apps/web's counts test checks the two
 * lists agree.
 */
export const MAP_LAYERS = [
  'wind', 'heat', 'timeline', 'adsb', 'ships', 'cameras', 'naval', 'carriers', 'threats', 'jamming', 'hazards', 'sat',
  'country-risk', 'conflict', 'commodities', 'economy', 'price-moves', 'travel', 'under-reported',
  'protests', 'outbreaks', 'displacement', 'displaced', 'outages', 'cable-landings', 'ai-dc', 'nuclear', 'bases',
  'spaceports', 'satellites', 'shipping-news', 'airports', 'ports', 'power', 'storms', 'aurora', 'disaster-maps',
  'clouds',
] as const

/**
 * What the map counts:
 *   map.visit   the map opened (once a visit)
 *   map.dot     a dot opened: a story's pin, a ship, a plane, a camera, a quake… (once a visit: visits that opened one)
 *   map.dots    every dot opened
 *   map.story   a story opened from the map (a link to /signals/<id> on it)
 *   map.crisis  a crisis page opened from the map's under-reported layer (/under-reported or a country's page)
 * and since Dec 1, 2026, the roadmap's 3D, satellites and follow rows:
 *   map.tilt        the map tilted into 3D with planes, ships or satellites on (once a visit: visitors who tilt it)
 *   map.sat         a satellite opened (its pop-up, flat or in 3D)
 *   map.follow      a plane, ship or satellite followed
 *   map.follow-sat  a satellite followed
 */
export const MAP_EVENTS = ['visit', 'dot', 'dots', 'story', 'crisis', 'tilt', 'sat', 'follow', 'follow-sat'] as const

/**
 * What a story's page counts (Dec 1, 2026):
 *   story.passes  the satellite passes over its place opened
 */
export const STORY_EVENTS = ['passes'] as const

export const COUNT_NAMES: ReadonlySet<string> = new Set([
  ...SHARE_PAGES.flatMap(p => [`share.copy.${p}`, `share.picture.${p}`]),
  ...MAP_EVENTS.map(e => `map.${e}`),
  ...MAP_LAYERS.map(k => `map.layer.${k}`),
  ...STORY_EVENTS.map(e => `story.${e}`),
])

export function isCountName(name: unknown): name is string {
  return typeof name === 'string' && COUNT_NAMES.has(name)
}

/** Count one use (true when counted); never fails the request (a Redis error is ignored) */
export async function countUse(redis: Pick<Redis, 'multi'>, name: string, now = new Date()): Promise<boolean> {
  if (!isCountName(name)) return false
  try {
    const key = countsKey(now)
    await redis.multi().hincrby(key, name, 1).expire(key, COUNTS_KEEP_S).exec()
    return true
  } catch {
    return false
  }
}
