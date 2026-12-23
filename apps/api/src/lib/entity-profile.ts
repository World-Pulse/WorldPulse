/**
 * One page per person, place or organisation in the knowledge graph (Devon,
 * Oct 12, 2026: "the knowledge tree brings in a lot of value, how can we
 * enhance that?"). GET /api/v1/knowledge-graph/entities/:id/profile answers
 * what the page at world-pulse.io/entities/<name>-<id> shows:
 *
 *   - the entity: its name and kind (not its stored aliases: the old rules
 *     saved fragments like "After Iran Rejects" as names for Iran);
 *   - activity: reports naming it in the last 24 hours and 7 days, and per day
 *     for 30 days (UTC), from the reports' own times;
 *   - stories: the stories naming it in the last 14 days that two or more
 *     outlets reported, ranked as the home page ranks stories;
 *   - latest: its newest reports, for entities few outlets cover;
 *   - connections: the entities named in the same reports in the last 30
 *     days, most shared reports first.
 *
 * GET .../entities/:id/with/:other answers the stories naming both, so a
 * reader can see why two entities are connected.
 *
 * Reads the links table (entity_signals: one row per report and name, Dec 2,
 * 2026, lib/entity-links.ts) and signals. Until then it read the entity's whole
 * list of reports (entity_nodes.signal_ids) and looked each one up by id: the
 * United States' list held about 40,000. Each answer is fresh for an hour and
 * then served while one process remakes it (lib/swr-cache.ts), for up to 6 hours.
 *
 * Oct 20, 2026: the busiest entities' pages answered 500 (Anwar Ibrahim, the
 * African Union, then Iran, Russia, Ukraine, the United States and Donald
 * Trump). Two parts passed the pool's 5 seconds as the data grew: the "named
 * with" list, which compares every entity in the graph with the entity's own
 * reports (entity_nodes.signal_ids has no index), and the stories list, whose
 * biggest stories have hundreds of reports. Each now runs under its own limit
 * (lib/long-query.ts) and gives up without failing the page:
 *   - a first view (nothing kept yet) gets a quick profile, its slow parts
 *     cut off in time for the website's 10-second wait (lib/server-fetch.ts);
 *     when anything was cut off it is kept as already due, so the full one is
 *     made at once in the background;
 *   - the full profile, made in the background, may take its time.
 */

import type { Knex } from 'knex'
import { db } from '../db/postgres'
import { redis } from '../db/redis'
import { logger } from './logger'
import { longQuery } from './long-query'
import { staleWhileRevalidate } from './swr-cache'
import { storiesOfSignals } from '../routes/stories'
import { signalsHaveStoryIds } from './stories'
import type { ListedStory } from './story-list'
import { entityReportIds, sharedReportIds } from './entity-links'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY_MS = 86_400_000
// an hour (it was 10 minutes) before a view remakes it in the background: the traffic test of Nov 8, 2026 found
// these remakes the heaviest work on the 2-processor server
export const PROFILE_TTL = 3_600
export const ACTIVITY_DAYS = 30
export const STORY_DAYS = 14
const STORIES_SHOWN = 10
const LATEST_SHOWN = 8
const CONNECTIONS_SHOWN = 12
/** "Named with" reads at most this many of the entity's newest reports (its cost grows with them) */
export const CONNECTION_REPORTS = 100
/**
 * How long the two slow parts may take (the pool's limit is 5 seconds). QUICK
 * is a first view's: both run side by side and give up in time for the
 * website's 10-second wait. FULL is the background remake's.
 */
export const QUICK = { stories: 6, connections: 6 } as const
export const FULL = { stories: 25, connections: 20 } as const
export type Limits = { readonly stories: number; readonly connections: number }
/** (kept for the tests and the "named with" default) */
export const CONNECTION_SECONDS = QUICK.connections
/** A profile is served while one process remakes it for this long after its 10 minutes */
const PROFILE_STALE_S = 6 * 3_600

export interface EntityProfile {
  entity: {
    id: string
    type: string
    name: string
    firstSeen: string | null
    lastSeen: string | null
  }
  activity: {
    last24h: number
    previous24h: number
    last7d: number
    /** One entry per UTC day, oldest first, ACTIVITY_DAYS of them (zero days included) */
    daily: Array<{ day: string; n: number }>
  }
  stories: ListedStory[]
  /** Newest reports naming it that aren't part of a story listed above */
  latest: Array<{ id: string; title: string; category: string | null; severity: string | null; place: string | null; verified: boolean; createdAt: string }>
  connections: Array<{ id: string; type: string; name: string; shared: number }>
  /**
   * The countries its reports of the last COUNTRY_DAYS are placed in, most first (Dec 17, 2026; Devon, Dec 16: "Let's
   * go for all 6", item 1: where each one is reported). Missing from profiles kept before then, and empty when the
   * count gave up: a nicety, never a reason to remake the profile.
   */
  countries?: Array<{ code: string; n: number }>
}

