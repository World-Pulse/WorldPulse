/**
 * The join-frequency shadow test (Dec 23, 2026; plan: project doc claude/join-frequency-test.md, approved by Devon
 * Dec 20, pushed on his word via the master chat, Dec 23, 12:18 AM New York). Record only: nothing readers see
 * changes and no story is written.
 *
 * For 48 hours, every hour between the real 3-hourly joining runs (index.ts, COLLECTOR_SLOTS.joinAcrossLanguages),
 * the same two passes run over the last 12 hours, the words pass (storiesToJoin) and the meaning pass
 * (decideMeaningJoins), and record the joins they would make, with each story's size and age, in Redis. Every real
 * run's joins are kept too (recordRealJoins), so each shadow join can be matched to the real run that makes it:
 * how many hours sooner, and the joins the real run never makes (possible wrong merges, read by hand).
 *
 * Not one of COLLECTOR_SLOTS (the push windows' margins): a light read with no writes, and a run lost to a collector
 * restart is just one reading fewer.
 */
import { logger } from '../lib/logger'
import { redis } from '../lib/redis'
import { headlineMeanings, type MeaningSource } from '../lib/meaning'
import { readStoryMembers, storiesToJoin, type JoinStats, type StoryMember } from './correlate'
import { decideMeaningJoins, groupsFromMembers, MEANING_JOIN_MIN } from './join-meaning'

/** The test's end: 48 hours from its push (about 11:15 AM New York, Dec 23) */
export const JOIN_SHADOW_UNTIL = Date.parse('2026-12-25T16:00:00Z')
export const JOIN_SHADOW_HOURS = 12
/** Each shadow run, newest first (about 30 in 48 hours) */
export const JOIN_SHADOW_RUNS_KEY = 'scraper:join-shadow:runs'
/** Each real run's joins, newest first (16 in 48 hours, plus restarts) */
export const JOIN_SHADOW_REAL_KEY = 'scraper:join-shadow:real'
/** The last shadow run's numbers, for the status file (scripts/ops-status.sh, scraper_process: join_shadow) */
export const JOIN_SHADOW_LAST_KEY = 'scraper:join-shadow:last'
const KEEP = 80
const TTL_S = 7 * 24 * 60 * 60
/** The daily video records at 10:30 UTC: no shadow run in that hour */
const VIDEO_HOUR_UTC = 10

/** Whether a shadow run is due at this time: in the test's 48 hours, not a real run's hour, not the video's */
export function shadowDue(now: Date, realEvery = 3, realFirst = 0): boolean {
  if (now.getTime() >= JOIN_SHADOW_UNTIL) return false
  const h = now.getUTCHours()
  if (h === VIDEO_HOUR_UTC) return false
  return ((h - realFirst) % realEvery + realEvery) % realEvery !== 0
}

interface StoryFacts { size: number; ageH: number }

/** Each story's size and age in hours (from its earliest report read) */
export function storyFacts(members: readonly StoryMember[], now: number): Map<string, StoryFacts> {
  const out = new Map<string, StoryFacts>()
  for (const m of members) {
    const t = Date.parse(String((m as { published_at?: unknown }).published_at ?? ''))
    const f = out.get(m.story) ?? { size: m.size ?? 0, ageH: 0 }
    if (Number.isFinite(t)) f.ageH = Math.max(f.ageH, Math.round((now - t) / 360_000) / 10)
    out.set(m.story, f)
  }
  return out
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

/** One shadow run: both passes over the last 12 hours, recorded, nothing written to the stories */
export async function runJoinShadow(options: { members?: StoryMember[]; source?: MeaningSource; now?: number } = {}):
  Promise<{ words: number; meaning: number; ms: number }> {
  const started = options.now ?? Date.now()
  const t0 = Date.now()
  const members = options.members ?? await readStoryMembers(JOIN_SHADOW_HOURS)
  const readMs = Date.now() - t0
  const facts = storyFacts(members, started)
  const fact = (s: string) => facts.get(s) ?? { size: 0, ageH: 0 }

  const t1 = Date.now()
  const stats: JoinStats = { stories: 0, members: 0, candidatePairs: 0, comparisons: 0, capped: false, pairs: 0 }
  const wordPairs = await storiesToJoin(members, 2, undefined, { stats })
  const wordsMs = Date.now() - t1

  const t2 = Date.now()
  const run = await (options.source ?? headlineMeanings)(members.map(m => m.title ?? ''))
  const decision = await decideMeaningJoins(groupsFromMembers(members, run.vectors), { min: MEANING_JOIN_MIN })
  const meaningMs = Date.now() - t2

  const record = {
    at: new Date(started).toISOString(),
    hours: JOIN_SHADOW_HOURS,
    stories: facts.size,
    members: members.length,
    read_ms: readMs,
    words_ms: wordsMs,
    meaning_ms: meaningMs,
    capped: stats.capped,
    skipped: run.skipped,
    words: wordPairs.map(([a, b]) => ({ k: pairKey(a, b), a: fact(a), b: fact(b) })),
    meaning: decision.joins.map(j => ({ k: pairKey(j.a, j.b), score: Math.round(j.score * 1000) / 1000, langs: j.langs,
      a: fact(j.a), b: fact(j.b) })),
  }
  const ms = Date.now() - t0
  const last = { at: record.at, ms, read_ms: readMs, words_ms: wordsMs, meaning_ms: meaningMs, stories: record.stories,
    words: record.words.length, meaning: record.meaning.length, capped: stats.capped, skipped: run.skipped }
  await redis.multi()
    .lpush(JOIN_SHADOW_RUNS_KEY, JSON.stringify(record)).ltrim(JOIN_SHADOW_RUNS_KEY, 0, KEEP - 1).expire(JOIN_SHADOW_RUNS_KEY, TTL_S)
    .setex(JOIN_SHADOW_LAST_KEY, TTL_S, JSON.stringify(last))
    .exec().catch(() => undefined)
  logger.info(last, 'Join shadow test: run recorded (no joins made)')
  return { words: record.words.length, meaning: record.meaning.length, ms }
}

/** A real run's joins (story pairs, before they were joined), kept while the test runs */
export async function recordRealJoins(words: ReadonlyArray<[string, string]>, meaning: ReadonlyArray<{ a: string; b: string }>,
  now = Date.now()): Promise<void> {
  if (now >= JOIN_SHADOW_UNTIL + 6 * 3_600_000) return
  const entry = { at: new Date(now).toISOString(), words: words.map(([a, b]) => pairKey(a, b)),
    meaning: meaning.map(j => pairKey(j.a, j.b)) }
  await redis.multi()
    .lpush(JOIN_SHADOW_REAL_KEY, JSON.stringify(entry)).ltrim(JOIN_SHADOW_REAL_KEY, 0, KEEP - 1).expire(JOIN_SHADOW_REAL_KEY, TTL_S)
    .exec().catch(() => undefined)
}
