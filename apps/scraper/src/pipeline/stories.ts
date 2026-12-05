/**
 * Story ids: signals the same-story rule grouped are one story (plan item 12a,
 * .hq/departments/product/story-view-plan.md). A story's id is the id of its
 * first signal; a signal no story has claimed has story_id NULL and is its own
 * story, so readers use COALESCE(story_id, id).
 *
 * Only applyCorroborationBoost (correlate.ts) joins signals into a story: it is
 * the one place two signals are found to report the same story. The duplicate
 * and topic-merge paths add outlets to a single signal.
 */

import { db } from '../lib/postgres'
import { logger } from '../lib/logger'

let storyIdColumn: Promise<boolean> | null = null
let storyIndex: Promise<void> | null = null

/** After a failure to add the column or build its index, how long to wait before trying again */
const RETRY_MS = 60 * 60_000
/** After the look for the column itself fails (a busy database), how soon to look again */
export const LOOK_AGAIN_MS = 5 * 60_000

const rowsOf = (r: unknown): unknown[] => ((r as { rows?: unknown[] } | undefined)?.rows ?? [])

/**
 * Make sure signals.story_id exists (production doesn't run knex migrations on deploy), and its index, in the
 * background. Cached; after a failure it answers false, then looks again (in 5 minutes when the look itself
 * failed, an hour after a failed ALTER).
 *
 * Until Dec 1, 2026 grouping waited for the index too, and any failure (the look, or the index build, which
 * takes a lock on the table even when the index is already there) left stories ungrouped for an hour: after the
 * deploy of Dec 1, 2026 at 8:24 AM ET, under load, it failed ("Could not add signals.story_id"). Now a failed look
 * is tried again in 5 minutes, and the index, which only makes grouping quicker, is seen to in the background.
 */
export function ensureStoryIdColumn(): Promise<boolean> {
  if (!storyIdColumn) {
    storyIdColumn = (async () => {
      let there: boolean
      try {
        there = rowsOf(await db.raw(
          `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'signals' AND column_name = 'story_id' LIMIT 1`)).length > 0
      } catch (err) {
        logger.warn({ err }, 'Could not look for signals.story_id (stories stay ungrouped for a few minutes)')
        lookAgainIn(LOOK_AGAIN_MS)
        return false
      }
      if (!there) {
        try {
          // Adding a nullable column is instant, but it needs a moment's exclusive
          // lock: give up after 5 s rather than queue inserts behind a long query
          await db.transaction(async trx => {
            await trx.raw(`SET LOCAL lock_timeout = '5s'`)
            await trx.raw('ALTER TABLE signals ADD COLUMN IF NOT EXISTS story_id uuid')
          })
        } catch (err) {
          logger.warn({ err }, 'Could not add signals.story_id (stories stay ungrouped for now)')
          lookAgainIn(RETRY_MS)
          return false
        }
      }
      void ensureStoryIndex()
      return true
    })()
  }
  return storyIdColumn
}

function lookAgainIn(ms: number): void {
  setTimeout(() => { storyIdColumn = null }, ms).unref?.()
}

/**
 * The column's index, unless it is already there (a look at the catalog takes no lock on the table);
 * CONCURRENTLY: building it must not block inserts on a big table. Grouping never waits on it.
 */
export function ensureStoryIndex(): Promise<void> {
  if (!storyIndex) {
    storyIndex = (async () => {
      const there = rowsOf(await db.raw(
        `SELECT 1 FROM pg_indexes WHERE tablename = 'signals' AND indexname = 'idx_signals_story_created' LIMIT 1`)).length > 0
      if (!there) await db.raw('CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_signals_story_created ON signals (story_id, created_at DESC)')
    })().catch(err => {
      logger.warn({ err }, 'Could not build the story index (stories are grouped meanwhile; tried again in an hour)')
      setTimeout(() => { storyIndex = null }, RETRY_MS).unref?.()
    })
  }
  return storyIndex
}

/**
 * Put signals the same-story rule grouped into one story. Every member, and
 * every signal already in a story with one of them, gets the id of the oldest
 * of them, so two stories that meet become one under the older id.
 * Returns how many signals changed story.
 */
export async function joinStory(ids: string[]): Promise<number> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (unique.length < 2 || !(await ensureStoryIdColumn())) return 0
  const result = await db.raw(
    `WITH members AS (
        SELECT id, created_at FROM signals WHERE id = ANY(?::uuid[])
        UNION
        SELECT s.id, s.created_at FROM signals s
         WHERE s.story_id IN (SELECT story_id FROM signals WHERE id = ANY(?::uuid[]) AND story_id IS NOT NULL)
      ),
      root AS (SELECT id FROM members ORDER BY created_at ASC, id ASC LIMIT 1)
      UPDATE signals SET story_id = (SELECT id FROM root)
       WHERE id IN (SELECT id FROM members)
         AND story_id IS DISTINCT FROM (SELECT id FROM root)`,
    [unique, unique],
  )
  return Number((result as { rowCount?: number } | undefined)?.rowCount ?? 0)
}
