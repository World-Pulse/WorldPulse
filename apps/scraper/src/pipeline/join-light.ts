/**
 * The hourly light joining pass (Dec 25, 2026; Devon, 4:48 PM: "Proceed", option 1 of the join-frequency test,
 * project doc claude/join-frequency-test.md). Every hour at :25 UTC between the full 3-hourly runs (index.ts,
 * COLLECTOR_SLOTS.joinAcrossLanguages), both joining passes over the last 12 hours: the words pass and the meaning
 * pass, the latter with a stricter bar than the full run's (LIGHT_JOIN_MIN against MEANING_JOIN_MIN).
 *
 * Why: in the 48-hour test, the 12-hour pass found 281 pairs a full run joined later (2.0 hours sooner, median) and
 * about 480 it never joined, mostly small new stories left outside the full run's 1,500 biggest; of 40 of those read
 * by hand about 6 were different events, scored 0.78-0.89. The stricter bar keeps most of the gain and fewer of those.
 * The full pass, the split pass and the price-story repair stay with the 3-hourly run.
 *
 * Not one of COLLECTOR_SLOTS (the push windows' margins): a run lost to a collector restart is covered by the next
 * hour's, and the full run 10 minutes after a start.
 */
import { logger } from '../lib/logger'
import { redis } from '../lib/redis'
import { joinStoriesAcrossLanguages } from './correlate'
import { joinStoriesByMeaning } from './join-meaning'

export const LIGHT_JOIN_HOURS = 12
/** The light pass's bar for a join by meaning (the full run's is MEANING_JOIN_MIN, 0.75) */
export const LIGHT_JOIN_MIN = 0.85
/** The light pass's own records, so the status file keeps the full run's (join_languages, join_meaning) */
export const LIGHT_WORDS_KEY = 'scraper:join-light:words'
export const LIGHT_MEANING_KEY = 'scraper:join-light:meaning'
/** The last light run in short, for the status file (scripts/ops-status.sh, scraper_process: join_light) */
export const LIGHT_LAST_KEY = 'scraper:join-light:last'
/** The daily video records at 10:30 UTC: no light run in that hour */
const VIDEO_HOUR_UTC = 10

/** Whether a light run is due at this time: not a full run's hour, not the video's */
export function lightDue(now: Date, fullEvery = 3, fullFirst = 0): boolean {
  const h = now.getUTCHours()
  if (h === VIDEO_HOUR_UTC) return false
  return ((h - fullFirst) % fullEvery + fullEvery) % fullEvery !== 0
}

type Passes = {
  words: (hours: number, recordKey: string) => Promise<number>
  meaning: (o: { hours: number; min: number; recordKey: string }) => Promise<{ proposed: number; joined: number; skipped?: unknown }>
}
const LIVE_PASSES: Passes = {
  words: (hours, recordKey) => joinStoriesAcrossLanguages(hours, recordKey),
  meaning: o => joinStoriesByMeaning(o),
}

/** One light run: the words pass, then the meaning pass at the stricter bar, both over the last 12 hours */
export async function runLightJoin(passes: Passes = LIVE_PASSES, now = Date.now()):
  Promise<{ words: number; proposed: number; joined: number; ms: number }> {
  const t0 = Date.now()
  const words = await passes.words(LIGHT_JOIN_HOURS, LIGHT_WORDS_KEY).catch(err => {
    logger.warn({ err }, 'Light join: words pass failed (non-fatal)')
    return 0
  })
  const m = await passes.meaning({ hours: LIGHT_JOIN_HOURS, min: LIGHT_JOIN_MIN, recordKey: LIGHT_MEANING_KEY }).catch(err => {
    logger.warn({ err }, 'Light join: meaning pass failed (non-fatal)')
    return { proposed: 0, joined: 0 }
  })
  const out = { words, proposed: m.proposed, joined: m.joined, ms: Date.now() - t0 }
  await redis.setex(LIGHT_LAST_KEY, 7 * 24 * 60 * 60, JSON.stringify({ at: new Date(now).toISOString(), hours: LIGHT_JOIN_HOURS,
    min: LIGHT_JOIN_MIN, ...out })).catch(() => undefined)
  logger.info(out, 'Light join: hourly pass done')
  return out
}
