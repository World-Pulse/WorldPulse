/**
 * Running story totals (Dec 8, 2026; Devon, 10:23 AM ET: "Proceed with updates that only bring positive results",
 * for the proposal of Dec 8, 12:05 AM ET: totals per story in their own table, kept by a job every minute over the
 * stories that changed, compared side by side with today's counts first).
 *
 * Each story's counts (lib/story-counts.ts: its reports, whether one is verified, its first and newest report, its
 * outlets in its last two days and since it began, its page for search engines) are kept in story_totals. A trigger
 * on signals notes every story a report's change may touch in story_changes: an insert, a delete, or a change to its
 * story, status, links, time or headline (the columns the counts read), under the story it was in, the one it is in,
 * and its own id (a story keeps a report whose id is its key; stories.ts counts it). Every minute the API takes the
 * noted stories (at most CHANGES_PER_RUN), counts them with the very same SQL as GET /stories/outlets, and keeps the
 * result (story keys no report uses any more are dropped).
 *
 * Side by side first: a share of the live counts of GET /stories/outlets (COMPARE_SHARE) is compared with the kept
 * totals, after its answer: counted the same, different, waiting for a noted change, or not kept yet. A story not
 * kept yet is noted as asked (at most ASKED_PER_MINUTE a minute), so the next run counts it; until the totals take
 * over, a run counts only the stories kept or asked, and lets the others' notes go (STORY_TOTALS=all counts every
 * noted story). The verdicts are in Redis (story-totals:compare:<UTC day>) and the status file.
 *
 * Phase 2 (Dec 18, 2026, after a day of matching with no difference): GET /stories/outlets serves a story
 * from its kept totals when they are up to date, kept and with no change of it waiting in story_changes
 * (servedTotals); the others are counted live and compared as before. A share of the served stories is counted live
 * again after the answer and compared (checkServed), so the totals stay checked. Only in the process that set the
 * totals up (wp_api, not the deploy's bridge copy) and while the trigger is on. The status file has served and live
 * by day (story-totals:served:<UTC day>). STORY_TOTALS_SERVE=off serves none: live counts only, still compared.
 *
 * STORY_TOTALS=off drops the trigger at the next start and stops the job (the tables stay).
 */
import { db } from '../db/postgres'
import { redis } from '../db/redis'
import { logger } from './logger'
import { signalsHaveStoryIds } from './stories'
import { STORY_COUNTS_COLUMNS, storyCountsFrom, storyCountsBindings, storyKeyCountsSql, type StoryCountRow } from './story-counts'

/** Noted stories counted per run (the rest wait for the next) */
export const CHANGES_PER_RUN = 2000
/** How often the job runs */
export const RUN_EVERY_MS = 60_000
/** The job's own time limit (a run that can't finish keeps the noted stories for the next) */
export const RUN_LIMIT_MS = 50_000
/** The share of live counts compared with the kept totals while they are side by side */
export const COMPARE_SHARE = 0.1
/** Stories noted as asked a minute at most (each costs the next run one count) */
export const ASKED_PER_MINUTE = 60
export const LOCK_KEY = 'story-totals:lock'
export const RUN_KEY = 'story-totals:last-run'
export const COMPARE_KEY = (day: string) => `story-totals:compare:${day}`
export const DIFFER_KEY = 'story-totals:differ'
/** Phase 2: the share of answers with served stories whose served stories are counted live again and compared */
export const SERVE_CHECK_SHARE = 0.1
/** Served stories counted live again at most per check (a random few of the answer's) */
export const SERVE_CHECK_MAX = 20
export const SERVED_KEY = (day: string) => `story-totals:served:${day}`
/** How long a look at the trigger holds (served only while it is on) */
export const TRIGGER_CHECK_MS = 60_000

