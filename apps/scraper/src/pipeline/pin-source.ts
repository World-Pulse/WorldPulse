/**
 * Where a pin came from: signals.pin_source (Dec 17, 2026). An internal review asked for every pin the outlets'
 * country pass sets to be marked, so a pin drawn from the outlets' country, not from the story's own words, can be told
 * apart, counted and, if need be, taken back (Devon, Dec 16, 10:22 PM ET: "1&2 ok", to the empty marker column). Every
 * other pin leaves it empty. A pin a later pass moves (the town list, a repair) keeps its mark, so the outlets' country
 * pin is still there while location_name is the country's own name, as that pass always writes it.
 *
 * Production doesn't run knex migrations on deploy, so the column is added here, once, as signals.story_id is
 * (stories.ts): a nullable column with no default is instant but needs a moment's exclusive lock, so the ALTER gives up
 * after 5 seconds rather than hold inserts behind a long query, and is tried again in an hour (in 5 minutes when even
 * the look for the column failed). Until the column is there, pins are set as before, unmarked.
 * Removing it: ALTER TABLE signals DROP COLUMN pin_source.
 */

import { db } from '../lib/postgres'
import { logger } from '../lib/logger'

/** The marks: the live pass, and the catch-up's two parts (written only on Devon's OK to the tested numbers) */
export const PIN_SOURCE = {
  outletsCountry: 'outlets-country',
  outletsCountryCatchUp: 'outlets-country-catchup',
  readerCatchUp: 'reader-catchup',
  /** A pending story every report of which came from one country's own outlets (home-outlet-pins.ts, Dec 24, 2026) */
  homeOutlet: 'home-outlet',
} as const

const RETRY_MS = 60 * 60_000
const LOOK_AGAIN_MS = 5 * 60_000

let column: Promise<boolean> | null = null

const rowsOf = (r: unknown): unknown[] => ((r as { rows?: unknown[] } | undefined)?.rows ?? [])

function lookAgainIn(ms: number): void {
  setTimeout(() => { column = null }, ms).unref?.()
}

/** Whether signals.pin_source is there (added if not); cached, and looked at again after a failure */
export function ensurePinSourceColumn(): Promise<boolean> {
  if (!column) {
    column = (async () => {
      let there: boolean
      try {
        there = rowsOf(await db.raw(
          `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'signals' AND column_name = 'pin_source' LIMIT 1`)).length > 0
      } catch (err) {
        logger.warn({ err }, 'Could not look for signals.pin_source (pins are set unmarked for a few minutes)')
        lookAgainIn(LOOK_AGAIN_MS)
        return false
      }
      if (there) return true
      try {
        await db.transaction(async trx => {
          await trx.raw(`SET LOCAL lock_timeout = '5s'`)
          await trx.raw('ALTER TABLE signals ADD COLUMN IF NOT EXISTS pin_source text')
        })
        logger.info('Added signals.pin_source (where a pin came from)')
        return true
      } catch (err) {
        logger.warn({ err }, 'Could not add signals.pin_source (pins are set unmarked; tried again in an hour)')
        lookAgainIn(RETRY_MS)
        return false
      }
    })()
  }
  return column
}

/** For the tests: forget what was found */
export function resetPinSourceColumn(): void {
  column = null
}
