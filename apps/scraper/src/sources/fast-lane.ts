/**
 * The fast lane (Dec 13, 2026). A full cycle reads every feed once in 30 minutes, so a new article waits about 15
 * minutes on average before the reader sees it. The feeds that most often carry a story's first report are read
 * every FAST_LANE_GAP_MS instead, beside the cycle. Each read asks "anything new?" first (the feed's ETag and
 * Last-Modified, every read, cycle included), so an unchanged feed answers 304 with no body and costs almost nothing.
 *
 * Which feeds: once a day, the first report of every story of the last FAST_LANE_DAYS days that grew to
 * FAST_LANE_MIN_REPORTS of the reader's reports or more from feeds of FAST_LANE_MIN_COUNTRIES countries or more,
 * counted by the feed that carried it; the FAST_LANE_SIZE feeds counted most often (pickHotFeeds). Kept in
 * FAST_LANE_KEY so a restart doesn't ask the database again.
 *
 * Off: set news-rss:fast-lane:off in Redis (anything; checked every tick), or FAST_LANE=off and recreate the
 * collector. Dec 14, 2026 (Devon, 6:36 PM: "We need to slow to speed social reading it's to much for the server"):
 * 100 feeds every 3 minutes had raised the collector from about 0.4 to 0.6 processors and the load per processor from
 * about 1.25 to 1.7; then 40 feeds every 5 minutes. Since then the feeds come from stories that crossed borders, and
 * there is no fast read at all while the server is busy (serverBusy: the 5-minute load per processor above
 * FAST_LANE_LOAD_LIMIT).
 * Dec 22, 2026 (Devon, 11:28 PM: "test it for 24 hrs"), with the server at 8 processors since Dec 19: the old pace
 * again, 100 feeds every 3 minutes, for one day. Dec 23 (Devon, 4:27 PM: "Proceed"): kept, with no end date. In the
 * test's first 16 hours the lane brought in about 1.9 times as many articles early as at 40 every 5 minutes, for
 * about 0.14 more processors of the server's 8; the load per processor stayed near 0.7.
 *
 * Dec 25, 2026 (Devon, 2:22 AM: "Yes", to putting the early-edge chat's new sources on the fast checker as they go
 * live; 1:53 PM: "Yes", to listing the outlets that brought in the gap list's surprise stories and aren't chosen): the
 * feed file's "fastLane" ids (feed-file.ts readFastLanePins) are read fast too, on top of the choice
 * (withPins). The choice ranks feeds by the stories they were first on over two days, so a source added that day has
 * no record and can't be chosen; on the regular cycle half of its new articles waited about 21 minutes on Dec 24. A
 * listed id the lane can't read (not a feed yet, parked, read from its pages) is passed over each time. Their reads
 * are counted apart too (pin_read, pin_found), and enough feeds are read a tick for the whole lane (fastLaneMax).
 *
 * Counted per UTC hour in fastLaneStatsKey (read, not_modified, found, feeds_found, saved_min, paused_busy) and in
 * the reader's timing (/ops-status.json → pipeline.coverage.reader.lanes). Since Dec 24, 2026 every lane's pickups
 * per hour too (pickupStatsKey), and both are kept for good in Postgres (keepReaderCounts, lib/kept-counts.ts).
 */
import os from 'node:os'
import type { Knex } from 'knex'
import { keepCounts } from '../lib/kept-counts'

export const FAST_LANE_KEY = 'news-rss:fast-lane'
export const FAST_LANE_OFF_KEY = 'news-rss:fast-lane:off'
export const fastLaneStatsKey = (hour: string): string => `news-rss:fast-lane:h:${hour}`
export const FAST_LANE_STATS_KEEP_S = 10 * 24 * 3_600

const envInt = (name: string, dflt: number, min: number, max: number): number => {
  const n = Number.parseInt(process.env[name] || '', 10)
  return Number.isFinite(n) && n >= min && n <= max ? n : dflt
}

