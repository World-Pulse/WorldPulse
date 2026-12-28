/**
 * kept-counts.ts — counts kept for good (Dec 24, 2026).
 *
 * Devon, Dec 24, 12:40 PM ET: "You can record everything you need to in the background if you don't have to set up
 * another scheduled prompt, server work .. not Claude work". The collector's running counts live in Redis, which
 * keeps them 3 to 15 days and, once full, drops the keys used least lately (on Dec 24 it held 490 of its 512 MB and
 * had dropped 1.3 million keys since Dec 20), so an hour nobody has read since could be gone before anyone looks.
 * So the collector copies each kept set's newest periods from Redis into Postgres (kept_counts), which the nightly
 * database copy also keeps: hours every 10 minutes, days once an hour. A copy never lowers a stored count: a number
 * kept is the larger of the two, any other value is Redis's newest, and a list keeps the longer of the two. A period
 * Redis no longer holds is left as it was stored. Nothing on the site reads the table; it is read back privately.
 */
import { createHash } from 'node:crypto'
import type { Knex } from 'knex'
import type Redis from 'ioredis'
import { logger } from './logger'

const log = logger.child({ module: 'kept-counts' })

export type KeptEvery = 'hour' | 'day'

export interface KeptSet {
  /** The set's name in kept_counts */
  name: string
  /** hour: periods YYYYMMDDHH (UTC); day: YYYYMMDD (UTC) */
  every: KeptEvery
  /** The Redis key holding a period's counts */
  key: (period: string) => string
  /** hash (the default): fields and counts; list: the items, oldest first as Redis lists them */
  kind?: 'hash' | 'list'
  /** The periods copied each time, as periods back from now (0 is the current one): from..to */
  from: number
  to: number
  /** The first copy of a set with nothing kept yet looks this far back, for what Redis still holds */
  firstTo: number
}

const sets = new Map<string, KeptSet>()

/** Keep a set of counts (registered at start; registering a name again replaces it) */
export function keepCounts(set: KeptSet): void {
  sets.set(set.name, set)
}

/** The sets registered so far */
export function keptSets(): KeptSet[] {
  return [...sets.values()]
}

export const KEPT_COUNTS_DDL = [
  `CREATE TABLE IF NOT EXISTS kept_counts (
     name        text        NOT NULL,
     period      text        NOT NULL,
     counts      jsonb       NOT NULL,
     digest      text        NOT NULL,
     updated_at  timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (name, period)
   )`,
]

/** How often a set is copied: hours every 10 minutes, days once an hour */
export const COPY_EVERY_MS: Record<KeptEvery, number> = { hour: 10 * 60_000, day: 60 * 60_000 }

/** The period n steps before `at` (UTC, pure): YYYYMMDDHH for hours, YYYYMMDD for days */
export function periodOf(every: KeptEvery, at: number, n = 0): string {
  const t = new Date(at - n * (every === 'hour' ? 3_600_000 : 86_400_000)).toISOString()
  return every === 'hour' ? t.slice(0, 13).replace(/[-T]/g, '') : t.slice(0, 10).replace(/-/g, '')
}

const NUMBER = /^-?\d+(\.\d+)?$/

/** A stored copy and Redis's newest, merged (pure): numbers keep the larger, other values take Redis's */
export function mergeHash(stored: Record<string, unknown> | null | undefined, fresh: Record<string, string>): Record<string, number | string> {
  const out: Record<string, number | string> = {}
  for (const [k, v] of Object.entries(stored ?? {})) if (typeof v === 'number' || typeof v === 'string') out[k] = v
  for (const [k, v] of Object.entries(fresh)) {
    const old = out[k]
    if (NUMBER.test(v)) {
      const n = Number(v)
      out[k] = typeof old === 'number' && old > n ? old : n
    } else {
      out[k] = v
    }
  }
  return out
}

/** A stored list and Redis's newest (pure): the longer of the two, Redis's when they are as long */
export function mergeList(stored: unknown, fresh: string[]): string[] {
  const old = Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string') : []
  return old.length > fresh.length ? old : fresh
}