/** The tables, the trigger function and the trigger (each statement safe to run again) */
export const SCHEMA_SQL: string[] = [
  `CREATE TABLE IF NOT EXISTS story_totals (
     story_key    uuid PRIMARY KEY,
     size         int NOT NULL,
     verified     boolean,
     first_at     timestamptz,
     newest       timestamptz,
     outlets      int NOT NULL,
     hosts        text[] NOT NULL,
     outlets_all  int NOT NULL,
     canonical_id uuid,
     counted_at   timestamptz NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS story_changes (
     id        bigserial PRIMARY KEY,
     story_key uuid NOT NULL,
     at        timestamptz NOT NULL DEFAULT clock_timestamp(),
     asked     boolean NOT NULL DEFAULT false
   )`,
  `CREATE INDEX IF NOT EXISTS idx_story_changes_key ON story_changes (story_key)`,
  // No exception block: one per row would open a subtransaction per row, and a bulk update of thousands of reports
  // would overflow the subtransaction cache for every other session. The insert can only fail if story_changes is
  // gone, so the table is never dropped while the trigger is on (STORY_TOTALS=off drops the trigger first).
  `CREATE OR REPLACE FUNCTION story_changes_note() RETURNS trigger LANGUAGE plpgsql AS $fn$
   BEGIN
     IF TG_OP IN ('INSERT', 'UPDATE') THEN
       INSERT INTO story_changes (story_key) VALUES (COALESCE(NEW.story_id, NEW.id));
       IF NEW.story_id IS NOT NULL AND NEW.story_id <> NEW.id THEN
         INSERT INTO story_changes (story_key) VALUES (NEW.id);
       END IF;
     END IF;
     IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.story_id IS DISTINCT FROM NEW.story_id) THEN
       INSERT INTO story_changes (story_key) VALUES (COALESCE(OLD.story_id, OLD.id));
       IF TG_OP = 'DELETE' AND OLD.story_id IS NOT NULL AND OLD.story_id <> OLD.id THEN
         INSERT INTO story_changes (story_key) VALUES (OLD.id);
       END IF;
     END IF;
     RETURN NULL;
   END
   $fn$`,
  `CREATE OR REPLACE TRIGGER signals_story_changes
     AFTER INSERT OR DELETE OR UPDATE OF story_id, status, original_urls, created_at, title ON signals
     FOR EACH ROW EXECUTE FUNCTION story_changes_note()`,
]

/** The job's count of the noted stories: taken from story_changes, counted, kept (or dropped when no longer a story) */
export function recomputeSql(hasStories: boolean, all = false): string {
  // a story key: a report's story_id, or the id of a report in no story
  const isStory = hasStories
    ? `(EXISTS (SELECT 1 FROM signals x WHERE x.story_id = k.key)
          OR EXISTS (SELECT 1 FROM signals x WHERE x.id = k.key AND x.story_id IS NULL))`
    : 'EXISTS (SELECT 1 FROM signals x WHERE x.id = k.key)'
  return `WITH taken AS (
       DELETE FROM story_changes WHERE id IN (SELECT id FROM story_changes ORDER BY id LIMIT ?)
       RETURNING story_key, asked
     ),
     keys AS (
       SELECT DISTINCT story_key AS key FROM taken
        ${all ? '' : 'WHERE asked OR EXISTS (SELECT 1 FROM story_totals t WHERE t.story_key = taken.story_key)'}
     ),
     dropped AS (
       DELETE FROM story_totals t USING keys k WHERE t.story_key = k.key AND NOT ${isStory}
       RETURNING t.story_key
     ),
     asked AS (SELECT k.key AS id, k.key AS story_key FROM keys k WHERE ${isStory}),
     counted AS (
       SELECT ${STORY_COUNTS_COLUMNS}
         ${storyCountsFrom(hasStories)}
     ),
     kept AS (
       INSERT INTO story_totals (story_key, size, verified, first_at, newest, outlets, hosts, outlets_all, canonical_id, counted_at)
       SELECT story_id::uuid, size, verified, first_at, newest, outlets, hosts, outlets_all, canonical_id::uuid, clock_timestamp()
         FROM counted
       ON CONFLICT (story_key) DO UPDATE SET
         size = EXCLUDED.size, verified = EXCLUDED.verified, first_at = EXCLUDED.first_at, newest = EXCLUDED.newest,
         outlets = EXCLUDED.outlets, hosts = EXCLUDED.hosts, outlets_all = EXCLUDED.outlets_all,
         canonical_id = EXCLUDED.canonical_id, counted_at = EXCLUDED.counted_at
       RETURNING story_key
     )
     SELECT (SELECT count(*) FROM taken)::int AS taken, (SELECT count(*) FROM keys)::int AS keys,
            (SELECT count(*) FROM kept)::int AS kept, (SELECT count(*) FROM dropped)::int AS dropped`
}

