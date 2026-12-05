/**
 * Privacy-safe counters (Nov 30, 2026; the map roadmap's "Privacy-safe counters: daily totals only, no cookies or
 * personal data"): the numbers that show whether each upgrade worked. The page asks the API to add one to the day's
 * total for a name (POST /api/v1/public/count/<name>, apps/api/src/lib/counts.ts) when a reader copies a post's text
 * or saves its picture, opens a dot on the map or a story from it, or turns a map layer on. No cookie is set or sent
 * and nothing about the reader goes with it: no identifier, no page address, no story. "Once a visit" counts are
 * remembered in this tab only (sessionStorage), which never leaves the browser.
 *
 * Automated browsers (navigator.webdriver) are not counted, and the API counts only readers' browsers on
 * world-pulse.io pages, so WorldPulse's own checks never move the numbers.
 */

import { OVERLAY_KEYS } from './map-overlays'
import type { LayerKey } from './map-permalink'

const API = process.env.NEXT_PUBLIC_API_URL || 'https://api.world-pulse.io'

/** The pages a share menu is on */
export const SHARE_PAGES = ['story', 'country', 'entity', 'entities', 'under-reported', 'week', 'day', 'map', 'other'] as const
export type SharePage = (typeof SHARE_PAGES)[number]

/** What the map counts (the API's MAP_EVENTS): visit, dot and tilt once a visit, the rest every time */
export const MAP_EVENTS = ['visit', 'dot', 'dots', 'story', 'crisis', 'tilt', 'sat', 'follow', 'follow-sat'] as const
export type MapEvent = (typeof MAP_EVENTS)[number]

/** What a story's page counts (the API's STORY_EVENTS): its satellite passes opened */
export const STORY_EVENTS = ['passes'] as const
export type StoryEvent = (typeof STORY_EVENTS)[number]

/** The map's layers that aren't lib/map-overlays.ts's, by their share-link keys */
const BASE_LAYERS = [
  'wind', 'heat', 'timeline', 'adsb', 'ships', 'cameras', 'naval', 'carriers', 'threats', 'jamming', 'hazards', 'sat',
  'country-risk', 'conflict', 'commodities', 'economy', 'price-moves', 'travel', 'under-reported', 'clouds',
] as const satisfies readonly LayerKey[]
/** Every map layer, by its share-link key (the API's MAP_LAYERS lists the same: the counts test checks) */
export const MAP_LAYERS: readonly LayerKey[] = [...BASE_LAYERS, ...OVERLAY_KEYS]

export type CountName = `share.copy.${SharePage}` | `share.picture.${SharePage}` | `map.${MapEvent}` | `map.layer.${LayerKey}` | `story.${StoryEvent}`

/** The page a share menu is on, from its address ("/signals/…" → story) */
export function sharePage(path: string): SharePage {
  const p = (path.split(/[?#]/)[0] ?? '').replace(/\/+$/, '') || '/'
  if (/^\/signals\/[^/]+/.test(p)) return 'story'
  if (/^\/countries\/[^/]+/.test(p)) return 'country'
  if (/^\/entities\/[^/]+/.test(p)) return 'entity'
  if (p === '/entities') return 'entities'
  if (p === '/under-reported' || p.startsWith('/under-reported/')) return 'under-reported'
  if (p === '/week' || p.startsWith('/week/')) return 'week'
  if (p.startsWith('/day/')) return 'day'
  if (p === '/map' || p.startsWith('/map/')) return 'map'
  return 'other'
}

/** A layer's count name, or null for a layer the counters don't list */
export function layerCount(key: string): CountName | null {
  return (MAP_LAYERS as readonly string[]).includes(key) ? (`map.layer.${key}` as CountName) : null
}

function automated(): boolean {
  try { return typeof navigator !== 'undefined' && navigator.webdriver === true } catch { return false }
}

/** Add one to today's total for a name; never in the reader's way (no answer is read, failures are ignored) */
export function count(name: CountName): void {
  if (typeof window === 'undefined' || automated()) return
  try {
    void fetch(`${API}/api/v1/public/count/${encodeURIComponent(name)}`, {
      method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true, cache: 'no-store',
    }).catch(() => {})
  } catch { /* a count we can't send is no matter */ }
}

const ONCE_KEY = 'wp-counted'
const sentThisPage = new Set<string>()

/** Count a name once a visit (this tab): the map's "visits that opened a dot" */
export function countOnce(name: CountName): void {
  if (sentThisPage.has(name)) return
  sentThisPage.add(name)
  let seen: unknown = []
  try { seen = JSON.parse(sessionStorage.getItem(ONCE_KEY) ?? '[]') } catch { /* counted once a page instead */ }
  const list = Array.isArray(seen) ? seen.filter((s): s is string => typeof s === 'string') : []
  if (list.includes(name)) return
  try { sessionStorage.setItem(ONCE_KEY, JSON.stringify([...list, name].slice(-100))) } catch { /* ignore */ }
  count(name)
}