/** A fingerprint of what Redis holds for a period (pure): the same counts give the same digest */
export function digestOf(fresh: Record<string, string> | string[]): string {
  const text = Array.isArray(fresh)
    ? JSON.stringify(fresh)
    : JSON.stringify(Object.keys(fresh).sort().map(k => [k, fresh[k]]))
  return createHash('sha1').update(text).digest('hex')
}

type RedisReads = Pick<Redis, 'hgetall' | 'lrange'>

let tableReady = false
const copiedAt = new Map<string, number>()
/** The sets known to have periods kept already (they always will) */
const known = new Set<string>()
let copying = false

/** For tests: start again as after a restart */
export function resetKeptCounts(): void {
  tableReady = false
  copiedAt.clear()
  known.clear()
  copying = false
}

/**
 * Copy the sets that are due (all of them when `force`): for each, the periods from..to back from now, or back to
 * firstTo when nothing of the set is kept yet. A period whose Redis copy hasn't changed since it was stored (the same
 * digest) isn't written again. Returns what it did, for the log.
 */
export async function copyKeptCounts(db: Knex, redis: RedisReads, now = Date.now(), force = false): Promise<{ looked: number; written: number; sets: string[] }> {
  if (!tableReady) {
    for (const sql of KEPT_COUNTS_DDL) await db.raw(sql)
    tableReady = true
  }
  const due = keptSets().filter(s => force || now - (copiedAt.get(s.name) ?? 0) >= COPY_EVERY_MS[s.every] - 30_000)
  if (!due.length) return { looked: 0, written: 0, sets: [] }
  const unknown = due.map(s => s.name).filter(n => !known.has(n))
  if (unknown.length) {
    for (const r of await db('kept_counts').distinct('name').whereIn('name', unknown) as Array<{ name: string }>) known.add(r.name)
  }
  let looked = 0
  let written = 0
  for (const set of due) {
    const to = known.has(set.name) ? set.to : Math.max(set.to, set.firstTo)
    for (let n = set.from; n <= to; n++) {
      const period = periodOf(set.every, now, n)
      looked++
      const fresh = set.kind === 'list' ? await redis.lrange(set.key(period), 0, -1) : await redis.hgetall(set.key(period))
      if (!fresh || (Array.isArray(fresh) ? fresh.length === 0 : Object.keys(fresh).length === 0)) continue
      const digest = digestOf(fresh)
      const row = await db('kept_counts').where({ name: set.name, period }).first('digest') as { digest: string } | undefined
      if (row?.digest === digest) continue
      const stored = row
        ? ((await db('kept_counts').where({ name: set.name, period }).first('counts')) as { counts: unknown } | undefined)?.counts
        : null
      const counts = Array.isArray(fresh) ? mergeList(stored, fresh) : mergeHash(stored as Record<string, unknown> | null, fresh)
      await db('kept_counts')
        .insert({ name: set.name, period, counts: JSON.stringify(counts), digest, updated_at: db.fn.now() })
        .onConflict(['name', 'period'])
        .merge(['counts', 'digest', 'updated_at'])
      written++
    }
    known.add(set.name)
    copiedAt.set(set.name, now)
  }
  return { looked, written, sets: due.map(s => s.name) }
}

/**
 * Copy the kept sets in the background: 2 minutes after start (once every job has registered its sets), then
 * every 10 minutes. A copy that fails is logged and tried again at the next turn; one never overlaps the next.
 */
export function startKeptCounts(db: Knex, redis: RedisReads): NodeJS.Timeout {
  const run = async (): Promise<void> => {
    if (copying) return
    copying = true
    const t = Date.now()
    try {
      const r = await copyKeptCounts(db, redis)
      if (r.written) log.info({ ...r, ms: Date.now() - t }, 'Kept counts: copied into Postgres')
    } catch (err) {
      log.warn({ err }, 'Kept counts: the copy failed (tried again in 10 minutes)')
    } finally {
      copying = false
    }
  }
  setTimeout(() => { void run() }, 2 * 60_000)
  return setInterval(() => { void run() }, 10 * 60_000)
}