/** FAST_LANE=off leaves it out from the start */
export const FAST_LANE_ON = (process.env.FAST_LANE || 'on').toLowerCase() !== 'off'
export const FAST_LANE_SIZE = envInt('FAST_LANE_SIZE', 100, 1, 400)
/** A fast-lane feed is read again this long after its last read (by the cycle, the lane or an out-of-turn read) */
export const FAST_LANE_GAP_MS = envInt('FAST_LANE_GAP_MIN', 3, 1, 30) * 60_000
export const FAST_LANE_TICK_MS = 15_000
/** Feeds read at most per tick: 9 every 15 s is 36 a minute, enough for 100 feeds every 3 minutes */
export const FAST_LANE_MAX = 9
export const FAST_LANE_DAYS = 2
/** The choice's own time limit, and the wait after a choice that failed */
export const FAST_LANE_QUERY_TIMEOUT_MS = 45_000
export const FAST_LANE_RETRY_MS = 6 * 3_600_000
export const FAST_LANE_MIN_REPORTS = 3
/** A counted story has reports from feeds of at least this many countries (Dec 14: stories that cross borders) */
export const FAST_LANE_MIN_COUNTRIES = 2
/** The choice's rules; a choice kept in Redis under older rules is made again (3: the full pace's 100 feeds, ranked) */
export const FAST_LANE_CHOICE_VERSION = 3
/** No fast-lane read while the 5-minute load per processor is above this (10 on the server's 8 since Dec 19, 2026) */
export const FAST_LANE_LOAD_LIMIT = 1.25

/** How many feeds the choice keeps, ranked: all the lane reads */
export const FAST_LANE_CHOICE_SIZE = FAST_LANE_SIZE

/** The pace (pure): FAST_LANE_SIZE feeds every FAST_LANE_GAP_MS, at most FAST_LANE_MAX a tick */
export function fastLanePace(): { size: number; gap: number; max: number } {
  return { size: FAST_LANE_SIZE, gap: FAST_LANE_GAP_MS, max: FAST_LANE_MAX }
}

/**
 * Whether the server is busy (pure but for its defaults): the 5-minute load average per processor against a limit.
 * The collector's container sees the server's own load and processors.
 */
export function serverBusy(
  limitPerCpu: number,
  loadavg: () => number[] = os.loadavg,
  cpus: number = os.cpus().length || 1,
): { busy: boolean; perCpu: number } {
  const perCpu = (loadavg()[1] ?? 0) / Math.max(1, cpus)
  return { busy: perCpu > limitPerCpu, perCpu: Math.round(perCpu * 100) / 100 }
}
/** The choice is made again after this long */
export const FAST_LANE_REFRESH_MS = 24 * 3_600_000

export interface HotFeeds {
  /** The rules it was chosen under (FAST_LANE_CHOICE_VERSION) */
  v?: number
  at: string
  ids: string[]
  /** Stories counted (first reports of stories that grew), and those whose first report came from a chosen feed */
  stories: number
  covered: number
  /** The chosen feeds' counts, in order */
  counts: number[]
}

/**
 * The feeds to read fast (pure). rows: each counted story's first report, with the feed the reader filed it under
 * (its third tag) and all its tags. A feed that can't be read fast (a parked feed, one read from its pages) is passed
 * over; so is a feed the list no longer has.
 */
export function pickHotFeeds(
  rows: ReadonlyArray<{ feed?: string | null; tags?: readonly string[] | null }>,
  readable: ReadonlySet<string>,
  size = FAST_LANE_SIZE,
  now = Date.now(),
): HotFeeds {
  const counts = new Map<string, number>()
  let stories = 0
  for (const r of rows) {
    let id = r.feed && readable.has(r.feed) ? r.feed : null
    // the reader files its own id third (['news', 'rss', <id>, ...]); older or repaired tags are searched
    if (!id) id = (r.tags ?? []).find(t => readable.has(t)) ?? null
    stories++
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, size)
  return {
    v: FAST_LANE_CHOICE_VERSION,
    at: new Date(now).toISOString(),
    ids: ranked.map(([id]) => id),
    stories,
    covered: ranked.reduce((n, [, c]) => n + c, 0),
    counts: ranked.map(([, c]) => c),
  }
}

/**
 * Each counted story's first report's feed: FAST_LANE_DAYS days of the reader's own reports, stories of
 * FAST_LANE_MIN_REPORTS of them or more from feeds of FAST_LANE_MIN_COUNTRIES countries or more (the feed's country is
 * its fourth tag). One grouping of about 80,000 small rows, at most FAST_LANE_QUERY_TIMEOUT_MS. Dec 13, 10:50 PM: the
 * first version, which grouped three days of every report with all its tags, ran past the pool's 120 s on the server
 * and was tried again every 15 s; a failed choice now waits FAST_LANE_RETRY_MS.
 */