const off = () => String(process.env.STORY_TOTALS || '').toLowerCase() === 'off'
/** Phase 2 switched off: live counts only (still compared) */
const serveOff = () => String(process.env.STORY_TOTALS_SERVE || '').toLowerCase() === 'off'
/** This process set the totals up (ensureStoryTotals): wp_api; the deploy's bridge copy never does */
let ready = false
/** Every noted story counted (when the totals take over), not only those kept or asked */
const everyStory = () => String(process.env.STORY_TOTALS || '').toLowerCase() === 'all'

/** Kept as the trigger's comment, so a start with the same schema leaves signals alone */
export const SCHEMA_VERSION = 'story-totals v1 (Dec 8, 2026)'

/**
 * The tables and the trigger, unless the trigger already carries SCHEMA_VERSION; with STORY_TOTALS=off, the trigger
 * dropped. False when they couldn't be made (tried again at the next start)
 */
export async function ensureStoryTotals(): Promise<boolean> {
  ready = await setUpStoryTotals()
  return ready
}

async function setUpStoryTotals(): Promise<boolean> {
  try {
    if (!(await signalsHaveStoryIds())) return false
    const found = await db.raw(
      `SELECT obj_description(t.oid, 'pg_trigger') AS note
         FROM pg_trigger t WHERE t.tgname = 'signals_story_changes' AND t.tgrelid = 'signals'::regclass`,
    ) as { rows?: Array<{ note: string | null }> }
    const note = found?.rows?.[0]?.note ?? null
    if (!off() && note === SCHEMA_VERSION) return true
    if (off() && found?.rows?.length === 0) return false
    return await db.transaction(async trx => {
      // the trigger takes a brief lock on signals: wait at most 5 s for the collector's writes, else try at the next start
      await trx.raw(`SET LOCAL lock_timeout = '5s'`)
      if (off()) {
        await trx.raw('DROP TRIGGER IF EXISTS signals_story_changes ON signals')
        return false
      }
      for (const sql of SCHEMA_SQL) await trx.raw(sql)
      await trx.raw(`COMMENT ON TRIGGER signals_story_changes ON signals IS '${SCHEMA_VERSION}'`)
      return true
    })
  } catch (err) {
    logger.warn({ err: (err as Error)?.message }, 'Running story totals not set up (tried again at the next start)')
    return false
  }
}

export interface RunResult { taken: number; keys: number; kept: number; dropped: number; ms: number }