/** The countries part's rows as the profile keeps them: two-letter codes with a count, at most COUNTRIES_SHOWN */
export function countriesOf(rows: Array<Record<string, unknown>> | null): Array<{ code: string; n: number }> {
  return (rows ?? [])
    .map(r => ({ code: String(r.code ?? '').toUpperCase(), n: Number(r.n) || 0 }))
    .filter(c => /^[A-Z]{2}$/.test(c.code) && c.n > 0)
    .slice(0, COUNTRIES_SHOWN)
}

/** The countries part: how far back, and how many shown */
export const COUNTRY_DAYS = 7
export const COUNTRIES_SHOWN = 8
/** Seconds the countries part may take: under the quick limit, so a first view isn't kept waiting for it */
const COUNTRY_SECONDS = 4

type Row = Record<string, unknown>
const rowsOf = (result: unknown): Row[] => ((result as { rows?: Row[] } | undefined)?.rows ?? [])
const iso = (v: unknown): string | null => {
  if (!v) return null
  const d = new Date(v as string | Date)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** The report ids an entity row points at: well-formed, lowercase, each once */
export function mentionIds(signalIds: unknown): string[] {
  if (!Array.isArray(signalIds)) return []
  return [...new Set(signalIds.filter((v): v is string => typeof v === 'string' && UUID_RE.test(v)).map(v => v.toLowerCase()))]
}

/** ACTIVITY_DAYS UTC days ending today, each with its count (missing days are 0) */
export function dailySeries(counts: Map<string, number>, now = Date.now()): Array<{ day: string; n: number }> {
  const out: Array<{ day: string; n: number }> = []
  const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate())
  for (let i = ACTIVITY_DAYS - 1; i >= 0; i--) {
    const day = new Date(today - i * DAY_MS).toISOString().slice(0, 10)
    out.push({ day, n: counts.get(day) ?? 0 })
  }
  return out
}

async function cached<T>(key: string, build: () => Promise<T>): Promise<T> {
  const hit = await redis.get(key).catch(() => null)
  if (hit) {
    try { return JSON.parse(hit) as T } catch { /* rebuild */ }
  }
  const value = await build()
  redis.setex(key, PROFILE_TTL, JSON.stringify(value)).catch(() => {})
  return value
}

/** The newest reports among `ids`, leaving out those of the stories already listed (`skipStories`: story keys) */
async function latestReports(ids: string[], skipStories: Set<string> = new Set()): Promise<EntityProfile['latest']> {
  return latestOf(await latestRows(ids), skipStories)
}

/** The newest reports among `ids` (with their story), read on `q` */
async function latestRows(ids: string[], q: Knex | Knex.Transaction = db): Promise<Row[]> {
  if (ids.length === 0) return []
  const storyKey = await signalsHaveStoryIds() ? 'COALESCE(story_id, id)::text' : 'id::text'
  return rowsOf(await q.raw(`
    SELECT id::text AS id, ${storyKey} AS story_key, title, category::text AS category, severity::text AS severity,
           location_name, status::text AS status, created_at
      FROM signals
     WHERE id = ANY(?::uuid[]) AND status IN ('verified', 'pending')
     ORDER BY created_at DESC
     LIMIT ?
  `, [ids, LATEST_SHOWN + 12]))
}

/** Those rows as the page lists them, leaving out the reports of the stories already listed */
function latestOf(rows: Row[], skipStories: Set<string> = new Set()): EntityProfile['latest'] {
  return rows.flatMap(r => {
    const createdAt = iso(r.created_at)
    if (!createdAt || typeof r.title !== 'string' || r.title.trim() === '') return []
    if (skipStories.has(String(r.story_key))) return []
    return [{
      id: String(r.id),
      title: r.title.trim(),
      category: (r.category as string | null) ?? null,
      severity: (r.severity as string | null) ?? null,
      place: typeof r.location_name === 'string' && r.location_name.trim() ? r.location_name.trim() : null,
      verified: r.status === 'verified',
      createdAt,
    }]
  }).slice(0, LATEST_SHOWN)
}

/**
 * The entities named in the same reports as this one in the last 30 days,
 * most shared reports first. Only the entity's newest CONNECTION_REPORTS
 * reports count. Both steps read the links table's indexes: the entity's
 * newest reports, then the names of each (Dec 2, 2026; it compared every
 * entity's whole list of reports with them). On a timeout or any failure, an
 * empty list: the rest of the page still shows.
 */