export async function loadFirstReports(
  db: Knex,
  days = FAST_LANE_DAYS,
  minReports = FAST_LANE_MIN_REPORTS,
  minCountries = FAST_LANE_MIN_COUNTRIES,
): Promise<Array<{ feed: string | null; tags: string[] | null }>> {
  return db.transaction(async trx => {
    await trx.raw(`SET LOCAL statement_timeout = ${FAST_LANE_QUERY_TIMEOUT_MS}`)
    const res = await trx.raw(
      `WITH s AS MATERIALIZED (
         SELECT COALESCE(story_id, id) AS story, created_at, tags[3] AS feed, tags[4] AS cc
         FROM signals
         WHERE created_at > now() - make_interval(days => ?)
           AND status IN ('verified', 'pending')
           AND tags @> ARRAY['news', 'rss']::text[]
       ), g AS (
         SELECT story, min(created_at) AS first
         FROM s
         GROUP BY story
         HAVING count(*) >= ? AND count(DISTINCT cc) >= ?
       )
       SELECT s.feed FROM s JOIN g ON g.story = s.story AND s.created_at = g.first`,
      [days, minReports, minCountries],
    ) as { rows?: Array<{ feed: string | null }> }
    return (res.rows ?? []).map(r => ({ feed: r.feed, tags: null }))
  })
}

/**
 * Which fast-lane feeds to read now (pure): those not read for FAST_LANE_GAP_MS by the cycle, the lane or an
 * out-of-turn read, longest-unread first, at most max; a feed being read right now waits.
 */
export function pickFastReads(
  hot: readonly string[],
  now: number,
  opts: {
    canRead: (id: string) => boolean
    lastRead: (id: string) => number | undefined
    busy?: ReadonlySet<string>
    gap?: number
    max?: number
  },
): string[] {
  const { canRead, lastRead, busy = new Set<string>(), gap = FAST_LANE_GAP_MS, max = FAST_LANE_MAX } = opts
  const due: Array<{ id: string; at: number }> = []
  const seen = new Set<string>()
  for (const id of hot) {
    if (seen.has(id)) continue
    seen.add(id)
    if (!canRead(id) || busy.has(id)) continue
    const at = lastRead(id)
    if (at !== undefined && now - at < gap) continue
    due.push({ id, at: at ?? 0 })
  }
  return due.sort((a, b) => a.at - b.at).slice(0, max).map(d => d.id)
}

/**
 * The lane's feeds (pure): the choice first, in its order, then each listed feed (the feed file's "fastLane") that the
 * lane can read and the choice doesn't hold, in the file's order. pinned: the listed feeds read, in that order.
 */
export function withPins(
  chosen: readonly string[],
  pins: readonly string[],
  canRead: (id: string) => boolean,
): { ids: string[]; pinned: string[] } {
  const ids = [...new Set(chosen)]
  const held = new Set(ids)
  const pinned: string[] = []
  for (const id of pins) {
    if (held.has(id) || !canRead(id)) continue
    held.add(id)
    ids.push(id)
    pinned.push(id)
  }
  return { ids, pinned }
}

/**
 * Feeds read at most per tick for a lane of n feeds (pure): FAST_LANE_MAX (9 a tick reads 108 feeds every 3
 * minutes), or as many as n feeds every gap need, so the listed feeds never slow the chosen ones.
 */
export function fastLaneMax(n: number, gap = FAST_LANE_GAP_MS, tick = FAST_LANE_TICK_MS, floor = FAST_LANE_MAX): number {
  return Math.max(floor, Math.ceil(n * tick / Math.max(tick, gap)))
}

// ─── "ANYTHING NEW?" ──────────────────────────────────────────────────────────

/** Each feed's ETag and Last-Modified from its last full answer: a hash of feed id → SavedValidators */
export const VALIDATORS_KEY = 'news-rss:validators'
/**
 * A feed answering 304 for this long is read in full once (a server whose 304 is wrong can't hide new articles
 * for longer); a full answer refreshes the time.
 */
export const VALIDATORS_MAX_AGE_MS = 2 * 3_600_000

export interface SavedValidators { u: string; e?: string; m?: string; t: number }

/** The request headers asking "anything new?", or none (pure) */
export function validatorHeaders(saved: SavedValidators | null | undefined, feedUrl: string, now: number): Record<string, string> {
  if (!saved || saved.u !== feedUrl || !(now - saved.t < VALIDATORS_MAX_AGE_MS)) return {}
  const h: Record<string, string> = {}
  if (saved.e) h['If-None-Match'] = saved.e
  if (saved.m) h['If-Modified-Since'] = saved.m
  return h
}