/** One run: the noted stories counted and kept. Null when another run holds the lock */
export async function recomputeChanged(limit = CHANGES_PER_RUN): Promise<RunResult | null> {
  const lock = await redis.set(LOCK_KEY, String(process.pid), 'PX', RUN_LIMIT_MS + 10_000, 'NX').catch(() => null)
  if (lock !== 'OK') return null
  const started = Date.now()
  try {
    const hasStories = await signalsHaveStoryIds()
    const res = await db.transaction(async trx => {
      await trx.raw(`SET LOCAL statement_timeout = ${RUN_LIMIT_MS}`)
      return trx.raw(recomputeSql(hasStories, everyStory()), [limit, ...storyCountsBindings()])
    }) as { rows?: Array<{ taken: number; keys: number; kept: number; dropped: number }> }
    const row = res?.rows?.[0] ?? { taken: 0, keys: 0, kept: 0, dropped: 0 }
    const result: RunResult = { taken: Number(row.taken) || 0, keys: Number(row.keys) || 0, kept: Number(row.kept) || 0,
                                dropped: Number(row.dropped) || 0, ms: Date.now() - started }
    redis.set(RUN_KEY, JSON.stringify({ at: new Date(started).toISOString(), ...result }), 'EX', 86_400).catch(() => {})
    return result
  } finally {
    redis.del(LOCK_KEY).catch(() => {})
  }
}

/** A kept totals row, as Postgres gives it */
export interface TotalsRow {
  story_key: string; size: unknown; verified: unknown; first_at: unknown; newest: unknown; outlets: unknown
  hosts: unknown; outlets_all: unknown; canonical_id: unknown; counted_at: unknown; pending: unknown
}

const time = (v: unknown): number | null => {
  if (v == null) return null
  const t = new Date(v as string).getTime()
  return Number.isFinite(t) ? t : null
}
const num = (v: unknown): number => Number(v) || 0
const hostSet = (v: unknown): string => (Array.isArray(v) ? [...new Set(v.map(String))].sort().join(' ') : '')
const flag = (v: unknown): boolean | null => (v == null ? null : v === true || v === 't' || v === 'true')
const id = (v: unknown): string | null => (v == null ? null : String(v).toLowerCase())

/** The fields where a live count and kept totals differ (none: the same) */
export function differences(live: StoryCountRow, kept: TotalsRow): string[] {
  const out: string[] = []
  if (num(live.size) !== num(kept.size)) out.push('size')
  if (flag(live.verified) !== flag(kept.verified)) out.push('verified')
  if (time(live.first_at) !== time(kept.first_at)) out.push('first_at')
  if (time(live.newest) !== time(kept.newest)) out.push('newest')
  if (num(live.outlets) !== num(kept.outlets)) out.push('outlets')
  if (hostSet(live.hosts) !== hostSet(kept.hosts)) out.push('hosts')
  if (num(live.outlets_all) !== num(kept.outlets_all)) out.push('outlets_all')
  if (id(live.canonical_id) !== id(kept.canonical_id)) out.push('canonical_id')
  return out
}

export type Verdict = 'same' | 'differ' | 'pending' | 'missing'

/**
 * How a live count compares with the kept totals: the same; different; different while a change to the story is
 * noted and not yet counted, or counted after the live count began (pending); or no totals kept (missing)
 */
export function verdict(live: StoryCountRow, kept: TotalsRow | undefined, countedFrom: number): { verdict: Verdict; fields: string[] } {
  if (!kept) return { verdict: 'missing', fields: [] }
  const fields = differences(live, kept)
  if (fields.length === 0) return { verdict: 'same', fields }
  const keptAt = time(kept.counted_at)
  if (flag(kept.pending) || (keptAt != null && keptAt >= countedFrom)) return { verdict: 'pending', fields }
  return { verdict: 'differ', fields }
}

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, '')

/** Room this minute for stories noted as asked (ASKED_PER_MINUTE): takes up to `want`, returns how many it took */
async function takeAskedRoom(want: number): Promise<number> {
  const key = `story-totals:asked:${Math.floor(Date.now() / 60_000)}`
  try {
    const used = await redis.incrby(key, want)
    redis.expire(key, 120).catch(() => {})
    return Math.max(0, Math.min(want, ASKED_PER_MINUTE - (used - want)))
  } catch {
    return 0
  }
}

