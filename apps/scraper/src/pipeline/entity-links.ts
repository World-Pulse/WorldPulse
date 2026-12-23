/**
 * The reports each person, place and organisation is named in: one row per report and name (Dec 1, 2026).
 *
 * Until now each entity kept one list of every report naming it (entity_nodes.signal_ids), and every new mention
 * rewrote the whole list: the United States' held about 40,000 report ids on Nov 25, more than a thousand mentions
 * an hour each rewrote one, and since mention_count and last_seen change with every mention (both indexed), the list's
 * index (idx_entity_nodes_signal_ids) filed every id of the list again each time. On Dec 1 at 10:15 PM ET the server
 * had a load of 17.6 on its 2 processors and its slowest statement was one of those rewrites (19 s). Devon, Nov 30:
 * "Server overload solution"; Dec 1: "Yes go ahead". The list was meant to stop at 100 (MAX_SIGNAL_IDS_PER_ENTITY),
 * but that LIMIT applies to the single row array_agg returns, never to the array.
 *
 *   entity_signals (entity_id, signal_id, signal_at): signal_at is the report's created_at, so "named in the last 24
 *   hours" is read from this table alone, and a new mention is one small row.
 *
 * Step A: the table, every new mention written to it as well as to the list, and the lists copied in once
 * (backfillEntityLinks, slowed on purpose for the busy server; progress in Redis, shown on /ops-status.json).
 * Step B (Dec 2, 2026), once the copy is done (linksAuthoritative): the API reads this table, the lists stop growing,
 * and their index goes (retireEntityLists). The lists themselves are left as they were, frozen, for now: nothing reads
 * them, and they can be emptied once step B has run for a while.
 */

import { pgPool as db } from '../lib/postgres'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'

export const ENTITY_LINKS_TABLE = 'entity_signals'
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const UUID_SQL = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'

/** The once-only copy of the lists (the scraper's runOnce key) and its progress (read by scripts/ops-status.sh) */
export const BACKFILL_KEY = 'repair:entity-links:2026-12-01'
export const PROGRESS_KEY = `${BACKFILL_KEY}:progress`
const CURSOR_KEY = `${BACKFILL_KEY}:cursor`
/** Set by the scraper's runOnce when the copy has finished */
export const BACKFILL_DONE_KEY = `${BACKFILL_KEY}:done`
/** The once-only retirement of the lists' index (step B) */
export const RETIRE_KEY = 'repair:entity-lists-retired:2026-12-02'
/** The lists' own index, built by the API until step B (apps/api/src/lib/entity-index.ts, removed) */
export const LIST_INDEX = 'idx_entity_nodes_signal_ids'
/**
 * The table's own mark that it holds every entity's reports (its comment, Dec 2, 2026). The runOnce marks in Redis
 * expire after 30 days: without a lasting mark, a scraper started after that would rewrite the lists again and copy
 * them a second time (the first copy took 4 hours on the busy server).
 */
export const COMPLETE_MARK = 'complete since'

/**
 * The table and its indexes. The table is new, so the indexes are built on an empty table (instant); on later starts
 * everything is already there and nothing is done.
 *   - the primary key (entity_id, signal_id): one row per pair, and an entity's reports;
 *   - (signal_id): a report's names (the story page);
 *   - (entity_id, signal_at DESC) INCLUDE (signal_id): an entity's newest reports, read from the index alone;
 *   - (signal_at, entity_id): every entity's count in a window (trending, the directory, the sitemap).
 */
export const ENTITY_LINKS_DDL = [
  `CREATE TABLE IF NOT EXISTS entity_signals (
     entity_id  text        NOT NULL,
     signal_id  uuid        NOT NULL,
     signal_at  timestamptz NOT NULL,
     PRIMARY KEY (entity_id, signal_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_entity_signals_signal ON entity_signals (signal_id)`,
  `CREATE INDEX IF NOT EXISTS idx_entity_signals_entity_at ON entity_signals (entity_id, signal_at DESC) INCLUDE (signal_id)`,
  `CREATE INDEX IF NOT EXISTS idx_entity_signals_at ON entity_signals (signal_at, entity_id)`,
]