export async function connectionsOf(id: string, since: Date, seconds: number = CONNECTION_SECONDS): Promise<Row[] | null> {
  try {
    return rowsOf(await longQuery(seconds, trx => trx.raw(`
      WITH mine AS (
        SELECT signal_id
          FROM entity_signals
         WHERE entity_id = ? AND signal_at >= ?
         ORDER BY signal_at DESC
         LIMIT ?
      )
      SELECT n.id, n.type, n.canonical_name AS name, count(*)::int AS shared
        FROM mine m
        JOIN entity_signals es ON es.signal_id = m.signal_id AND es.entity_id <> ?
        JOIN entity_nodes n ON n.id = es.entity_id
       GROUP BY n.id, n.type, n.canonical_name
       ORDER BY shared DESC, n.canonical_name
       LIMIT ?
    `, [id, since, CONNECTION_REPORTS, id, CONNECTIONS_SHOWN])))
  } catch (err) {
    logger.warn({ err, entity: id, seconds }, 'Entity profile: "named with" list gave up, page shown without it')
    return null
  }
}

/** One part of the profile under its own limit; null when it gave up (the page shows without it) */
async function timed<T>(id: string, what: string, seconds: number, run: (trx: Knex.Transaction) => Promise<T>): Promise<T | null> {
  try {
    return await longQuery(seconds, run)
  } catch (err) {
    logger.warn({ err, entity: id, seconds }, `Entity profile: ${what} gave up, page shown without it`)
    return null
  }
}

/** The stories naming it in the last STORY_DAYS under its own limit; null when it gave up */
function storiesOf(id: string, seconds: number, now: number = Date.now()): Promise<ListedStory[] | null> {
  return timed(id, 'stories list', seconds, async trx => {
    const ids = await entityReportIds(trx, id, new Date(now - STORY_DAYS * DAY_MS))
    return ids.length === 0 ? [] : storiesOfSignals(ids, STORY_DAYS * 24, STORIES_SHOWN, trx)
  })
}

/** The entity's newest reports (any age, verified or pending, with their story), its index read newest first */
async function latestOfEntity(id: string, q: Knex | Knex.Transaction = db): Promise<Row[]> {
  const storyKey = await signalsHaveStoryIds() ? 'COALESCE(s.story_id, s.id)::text' : 's.id::text'
  return rowsOf(await q.raw(`
    SELECT s.id::text AS id, ${storyKey} AS story_key, s.title, s.category::text AS category, s.severity::text AS severity,
           s.location_name, s.status::text AS status, s.created_at
      FROM entity_signals es
      JOIN signals s ON s.id = es.signal_id
     WHERE es.entity_id = ? AND s.status IN ('verified', 'pending')
     ORDER BY es.signal_at DESC
     LIMIT ?
  `, [id, LATEST_SHOWN + 12]))
}

const profileKey = (id: string) => `kg:profile:v3:${id}`
const PROFILE_SWR = { freshSeconds: PROFILE_TTL, staleSeconds: PROFILE_STALE_S, lockSeconds: 2 * FULL.stories }

/**
 * Full remakes run in the background, at most this many at once in this
 * process: each holds up to four of the pool's connections for up to 25 s,
 * and a crawler reading many entity pages would otherwise start one per page
 * and tie up the pool. Past the limit a remake is skipped; the kept profile
 * is served, and the next view after it is due tries again.
 */
export const MAX_FULL_BUILDS = 1   // 2 until the traffic test of Nov 8, 2026
let fullBuilds = 0

/** The full profile, made in the background (throws, so nothing is stored, when MAX_FULL_BUILDS are running) */
async function fullProfile(id: string): Promise<EntityProfile | null> {
  if (fullBuilds >= MAX_FULL_BUILDS) throw new Error('full profile remakes busy')
  fullBuilds++
  try {
    return (await buildProfile(id, FULL)).profile
  } finally {
    fullBuilds--
  }
}

/** Everything the entity's page shows, or null when there is no such entity */
export async function entityProfile(id: string): Promise<EntityProfile | null> {
  const key = profileKey(id)
  const kept = await redis.get(key).catch(() => null)
  if (kept) return staleWhileRevalidate(key, PROFILE_SWR, () => fullProfile(id))
  // A first view: the quick profile now. When a slow part was cut off it is
  // kept as already due, so the full one is made at once in the background.
  const { profile, partial } = await buildProfile(id, QUICK)
  const at = partial ? Date.now() - (PROFILE_TTL + 1) * 1000 : Date.now()
  await redis.setex(key, PROFILE_TTL + PROFILE_STALE_S, JSON.stringify({ at, value: profile })).catch(() => {})
  if (partial) void staleWhileRevalidate(key, PROFILE_SWR, () => fullProfile(id)).catch(() => {})
  return profile
}