/**
 * Compare live counts (GET /stories/outlets, counted from `countedFrom`) with the kept totals, and count the
 * verdicts. A story with no totals kept is noted, so the next run counts it. Never throws. In tests only when a
 * share is given (Dec 10, 2026): a random comparison after a route's answer made the routes' own tests flaky.
 */
export async function compareWithTotals(rows: StoryCountRow[], countedFrom: number, share?: number): Promise<Record<Verdict, number> | null> {
  const asked = share ?? (process.env.NODE_ENV === 'test' ? 0 : COMPARE_SHARE)
  if (off() || rows.length === 0 || Math.random() >= asked) return null
  try {
    const keys = [...new Set(rows.map(r => String(r.story_id).toLowerCase()))]
    const res = await db.raw(
      `SELECT k.key::text AS story_key, t.size, t.verified, t.first_at, t.newest, t.outlets, t.hosts, t.outlets_all,
              t.canonical_id::text AS canonical_id, t.counted_at,
              EXISTS (SELECT 1 FROM story_changes c WHERE c.story_key = k.key) AS pending,
              (t.story_key IS NOT NULL) AS kept
         FROM unnest(?::uuid[]) AS k(key)
         LEFT JOIN story_totals t ON t.story_key = k.key`,
      [keys],
    ) as { rows?: Array<TotalsRow & { kept: unknown }> }
    const byKey = new Map<string, TotalsRow & { kept: unknown }>()
    for (const r of res?.rows ?? []) byKey.set(String(r.story_key).toLowerCase(), r)
    const tally: Record<Verdict, number> = { same: 0, differ: 0, pending: 0, missing: 0 }
    const toNote: string[] = []
    const differ: string[] = []
    for (const live of rows) {
      const key = String(live.story_id).toLowerCase()
      const kept = byKey.get(key)
      const v = verdict(live, kept && flag(kept.kept) ? kept : undefined, countedFrom)
      tally[v.verdict]++
      if (v.verdict === 'missing' && !flag(kept?.pending)) toNote.push(key)
      if (v.verdict === 'differ') differ.push(JSON.stringify({ at: new Date().toISOString(), story: key, fields: v.fields }))
    }
    const unique = [...new Set(toNote)]
    const room = unique.length > 0 ? await takeAskedRoom(unique.length) : 0
    if (room > 0) {
      await db.raw('INSERT INTO story_changes (story_key, asked) SELECT k, true FROM unnest(?::uuid[]) AS k', [unique.slice(0, room)])
    }
    const day = COMPARE_KEY(utcDay(Date.now()))
    const multi = redis.multi()
    for (const [k, n] of Object.entries(tally)) if (n > 0) multi.hincrby(day, k, n)
    multi.expire(day, 8 * 86_400)
    if (differ.length > 0) { multi.lpush(DIFFER_KEY, ...differ.slice(0, 20)); multi.ltrim(DIFFER_KEY, 0, 19); multi.expire(DIFFER_KEY, 8 * 86_400) }
    await multi.exec()
    return tally
  } catch (err) {
    logger.debug({ err: (err as Error)?.message }, 'Story totals not compared')
    return null
  }
}

// ─── Phase 2: served from the kept totals (Dec 18, 2026) ─────────────────────

let triggerSeen = { at: 0, on: false }

/** The trigger is on (looked at once a minute): without it the kept totals would fall behind, so none is served */
async function triggerOn(): Promise<boolean> {
  const now = Date.now()
  if (now - triggerSeen.at < TRIGGER_CHECK_MS) return triggerSeen.on
  let on = false
  try {
    const res = await db.raw(
      `SELECT t.tgenabled FROM pg_trigger t
        WHERE t.tgname = 'signals_story_changes' AND t.tgrelid = 'signals'::regclass AND t.tgenabled <> 'D'`,
    ) as { rows?: unknown[] }
    on = (res?.rows?.length ?? 0) > 0
  } catch {
    on = false
  }
  triggerSeen = { at: now, on }
  return on
}