let tableReady = false
let authoritative = false
let authoritativeCheckedAt = 0
/** How often the copy's "done" mark is read while it isn't set */
const AUTHORITATIVE_CHECK_MS = 60_000

/** Whether new mentions are written to the table (set once the table exists) */
export function entityLinksReady(): boolean {
  return tableReady
}

/**
 * Whether the links table holds every entity's reports (the copy of the lists has finished): from then on a mention
 * is written to the table only, and the lists are no longer rewritten. Read from Redis at most once a minute until
 * it is set; once set it stays set.
 */
export async function linksAuthoritative(now: number = Date.now()): Promise<boolean> {
  if (authoritative) return true
  if (!tableReady || now - authoritativeCheckedAt < AUTHORITATIVE_CHECK_MS) return false
  authoritativeCheckedAt = now
  try {
    if (await linksMarkedComplete()) {
      authoritative = true
    } else if (await redis.get(BACKFILL_DONE_KEY)) {
      // the copy finished before the table carried its own mark (Dec 2, 2026): mark it now
      await markLinksComplete()
      authoritative = true
    }
  } catch {
    // unreadable: the lists go on growing for another minute, which is still right
  }
  return authoritative
}

/** Whether the table carries its mark (lasting: in the database, not in Redis) */
export async function linksMarkedComplete(): Promise<boolean> {
  const { rows } = await db.query(`SELECT obj_description(to_regclass('public.entity_signals'), 'pg_class') AS c`)
  return String(rows?.[0]?.c ?? '').startsWith(COMPLETE_MARK)
}

export async function markLinksComplete(at: Date = new Date()): Promise<void> {
  await db.query(`COMMENT ON TABLE entity_signals IS '${COMPLETE_MARK} ${at.toISOString()}'`)
}

/**
 * Step B, once: the lists' index goes. It was filed again with every id of an entity's list at every mention of that
 * entity (mention_count and last_seen change at each, and both are indexed, so no update could skip it). Dropped
 * CONCURRENTLY, so reads and writes go on meanwhile, on its own connection without a time limit.
 */