/** The profile, with each slow part under `limits`; `partial` when one of them gave up */
export async function buildProfile(id: string, limits: Limits): Promise<{ profile: EntityProfile | null; partial: boolean }> {
  const row = rowsOf(await db.raw(`
    SELECT id, type, canonical_name, first_seen, last_seen
      FROM entity_nodes WHERE id = ?
  `, [id]))[0]
  if (!row) return { profile: null, partial: false }
  const name = String(row.canonical_name ?? '').trim()
  const now = Date.now()
  const since = new Date(now - ACTIVITY_DAYS * DAY_MS)

  // Every part side by side, each under its own limit, so a first view
  // answers within the slowest one (Oct 20: Iran's first view still answered
  // 500 once, its activity read cold on the pool's 5 seconds). The activity
  // is counted from the links table's index alone (signal_at is the report's
  // created_at), without looking a report up
  const ACTIVITY_SQL = `
    SELECT to_char(signal_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
           count(*)::int AS n,
           count(*) FILTER (WHERE signal_at >= now() - interval '24 hours')::int AS last24,
           count(*) FILTER (WHERE signal_at >= now() - interval '48 hours'
                              AND signal_at <  now() - interval '24 hours')::int AS prev24,
           count(*) FILTER (WHERE signal_at >= now() - interval '7 days')::int AS last7
      FROM entity_signals
     WHERE entity_id = ? AND signal_at >= ?
     GROUP BY 1
  `
  // Where its reports of the last COUNTRY_DAYS are placed: the links table's index for the entity, each report looked
  // up for its country (a week, not the 30 days of the activity, keeps the busiest entities' count short)
  const COUNTRIES_SQL = `
    SELECT s.country_code AS code, count(*)::int AS n
      FROM entity_signals es
      JOIN signals s ON s.id = es.signal_id
     WHERE es.entity_id = ? AND es.signal_at >= ?
       AND s.country_code ~ '^[A-Z]{2}$'
     GROUP BY 1
     ORDER BY 2 DESC, 1
     LIMIT ?
  `
  const countriesSince = new Date(now - COUNTRY_DAYS * DAY_MS)
  const [activityFound, storiesFound, latestFound, connectionsFound, countriesFound] = await Promise.all([
    timed(id, 'activity', limits.stories, trx => trx.raw(ACTIVITY_SQL, [id, since]).then(rowsOf)),
    storiesOf(id, limits.stories, now),
    timed(id, 'newest reports', limits.stories, trx => latestOfEntity(id, trx)),
    connectionsOf(id, since, limits.connections),
    timed(id, 'countries', Math.min(COUNTRY_SECONDS, limits.stories), trx => trx.raw(COUNTRIES_SQL, [id, countriesSince, COUNTRIES_SHOWN]).then(rowsOf)),
  ])
  const partial = activityFound === null || storiesFound === null || latestFound === null || connectionsFound === null
  const activityRows = activityFound ?? []
  const stories = storiesFound ?? []
  const latest = latestOf(latestFound ?? [], new Set(stories.map(st => st.id)))
  const connectionRows = connectionsFound ?? []

  const perDay = new Map<string, number>()
  let last24h = 0, previous24h = 0, last7d = 0
  for (const r of activityRows) {
    perDay.set(String(r.day), Number(r.n) || 0)
    last24h += Number(r.last24) || 0
    previous24h += Number(r.prev24) || 0
    last7d += Number(r.last7) || 0
  }

  const profile: EntityProfile = {
    entity: {
      id: String(row.id),
      type: String(row.type ?? 'other'),
      name,
      firstSeen: iso(row.first_seen),
      lastSeen: iso(row.last_seen),
    },
    activity: { last24h, previous24h, last7d, daily: dailySeries(perDay, now) },
    stories,
    latest,
    connections: connectionRows.map(r => ({
      id: String(r.id), type: String(r.type ?? 'other'), name: String(r.name ?? ''), shared: Number(r.shared) || 0,
    })).filter(c => c.name !== ''),
    countries: countriesOf(countriesFound),
  }
  return { profile, partial }
}

/** The stories naming both entities (last 30 days), or null when either is unknown */
export async function sharedStories(id: string, other: string): Promise<{ stories: ListedStory[]; latest: EntityProfile['latest'] } | null> {
  const [a, b] = [id, other].sort()
  return cached(`kg:with:v1:${a}:${b}`, async () => {
    const rows = rowsOf(await db.raw(`SELECT id FROM entity_nodes WHERE id = ANY(?)`, [[id, other]]))
    if (rows.length < 2) return null
    const both = await sharedReportIds(db, id, other)
    const stories = await longQuery(QUICK.stories + 3, trx => storiesOfSignals(both, ACTIVITY_DAYS * 24, 8, trx))
    const latest = await latestReports(both, new Set(stories.map(st => st.id)))
    return { stories, latest }
  })
}
