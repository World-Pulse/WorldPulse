/**
 * Who's in the news (Oct 13, 2026): the people, places and organisations
 * named in the most reports in the last 7 days, for world-pulse.io/entities,
 * the index of the entity pages (lib/entity-profile.ts). One pass over the
 * last 14 days of reports naming each entity, kept for 30 minutes and then
 * remade in the background while the kept one is served (lib/swr-cache.ts):
 * the pass took over 5 seconds by Oct 15, 2026, and /entities answered 500.
 */

import { staleWhileRevalidate } from './swr-cache'
import { longQuery } from './long-query'

export interface DirectoryEntity {
  id: string
  type: string
  name: string
  last24h: number
  last7d: number
  previous7d: number
  /** how many times more than the 7 days before; null with fewer than 3 reports before */
  change: number | null
}

export interface DirectoryGroup {
  key: 'people' | 'places' | 'organisations' | 'more'
  label: string
  entities: DirectoryEntity[]
}

export interface EntityDirectory {
  groups: DirectoryGroup[]
  /** entities named in 3 or more reports in the last 7 days */
  total: number
  generatedAt: string
}

/** Entities listed per group */
export const PER_GROUP = 30
/** Reports in 7 days to be listed at all (as the sitemap: a page worth reading) */
export const MIN_REPORTS = 3

const CACHE_KEY = 'kg:api:directory:v2'
const CACHE_TTL = 1_800
/** Seconds the pass may take (off the request path) */
const QUERY_SECONDS = 120

const GROUPS: Array<{ key: DirectoryGroup['key']; label: string; types: string[] | null }> = [
  { key: 'people', label: 'People', types: ['person'] },
  { key: 'places', label: 'Places', types: ['location'] },
  { key: 'organisations', label: 'Organizations', types: ['organisation'] },
  { key: 'more', label: 'Events, laws, commodities and technology', types: null },
]

/** Rows of counts → the page's groups, most named first */
export function directoryGroups(rows: Array<Omit<DirectoryEntity, 'change'>>, perGroup = PER_GROUP): DirectoryGroup[] {
  const listed = rows
    .filter(r => r.last7d >= MIN_REPORTS && r.name.trim() !== '')
    .map(r => ({
      ...r,
      name: r.name.trim(),
      change: r.previous7d >= 3 ? Math.round((r.last7d / r.previous7d) * 10) / 10 : null,
    }))
    .sort((a, b) => b.last7d - a.last7d || b.last24h - a.last24h || a.name.localeCompare(b.name))
  const typed = new Set(GROUPS.flatMap(g => g.types ?? []))
  return GROUPS.map(g => ({
    key: g.key,
    label: g.label,
    entities: listed.filter(r => (g.types ? g.types.includes(r.type) : !typed.has(r.type))).slice(0, perGroup),
  }))
}

/** The directory: the kept one at once, remade in the background every 30 minutes */
export function entityDirectory(): Promise<EntityDirectory> {
  return staleWhileRevalidate(CACHE_KEY, { freshSeconds: CACHE_TTL, staleSeconds: 24 * 3_600, lockSeconds: 2 * QUERY_SECONDS }, makeDirectory)
}

async function makeDirectory(): Promise<EntityDirectory> {
  const now = Date.now()
  const day = new Date(now - 86_400_000).toISOString()
  const week = new Date(now - 7 * 86_400_000).toISOString()
  const fortnight = new Date(now - 14 * 86_400_000).toISOString()
  // Counted from the links table's (signal_at, entity_id) index (Dec 2, 2026: lib/entity-links.ts); it unpacked every
  // entity's whole list of reports and matched each id with signals as text, as GET /trending and /sitemap did
  const result = await longQuery(QUERY_SECONDS, trx => trx.raw(
    `SELECT n.id, n.type, n.canonical_name AS name, c.last24h, c.last7d, c.previous7d
       FROM (SELECT entity_id,
                    count(*) FILTER (WHERE signal_at >= ?)::int AS last24h,
                    count(*) FILTER (WHERE signal_at >= ?)::int AS last7d,
                    count(*) FILTER (WHERE signal_at <  ?)::int AS previous7d
               FROM entity_signals
              WHERE signal_at >= ?
              GROUP BY entity_id
             HAVING count(*) FILTER (WHERE signal_at >= ?) >= ?) c
       JOIN entity_nodes n ON n.id = c.entity_id
      WHERE n.last_seen >= ?`,
    [day, week, week, fortnight, week, MIN_REPORTS, week],
  ))
  const rows = ((result.rows ?? []) as Array<Record<string, unknown>>).map(r => ({
    id: String(r.id),
    type: String(r.type ?? ''),
    name: String(r.name ?? ''),
    last24h: Number(r.last24h) || 0,
    last7d: Number(r.last7d) || 0,
    previous7d: Number(r.previous7d) || 0,
  }))
  return {
    groups: directoryGroups(rows),
    total: rows.filter(r => r.last7d >= MIN_REPORTS).length,
    generatedAt: new Date(now).toISOString(),
  }
}