export async function retireEntityLists(): Promise<{ dropped: boolean }> {
  const client = await db.connect()
  try {
    await client.query('SET statement_timeout = 0')
    const found = await client.query(`SELECT 1 FROM pg_class WHERE relname = $1`, [LIST_INDEX])
    if ((found.rows ?? []).length === 0) return { dropped: false }
    await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${LIST_INDEX}`)
    return { dropped: true }
  } finally {
    await client.query('RESET statement_timeout').catch(() => {})
    client.release()
  }
}

/** Creates the table and its indexes when missing; true when it is there */
export async function ensureEntityLinksTable(): Promise<boolean> {
  try {
    for (const sql of ENTITY_LINKS_DDL) await db.query(sql)
    tableReady = true
  } catch (err) {
    logger.warn({ err }, 'Entity links table not ready: mentions are kept in the lists only for now')
  }
  return tableReady
}

/**
 * One mention: the report joins the entity's rows (nothing happens when the pair is there already). signal_at is the
 * stored report's own created_at (the time handed over has milliseconds only), else the time handed over.
 */
export async function linkMention(entityId: string, signalId: string, signalAt: string): Promise<void> {
  if (!tableReady || !UUID_RE.test(signalId)) return
  try {
    await db.query(
      `INSERT INTO entity_signals (entity_id, signal_id, signal_at)
       VALUES ($1, $2::uuid, coalesce((SELECT created_at FROM signals WHERE id = $2::uuid), $3::timestamptz))
       ON CONFLICT DO NOTHING`,
      [entityId, signalId, signalAt],
    )
  } catch (err) {
    logger.debug({ err, entityId, signalId }, 'Entity link not written (the copy of the lists adds it)')
  }
}

/** Several reports for one entity at once, each with its own time (the re-link repairs); how many were new */
export async function linkReports(entityId: string, reportIds: string[]): Promise<number> {
  const ids = [...new Set(reportIds.filter(id => UUID_RE.test(id)).map(id => id.toLowerCase()))]
  if (!tableReady || ids.length === 0) return 0
  try {
    const result = await db.query(
      `INSERT INTO entity_signals (entity_id, signal_id, signal_at)
       SELECT $1, s.id, s.created_at FROM signals s WHERE s.id = ANY($2::uuid[])
       ON CONFLICT DO NOTHING`,
      [entityId, ids],
    )
    return Number(result?.rowCount ?? 0)
  } catch (err) {
    logger.debug({ err, entityId }, 'Entity links not written (the copy of the lists adds them)')
    return 0
  }
}

/**
 * Entities folded into one (pipeline/entity-cleanup.ts): their reports become the kept entity's, and the rows of the
 * entities deleted go with them.
 */
export async function moveLinks(fromIds: string[], toId: string): Promise<void> {
  const from = fromIds.filter(id => id !== toId)
  if (!tableReady || from.length === 0) return
  await db.query(
    `INSERT INTO entity_signals (entity_id, signal_id, signal_at)
     SELECT $2, signal_id, signal_at FROM entity_signals WHERE entity_id = ANY($1::text[])
     ON CONFLICT DO NOTHING`,
    [from, toId],
  )
}

export async function dropLinks(entityIds: string[]): Promise<void> {
  if (!tableReady || entityIds.length === 0) return
  await db.query('DELETE FROM entity_signals WHERE entity_id = ANY($1::text[])', [entityIds])
}

// ─── Reading an entity's reports (Dec 13, 2026) ─────────────────────────────

/** How many report ids a node read from the graph carries in `signal_ids`: its newest (the API's NODE_REPORT_IDS) */
export const NODE_REPORT_IDS = 100
/** entity_nodes' columns without the old list, which stopped growing on Dec 2 and can be over a megabyte per row */
export const NODE_COLUMNS = 'id, type, canonical_name, aliases, first_seen, last_seen, mention_count, metadata'

/**
 * Each entity's newest `limit` report ids, newest first, from the table's (entity_id, signal_at DESC) index. The API's
 * recentReportIds (apps/api/src/lib/entity-links.ts, step B) reads them the same way.
 */
export async function recentReportIds(entityIds: string[], limit: number = NODE_REPORT_IDS): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  const ids = [...new Set(entityIds)]
  if (ids.length === 0) return out
  const { rows } = await db.query(
    `SELECT w.id, l.ids
       FROM unnest($1::text[]) AS w(id)
       CROSS JOIN LATERAL (
         SELECT array_agg(x.signal_id::text ORDER BY x.signal_at DESC) AS ids
           FROM (SELECT signal_id, signal_at FROM entity_signals
                  WHERE entity_id = w.id ORDER BY signal_at DESC LIMIT $2) x
       ) l`,
    [ids, limit],
  )
  for (const r of (rows ?? []) as Array<{ id: unknown; ids: unknown }>) {
    out.set(String(r.id), Array.isArray(r.ids) ? r.ids.map(String) : [])
  }
  return out
}

// ─── The copy of the lists (step A, once) ───────────────────────────────────

/** Report ids read per statement: each is one lookup in signals by its key */
export const BACKFILL_SLICE = 4_000
/** Entities read per round */
const ENTITY_PAGE = 500
/** Each statement's own limit (the scraper's default is 2 minutes) */
const SLICE_TIMEOUT_MS = 60_000

/** Ids [from, to] (1-based, both inclusive) of one entity's list */
export interface SlicePart { id: string; from: number; to: number }

export interface BackfillProgress {
  started_at: string
  updated_at: string
  entities_done: number
  entities_total: number
  ids_read: number
  links_added: number
  slices: number
  failed_slices: number
  done: boolean
  finished_at?: string
  table_rows?: number
}

export interface BackfillDeps {
  /** The next entities after `after` (id order) with how many report ids each holds */
  nextEntities: (after: string, limit: number) => Promise<Array<{ id: string; n: number }>>
  /** Copies the parts' report ids into the table in one statement; rows added */
  copySlice: (parts: SlicePart[]) => Promise<number>
  /** How many entities there are (for the progress line) */
  countEntities: () => Promise<number>
  /** How many rows the table holds once done */
  countLinks: () => Promise<number>
  getCursor: () => Promise<string | null>
  setCursor: (entityId: string) => Promise<void>
  saveProgress: (p: BackfillProgress) => Promise<void>
  loadProgress: () => Promise<BackfillProgress | null>
  /** Whether the table already holds every entity's reports (its lasting mark): then nothing is copied */
  isComplete?: () => Promise<boolean>
  /** Gives the table its lasting mark when the copy is done */
  markComplete?: () => Promise<void>
  pause: (ms: number) => Promise<void>
  now: () => number
}

/**
 * The entities' lists cut into slices of at most `size` ids: small lists share a slice, a big one (the United
 * States') is cut into several. Entities with an empty list need no slice.
 */
export function sliceLists(entities: Array<{ id: string; n: number }>, size: number = BACKFILL_SLICE): SlicePart[][] {
  const slices: SlicePart[][] = []
  let current: SlicePart[] = []
  let filled = 0
  for (const e of entities) {
    for (let from = 1; from <= e.n;) {
      const take = Math.min(e.n - from + 1, size - filled)
      current.push({ id: e.id, from, to: from + take - 1 })
      filled += take
      from += take
      if (filled >= size) { slices.push(current); current = []; filled = 0 }
    }
  }
  if (current.length > 0) slices.push(current)
  return slices
}

/**
 * The parts' ids into the table in one statement: each entity found by its key, each id looked up in signals by its
 * key (hash and merge joins off, so the 5 GB signals table is never read end to end), each report's own created_at
 * as signal_at. Ids that aren't uuids or have no report are left out.
 */
async function copySliceSql(parts: SlicePart[]): Promise<number> {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    await client.query(`SET LOCAL statement_timeout = ${SLICE_TIMEOUT_MS}`)
    await client.query('SET LOCAL enable_hashjoin = off')
    await client.query('SET LOCAL enable_mergejoin = off')
    const result = await client.query(
      `INSERT INTO entity_signals (entity_id, signal_id, signal_at)
       SELECT x.entity_id, s.id, s.created_at
         FROM (SELECT DISTINCT p.id AS entity_id, CASE WHEN u.sid ~ $4 THEN u.sid::uuid END AS sid
                 FROM unnest($1::text[], $2::int[], $3::int[]) AS p(id, f, t)
                 JOIN entity_nodes n ON n.id = p.id
                 CROSS JOIN LATERAL unnest(n.signal_ids[p.f:p.t]) AS u(sid)) x
         JOIN signals s ON s.id = x.sid
       ON CONFLICT DO NOTHING`,
      [parts.map(p => p.id), parts.map(p => p.from), parts.map(p => p.to), UUID_SQL],
    )
    await client.query('COMMIT')
    return Number(result?.rowCount ?? 0)
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

export const backfillDeps: BackfillDeps = {
  nextEntities: async (after, limit) => {
    const { rows } = await db.query(
      `SELECT id, coalesce(cardinality(signal_ids), 0)::int AS n FROM entity_nodes WHERE id > $1 ORDER BY id LIMIT $2`,
      [after, limit],
    )
    return (rows as Array<{ id: string; n: number }>).map(r => ({ id: String(r.id), n: Number(r.n) || 0 }))
  },
  copySlice: copySliceSql,
  countEntities: async () => Number((await db.query('SELECT count(*)::int AS n FROM entity_nodes')).rows[0]?.n ?? 0),
  countLinks: async () => Number((await db.query('SELECT count(*)::bigint AS n FROM entity_signals')).rows[0]?.n ?? 0),
  getCursor: async () => redis.get(CURSOR_KEY),
  setCursor: async id => { await redis.set(CURSOR_KEY, id, 'EX', 30 * 86_400) },
  saveProgress: async p => { await redis.set(PROGRESS_KEY, JSON.stringify(p), 'EX', 30 * 86_400) },
  loadProgress: async () => {
    const raw = await redis.get(PROGRESS_KEY)
    if (!raw) return null
    try { return JSON.parse(raw) as BackfillProgress } catch { return null }
  },
  pause: ms => new Promise(resolve => setTimeout(resolve, ms)),
  now: () => Date.now(),
  isComplete: () => linksMarkedComplete(),
  markComplete: () => markLinksComplete(),
}

/**
 * Copies every entity's list into the table, ENTITY_PAGE entities at a time in id order, in slices of BACKFILL_SLICE
 * ids. After each slice it waits as long as the slice took (at least half a second), so it uses at most about half of
 * one processor on the busy server. A restart carries on after the last page done (the cursor). A slice that fails
 * (its time limit on a busy minute) is tried once more at the end, then counted and skipped: its reports are linked
 * when they're next named.
 */
export async function backfillEntityLinks(deps: BackfillDeps = backfillDeps): Promise<BackfillProgress> {
  const started = deps.now()
  const previous = await deps.loadProgress()
  // Done before (the table's lasting mark): nothing to copy, the lists being frozen since
  if (await deps.isComplete?.()) {
    const at = new Date(started).toISOString()
    return previous?.done ? previous : {
      started_at: at, updated_at: at, entities_done: 0, entities_total: 0, ids_read: 0, links_added: 0,
      slices: 0, failed_slices: 0, done: true, finished_at: at,
    }
  }
  const progress: BackfillProgress = previous && !previous.done ? previous : {
    started_at: new Date(started).toISOString(),
    updated_at: new Date(started).toISOString(),
    entities_done: 0,
    entities_total: 0,
    ids_read: 0,
    links_added: 0,
    slices: 0,
    failed_slices: 0,
    done: false,
  }
  progress.entities_total = await deps.countEntities()
  let cursor = (await deps.getCursor()) ?? ''
  const retry: SlicePart[][] = []

  const runSlice = async (parts: SlicePart[]): Promise<boolean> => {
    const t0 = deps.now()
    try {
      progress.links_added += await deps.copySlice(parts)
      progress.ids_read += parts.reduce((n, p) => n + p.to - p.from + 1, 0)
      progress.slices++
      return true
    } catch (err) {
      logger.warn({ err, entities: parts.length, first: parts[0]?.id }, 'Entity links copy: a slice gave up')
      return false
    } finally {
      await deps.pause(Math.max(500, deps.now() - t0))
    }
  }

  for (;;) {
    const page = await deps.nextEntities(cursor, ENTITY_PAGE)
    if (page.length === 0) break
    for (const slice of sliceLists(page)) {
      if (!(await runSlice(slice))) retry.push(slice)
    }
    cursor = page[page.length - 1]!.id
    progress.entities_done += page.length
    await deps.setCursor(cursor)
    progress.updated_at = new Date(deps.now()).toISOString()
    await deps.saveProgress(progress)
  }

  for (const slice of retry) {
    if (!(await runSlice(slice))) progress.failed_slices++
  }

  progress.done = true
  progress.finished_at = new Date(deps.now()).toISOString()
  progress.updated_at = progress.finished_at
  progress.table_rows = await deps.countLinks().catch(() => undefined)
  await deps.saveProgress(progress)
  await deps.markComplete?.()
  return progress
}