/** What to keep from a full answer (pure): its ETag and Last-Modified, or null when it sent neither */
export function validatorsToKeep(
  answer: { etag?: string; lastModified?: string },
  feedUrl: string,
  now: number,
): SavedValidators | null {
  const e = answer.etag?.trim().slice(0, 300) || undefined
  const m = answer.lastModified?.trim().slice(0, 100) || undefined
  if (!e && !m) return null
  return { u: feedUrl, ...(e ? { e } : {}), ...(m ? { m } : {}), t: now }
}

export function parseValidators(raw: string | null | undefined): SavedValidators | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as SavedValidators
    return v && typeof v.u === 'string' && Number.isFinite(v.t) ? v : null
  } catch { return null }
}

// ─── HOW LONG ARTICLES WAITED ─────────────────────────────────────────────────

/** Which part of the reader read a feed */
export type ReadLane = 'cycle' | 'fast' | 'next'
/** Minutes from an article's own date to its storing, in buckets: under 2, 2-5, 5-10, 10-20, 20-40, 40-360 */
export const LAG_BUCKETS_MIN = [2, 5, 10, 20, 40, 360] as const

/**
 * The bucket of an article's wait (pure), or null when its date can't be trusted: missing, unreadable, ahead of now
 * by more than 2 minutes (a clock or a time zone off), or more than 6 hours back (a backlog, not a wait).
 */
export function lagBucket(pubDate: string | undefined, now: number): number | null {
  if (!pubDate) return null
  const t = new Date(pubDate).getTime()
  if (!Number.isFinite(t) || t > now + 2 * 60_000) return null
  const min = Math.max(0, now - t) / 60_000
  const i = LAG_BUCKETS_MIN.findIndex(b => min < b)
  return i >= 0 ? i : null
}

export interface LaneCounts { reads: number; not_modified: number; created: number; lag: number[] }
export const emptyLane = (): LaneCounts => ({ reads: 0, not_modified: 0, created: 0, lag: LAG_BUCKETS_MIN.map(() => 0) })

// ─── KEPT FOR GOOD (Dec 24, 2026) ─────────────────────────────────────────────

/**
 * The reader's pickups per UTC hour: per lane, its new articles ("<lane>:new") and how long those with a date that
 * can be trusted had waited ("<lane>:<minutes>", LAG_BUCKETS_MIN's buckets). The timing note above starts again at
 * every restart; this one doesn't, and lib/kept-counts.ts keeps every hour of it in Postgres.
 */
export const pickupStatsKey = (hour: string): string => `news-rss:pickup:h:${hour}`
/** Long enough for the copy into Postgres, which runs every 10 minutes */
export const PICKUP_KEEP_S = 3 * 86_400
export const LAG_BUCKET_NAMES = ['0-2', '2-5', '5-10', '10-20', '20-40', '40-360'] as const

/** An hour's key, YYYYMMDDHH (UTC, pure) */
export const hourKey = (at: number): string => new Date(at).toISOString().slice(0, 13).replace(/[-T]/g, '')

/** What one read adds to its hour (pure): the lane's new articles and, per bucket, those that had waited that long */
export function pickupFields(lane: ReadLane, created: number, lagBuckets: readonly number[]): Record<string, number> {
  const out: Record<string, number> = {}
  if (created > 0) out[`${lane}:new`] = created
  for (const b of lagBuckets) {
    const name = LAG_BUCKET_NAMES[b]
    if (name) out[`${lane}:${name}`] = (out[`${lane}:${name}`] ?? 0) + 1
  }
  return out
}

/**
 * The reader's counts kept for good (Devon, Dec 24, 2026, 12:40 PM ET: "You can record everything you need to in the
 * background ... server work .. not Claude work"): the fast lane's hours (fastLaneStatsKey, 10 days in Redis) and
 * the pickups' (pickupStatsKey), the hour now and the two before every 10 minutes; the first copy also takes what
 * Redis still holds.
 */
export function keepReaderCounts(): void {
  keepCounts({ name: 'fast_lane', every: 'hour', key: fastLaneStatsKey, from: 0, to: 2, firstTo: 10 * 24 })
  keepCounts({ name: 'pickup', every: 'hour', key: pickupStatsKey, from: 0, to: 2, firstTo: 3 * 24 })
}