/** GET /stories/outlets serves kept totals in this process: set up here, the totals on and serving not switched off */
export function servingTotals(): boolean {
  return ready && !off() && !serveOff()
}

/** Tests only: as if this process had set the totals up (or not), with the trigger looked at afresh */
export function setServingForTests(on: boolean): void {
  ready = on
  triggerSeen = { at: 0, on: false }
}

/**
 * The kept totals of these stories (their keys) that are up to date: kept, and no change of the story waiting to be
 * counted. As count rows (id and story_id: the key), by key. Empty when not serving or on any error: the live count
 * answers instead. Never throws.
 */
export async function servedTotals(keys: string[]): Promise<Map<string, StoryCountRow>> {
  const out = new Map<string, StoryCountRow>()
  if (keys.length === 0 || !servingTotals() || !(await triggerOn())) return out
  try {
    const res = await db.raw(
      `SELECT t.story_key::text AS id, t.story_key::text AS story_id, t.size, t.verified, t.first_at, t.newest,
              t.outlets, t.hosts, t.outlets_all, t.canonical_id::text AS canonical_id
         FROM story_totals t
        WHERE t.story_key = ANY(?::uuid[])
          AND NOT EXISTS (SELECT 1 FROM story_changes c WHERE c.story_key = t.story_key)`,
      [keys],
    ) as { rows?: StoryCountRow[] }
    for (const r of res?.rows ?? []) out.set(String(r.story_id).toLowerCase(), r)
  } catch (err) {
    logger.debug({ err: (err as Error)?.message }, 'Story totals not served (counted live)')
    out.clear()
  }
  return out
}

/**
 * A share of answers' served stories (a random few) counted live again after the answer and compared with the kept
 * totals, so they stay checked once they are served. Never throws; in tests only when a share is given.
 */
export async function checkServed(keys: string[], hasStories: boolean, share?: number): Promise<Record<Verdict, number> | null> {
  const asked = share ?? (process.env.NODE_ENV === 'test' ? 0 : SERVE_CHECK_SHARE)
  if (keys.length === 0 || Math.random() >= asked) return null
  try {
    const pick = [...keys]
    for (let i = pick.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pick[i], pick[j]] = [pick[j], pick[i]]
    }
    const countedFrom = Date.now()
    const res = await db.raw(storyKeyCountsSql(hasStories), [pick.slice(0, SERVE_CHECK_MAX), ...storyCountsBindings()]) as { rows?: StoryCountRow[] }
    return await compareWithTotals(res?.rows ?? [], countedFrom, 1)
  } catch (err) {
    logger.debug({ err: (err as Error)?.message }, 'Served story totals not checked')
    return null
  }
}

/** Stories answered from the kept totals and counted live, by UTC day (the status file). Never throws */
export function noteServed(served: number, live: number): void {
  if (served + live === 0) return
  try {
    const day = SERVED_KEY(utcDay(Date.now()))
    const multi = redis.multi()
    if (served > 0) multi.hincrby(day, 'served', served)
    if (live > 0) multi.hincrby(day, 'live', live)
    multi.expire(day, 8 * 86_400)
    multi.exec().catch(() => {})
  } catch {
    // only the tally is lost
  }
}

let timer: ReturnType<typeof setInterval> | null = null

/** The job, every minute (production and development; never in tests) */
export function startStoryTotals(): void {
  if (timer || off() || process.env.NODE_ENV === 'test') return
  const run = () => {
    recomputeChanged()
      .then(r => { if (r && r.keys > 0) logger.debug(r, 'Story totals counted') })
      .catch(err => logger.warn({ err: (err as Error)?.message }, 'Story totals run failed (the noted stories wait for the next run)'))
  }
  timer = setInterval(run, RUN_EVERY_MS)
  timer.unref?.()
}

export function stopStoryTotals(): void {
  if (timer) clearInterval(timer)
  timer = null
}
