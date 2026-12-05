/**
 * The scraper's database pool, watched (Dec 4, 2026).
 *
 * Since 1ced759 a pool timeout ("Knex: Timeout acquiring a connection") no longer restarts the scraper
 * (lib/process-health.ts): on Dec 3 it restarted at 10:16 and 22:28 UTC because the database was overloaded,
 * and a restart only stops collecting for about 5½ minutes. But a restart was also the cure for a pool that
 * never frees up: connections taken and never given back (a transaction left open, say). This keeps that
 * cure for that case alone.
 *
 * Every query the scraper sends ends within 2 minutes (the statement limit, lib/postgres.ts), so a busy pool
 * keeps giving connections back. If queries wait and none has come back for STUCK_AFTER_MS, the connections
 * are held by something that will never end: the scraper restarts (recorded in scraper:last_crash as
 * "stuckPool"). The pool's timeouts are counted for the heartbeat (db_pool_timeouts, db_pool_timeout_last_at
 * in /ops-status.json).
 */

import { logger } from './logger.js'
import { addHeartbeatFields, recordProcessCrash } from './process-health.js'

/** The parts of a tarn pool (Knex's) this reads */
export interface WatchedPool {
  on(event: string, listener: (...args: unknown[]) => void): void
  numUsed(): number
  numFree(): number
  numPendingAcquires(): number
}

/** No connection given back for this long while queries wait: the pool is stuck */
export const STUCK_AFTER_MS = 10 * 60_000
export const CHECK_EVERY_MS = 60_000

export interface PoolWatch {
  /** Pool timeouts since this start, and the last one's time */
  stats(): { timeouts: number; lastTimeoutAt: string | null }
  stop(): void
}

/**
 * Watches the pool: counts its timeouts, and calls onStuck once when queries have waited, every connection held,
 * with nothing given back for STUCK_AFTER_MS. A burst after a quiet spell isn't stuck: the clock starts at the first
 * check that finds queries waiting, and any connection given back stops it.
 */
export function watchPool(
  pool: WatchedPool,
  onStuck: (info: { minutes: number; used: number; waiting: number }) => void,
  now: () => number = Date.now,
): PoolWatch {
  let timeouts = 0
  let lastTimeoutAt: number | null = null
  let waitingSince: number | null = null
  let fired = false

  pool.on('release', () => { waitingSince = null })
  pool.on('acquireFail', () => { timeouts += 1; lastTimeoutAt = now() })

  const timer = setInterval(() => {
    let waiting = 0
    let used = 0
    try {
      waiting = pool.numPendingAcquires()
      used = pool.numUsed()
      // Held connections and queries waiting for one. None held means the database isn't taking new
      // connections (down, or full): a restart wouldn't change that
      if (waiting === 0 || used === 0 || pool.numFree() > 0) { waitingSince = null; return }
    } catch {
      return
    }
    if (waitingSince === null) { waitingSince = now(); return }
    const stuckFor = now() - waitingSince
    if (!fired && stuckFor >= STUCK_AFTER_MS) {
      fired = true
      onStuck({ minutes: Math.round(stuckFor / 60_000), used, waiting })
    }
  }, CHECK_EVERY_MS)
  timer.unref?.()

  return {
    stats: () => ({ timeouts, lastTimeoutAt: lastTimeoutAt === null ? null : new Date(lastTimeoutAt).toISOString() }),
    stop: () => clearInterval(timer),
  }
}

/** What the scraper does when its pool is stuck: records it and exits, so Docker starts it again with a fresh pool */
export async function restartForStuckPool(info: { minutes: number; used: number; waiting: number }): Promise<void> {
  const message = `Database pool stuck: no connection given back for ${info.minutes} min, ${info.used} in use, ${info.waiting} waiting`
  logger.fatal(info, `[PROCESS] ${message}; restarting`)
  await recordProcessCrash('stuckPool', message, undefined)
  process.exit(1)
}

/** Starts watching the Knex pool (bootstrap, lib/postgres.ts's db) and puts its counts in the heartbeat */
export function watchDbPool(pool: WatchedPool | undefined): PoolWatch | null {
  if (!pool || typeof pool.on !== 'function') {
    logger.warn('Database pool not watched: no pool to watch')
    return null
  }
  const watch = watchPool(pool, info => { void restartForStuckPool(info) })
  addHeartbeatFields((): Record<string, string> => {
    const s = watch.stats()
    return s.lastTimeoutAt ? { db_pool_timeouts: String(s.timeouts), db_pool_timeout_last_at: s.lastTimeoutAt } : {}
  })
  return watch
}
