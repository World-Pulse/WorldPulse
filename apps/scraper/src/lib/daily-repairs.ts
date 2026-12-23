/**
 * Start-up repairs at most once a day (Dec 8, 2026).
 *
 * The data repairs in index.ts (pipeline/repairs.ts and a few others) each read a window of recent days (3, 7 or
 * 30) and fix what an older rule wrote; written to be run again with nothing left to change. They ran at every
 * start of the scraper, and it started 17 times on Dec 7 (deploys): about 20 repairs each time, the copy check
 * alone reading 3 days of verified reports for 58 to 90 s. Now a repair runs at a start only when:
 * - it has no record (the first start, or its record expired),
 * - its code changed since its last run (a changed repair runs at the next start): the compiled files of its
 *   module and of the modules whose rules decide what it changes,
 * - its last run changed something (it may have more to do: some go a few hundred names or rows a start), or
 * - its last run was a day ago or more.
 * Otherwise it's skipped. Each run's record (when, the code's version, how many rows it changed, how long it took)
 * is kept in the hash scraper:repairs:daily, field = the repair's name, for 7 days; the status file shows them.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { redis } from './redis'
import { logger } from './logger'

export const REPAIRS_KEY = 'scraper:repairs:daily'
export const DAY_MS = 24 * 3600_000
const KEEP_SECONDS = 7 * 86_400

export interface RepairRecord {
  /** When the run started (ISO) */
  at: string
  /** codeVersion() of its files then */
  code: string
  /** Rows (or names, entities, posts) it changed */
  changed: number
  /** How long it took */
  ms: number
}

const fileHashes = new Map<string, string>()

/** Forget the files read (tests; in the scraper the files don't change while it runs) */
export function forgetVersions(): void { fileHashes.clear() }

/**
 * A version of these files' code: the first 12 hex digits of a SHA-1 over their names and contents (each file read
 * once per start); "unknown" if one can't be read
 */
export function codeVersion(files: string[]): string {
  try {
    const hash = createHash('sha1')
    for (const file of files) {
      let own = fileHashes.get(file)
      if (!own) {
        own = createHash('sha1').update(readFileSync(file)).digest('hex')
        fileHashes.set(file, own)
      }
      hash.update(file).update('\0').update(own).update('\0')
    }
    return hash.digest('hex').slice(0, 12)
  } catch {
    return 'unknown'
  }
}

/** Whether a repair runs at this start, from its last run's record */
export function shouldRun(last: RepairRecord | null, code: string, now: number): boolean {
  if (!last) return true
  if (code === 'unknown' || last.code !== code) return true
  if (last.changed !== 0) return true
  const at = Date.parse(last.at)
  if (!Number.isFinite(at) || at > now) return true
  return now - at >= DAY_MS
}

async function lastRun(name: string): Promise<RepairRecord | null> {
  try {
    const raw = await redis.hget(REPAIRS_KEY, name)
    if (!raw) return null
    const rec = JSON.parse(raw) as Partial<RepairRecord>
    if (typeof rec?.at !== 'string' || typeof rec.code !== 'string' || typeof rec.changed !== 'number') return null
    return { at: rec.at, code: rec.code, changed: rec.changed, ms: Number(rec.ms) || 0 }
  } catch {
    return null      // no record read: it runs, as it did at every start
  }
}

/**
 * Run a start-up repair unless it ran within a day with this code and changed nothing (shouldRun); null when
 * skipped. `changed` says how many rows a result changed (a number result is itself). A failed run keeps no
 * record, so the next start runs it again.
 */
export async function runDaily<T>(
  name: string,
  code: string,
  job: () => Promise<T>,
  changed: (result: T) => number = r => Number(r),
): Promise<T | null> {
  const started = Date.now()
  if (!shouldRun(await lastRun(name), code, started)) {
    logger.debug({ repair: name }, 'Start-up repair skipped: ran within a day with this code and changed nothing')
    return null
  }
  const result = await job()
  const n = changed(result)
  const record: RepairRecord = {
    at: new Date(started).toISOString(),
    code,
    changed: Number.isFinite(n) && n >= 0 ? n : 1,   // a result it can't count: as if it changed something
    ms: Date.now() - started,
  }
  try {
    await redis.hset(REPAIRS_KEY, name, JSON.stringify(record))
    await redis.expire(REPAIRS_KEY, KEEP_SECONDS)
  } catch (err) {
    logger.warn({ err, repair: name }, 'Start-up repair record not kept (it runs again at the next start)')
  }
  return result
}
