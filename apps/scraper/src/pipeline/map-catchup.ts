/**
 * The map catch-up (Dec 17, 2026). An internal review asked for the map's fixes of Dec 16 to reach back to Oct 12
 * (Devon passed it on at 9:58 PM ET). It was tested first on a read-only export (claude/accuracy-dec16.md, "The map
 * catch-up"); Devon, 11:33 PM ET: "Yes and yes" (both writes, and the world-section rule).
 *
 * Once, first: the live outlets' country pass's pins from before it marked them (verified from Dec 16, 13:52 UTC) get
 * its mark, 'outlets-country'. That is a verified report at its country's pin under the country's own name, from a home
 * outlet of that country, whose own words don't give that pin, and that the AI editor didn't place (its record,
 * ai:editor:pins).
 *
 * Then one UTC day at a time, Oct 12 to Dec 16 (the live pass's first window began at 13:52 UTC that day):
 *  1. the day's Russian and Bengali reports in READER_CATCHUP_IDS (map-catchup-data.ts), placed as the reader reads
 *     them now, marked 'reader-catchup';
 *  2. the day's verified stories with no pin, by the live pass's own rule (outletsCountry, the world-section rule
 *     included), the feeds taken out since counted by their country (REMOVED_HOME_FEEDS), marked
 *     'outlets-country-catchup'.
 * A report changes only while it still has no pin; the changed ones go to the search index 200 at a time. A day runs
 * every 10 minutes, only while the feeds gate isn't closed and the 1-minute load is under 7.5; Redis keeps the next day,
 * so a restart carries on. The progress shows in /ops-status.json (pipeline.claude.outlets_country.catchUp).
 * Undo: every change carries its mark (signals.pin_source).
 */

import { readFileSync } from 'node:fs'
import { db } from '../lib/postgres'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'
import { NEWS_SOURCE_REGISTRY, inferGeo, filedPlace, type NewsSource } from '../sources/news-rss'
import { outletsCountry, loadNotHomeOutlets, type StoryReport } from './outlets-country'
import { countryPin } from './geo'
import { countryNameOf } from './world-countries'
import { queueReindex } from './reindex'
import { ensurePinSourceColumn, PIN_SOURCE } from './pin-source'
import { READER_CATCHUP_IDS, REMOVED_READ_FEEDS, REMOVED_HOME_FEEDS } from './map-catchup-data'

/** Devon's OK, Dec 16, 11:33 PM ET ("Yes and yes"); false stops it at its next run */
export const MAP_CATCHUP_ON = true
export const CATCHUP_FIRST_DAY = '2026-10-12'
export const CATCHUP_LAST_DAY = '2026-12-16'
/** The live pass's first window began then: stories verified from then on are its own */
export const CATCHUP_CUT = '2026-12-16T13:52:00Z'

const INTERVAL_MS = 10 * 60_000
const FIRST_RUN_MS = 15 * 60_000
const LOCK_KEY = 'map-catchup:lock'
export const NEXT_KEY = 'map-catchup:next'
export const LIVE_MARKED_KEY = 'map-catchup:live-marked'
export const PROGRESS_KEY = 'map-catchup:progress'
export const DAYS_KEY = 'map-catchup:days'
const EDITOR_PINS_KEY = 'ai:editor:pins'
const GATE_URL = 'https://world-pulse.io/server-daily.json'
const USER_AGENT = 'WorldPulse-Autopilot/1.0 (map catch-up)'
/** The 1-minute load at or over which a run waits for the next */
export const MAX_LOAD = 7.5
/** New York hours in which a run waits (Devon, Dec 17, 2026, 8:03 PM ET, the night's server windows: "Nothing from 3 to 6 AM") */
export const QUIET_HOURS_ET: readonly number[] = [3, 4, 5]

/** The hour in New York, 0 to 23 (UTC-5 if the time zone data is missing) */
export function newYorkHour(now: Date): number {
  try {
    const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(now))
    if (Number.isInteger(h) && h >= 0 && h < 24) return h
  } catch { /* no time zone data */ }
  return (now.getUTCHours() + 19) % 24
}
const BATCH = 200
const KEEP_S = 30 * 86_400

const rowsOf = <T>(r: unknown): T[] => ((r as { rows?: T[] } | undefined)?.rows ?? [])

export const nextDay = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
/** Where a day's stories end: midnight, or the cut on the last day */
export const dayEnd = (day: string): string => (day === CATCHUP_LAST_DAY ? CATCHUP_CUT : `${nextDay(day)}T00:00:00Z`)

export interface CatchUpDeps {
  /** The feeds gate's state from /server-daily.json, or null when unreadable */
  gate: () => Promise<string | null>
  /** The 1-minute load, or null when unreadable */
  load: () => number | null
}

/** The feeds gate, as the server's daily file says; null when it can't be read (then nothing is written) */
export async function readFeedsGate(): Promise<string | null> {
  try {
    const res = await fetch(`${GATE_URL}?t=${Date.now()}`, {
      headers: { 'User-Agent': USER_AGENT, 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) return null
    const doc = await res.json() as { feeds_gate?: { state?: unknown } }
    return typeof doc?.feeds_gate?.state === 'string' ? doc.feeds_gate.state : null
  } catch {
    return null
  }
}

/**
 * The gate's own closing rules, read from the host when /server-daily.json can't be fetched (Dec 17, 2026: from inside
 * the collector the fetch fails, while the same request answers from outside, so the first runs only waited).
 * scripts/server_daily.py closes the gate at 7/8 of the swap space pushed to disk or under 500 MB free (and at a load
 * of 3 per processor, which MAX_LOAD already holds back). A container reads the host's /proc/meminfo. null when it can't
 * be read; 'host' when none of the rules applies.
 */
export function readHostGate(meminfo: () => string = () => readFileSync('/proc/meminfo', 'utf8')): string | null {
  try {
    const text = meminfo()
    const kb = (key: string): number => Number(new RegExp(`^${key}:\\s+(\\d+)\\s*kB`, 'm').exec(text)?.[1] ?? Number.NaN)
    const swapTotal = kb('SwapTotal')
    const swapFree = kb('SwapFree')
    const available = kb('MemAvailable')
    if (![swapTotal, swapFree, available].every(Number.isFinite)) return null
    if (available < 500 * 1024) return 'closed'
    if (swapTotal > 0 && swapTotal - swapFree >= (swapTotal * 7) / 8) return 'closed'
    return 'host'
  } catch {
    return null
  }
}

/** The gate: the server's daily file when it can be fetched, else the host's own numbers by the same rules */
export async function readGate(
  file: () => Promise<string | null> = readFeedsGate,
  host: () => string | null = readHostGate,
): Promise<string | null> {
  return (await file()) ?? host()
}

/** The host's 1-minute load (a container sees the host's) */
export function readLoad(): number | null {
  try {
    const first = Number(readFileSync('/proc/loadavg', 'utf8').split(' ')[0])
    return Number.isFinite(first) ? first : null
  } catch {
    return null
  }
}

const defaultDeps: CatchUpDeps = { gate: () => readGate(), load: readLoad }

/** The feed a report came from: the list now, or a Bengali feed taken out on Dec 17 whose reports are caught up */
export function sourceOf(tags: readonly string[] | null | undefined): NewsSource | undefined {
  const byId = new Map<string, NewsSource>(NEWS_SOURCE_REGISTRY.map(s => [s.id, s]))
  for (const s of REMOVED_READ_FEEDS) if (!byId.has(s.id)) byId.set(s.id, s)
  for (const tag of tags ?? []) {
    const feed = byId.get(tag)
    if (feed) return feed
  }
  return undefined
}

/** The list now, and the feeds taken out since that count with their country (REMOVED_HOME_FEEDS) */
export function feedsWithRemoved(): Map<string, NewsSource> {
  const byId = new Map<string, NewsSource>(NEWS_SOURCE_REGISTRY.map(s => [s.id, s]))
  const template = NEWS_SOURCE_REGISTRY[0]
  for (const [id, cc] of Object.entries(REMOVED_HOME_FEEDS)) {
    if (!byId.has(id) && template) byId.set(id, { ...template, id, name: id, countryCode: cc })
  }
  return byId
}

/** Where the place reader puts a report now */
function placeNow(title: string, summary: string | null, link: string | null, src: NewsSource) {
  return filedPlace(inferGeo(title, summary ?? '', src), title, link ?? undefined, src)
}

/** A query with a 90-second cap, so the catch-up never holds the database long */
async function capped(sql: string, bindings: unknown[]): Promise<unknown> {
  return db.transaction(async trx => {
    await trx.raw(`SET LOCAL statement_timeout = '90s'`)
    return trx.raw(sql, bindings)
  })
}

/** Every country's name as the pass writes it, for the live pins' look-up */
function countryNames(): string[] {
  const names = new Set<string>()
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  for (const a of A) for (const b of A) {
    const name = countryPin(a + b) ? countryNameOf(a + b) : null
    if (name) names.add(name)
  }
  return [...names]
}

/** Mark the live pass's pins set before its mark (once). Returns how many */
export async function markLivePins(notHome: ReadonlySet<string>): Promise<number> {
  const since = new Date(Date.parse(CATCHUP_CUT) - 3 * 86_400_000).toISOString()
  const found = rowsOf<{ id: string; title: string; summary: string | null; link: string | null; tags: string[] | null;
    cc: string | null; name: string | null; lat: number | null; lng: number | null }>(await capped(
    `SELECT id::text AS id, title, summary, original_urls[1] AS link, tags, country_code AS cc, location_name AS name,
            ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
       FROM signals
      WHERE status = 'verified' AND created_at >= ? AND verified_at >= ? AND location IS NOT NULL
        AND pin_source IS NULL AND location_name = ANY(?::text[])`,
    [since, CATCHUP_CUT, countryNames()],
  ))
  const editor = new Set<string>()
  for (const entry of await redis.lrange(EDITOR_PINS_KEY, 0, -1)) {
    try {
      const id = (JSON.parse(entry) as { id?: unknown }).id
      if (typeof id === 'string') editor.add(id)
    } catch { /* not a pin record */ }
  }
  const byId = feedsWithRemoved()
  const ids: string[] = []
  let read = 0
  for (const r of found) {
    const cc = (r.cc ?? '').trim().toUpperCase()
    const pin = countryPin(cc)
    if (!pin || r.name !== countryNameOf(cc) || r.lat === null || r.lng === null) continue
    if (Math.abs(Number(r.lat) - pin.lat) > 0.0002 || Math.abs(Number(r.lng) - pin.lng) > 0.0002) continue
    if (editor.has(r.id)) continue
    // a home outlet of that country
    const feed = (r.tags ?? []).map(t => byId.get(t)).find(Boolean)
    if (!feed || feed.countryCode.toUpperCase() !== cc || notHome.has(feed.id)) continue
    // not the reader's own country-wide pin
    const src = sourceOf(r.tags)
    if (src) {
      // the place reader takes some milliseconds a report: give the collector's other work its turn every 25
      if (++read % 25 === 0) await new Promise<void>(resolve => setImmediate(resolve))
      const now = placeNow(r.title, r.summary, r.link, src)
      if (now.countryCode === cc && now.locationName === r.name) continue
    }
    ids.push(r.id)
  }
  let marked = 0
  for (let i = 0; i < ids.length; i += BATCH) {
    const result = await db.raw(
      'UPDATE signals SET pin_source = ? WHERE id = ANY(?::uuid[]) AND pin_source IS NULL',
      [PIN_SOURCE.outletsCountry, ids.slice(i, i + BATCH)],
    )
    marked += Number((result as { rowCount?: number } | undefined)?.rowCount ?? 0)
  }
  return marked
}

/** Part 1 of a day: its Russian and Bengali reports placed as the reader reads them now. Returns the changed ids */
export async function placeReaderDay(day: string): Promise<string[]> {
  const ids = READER_CATCHUP_IDS[day] ?? []
  const changed: string[] = []
  for (let i = 0; i < ids.length; i += BATCH) {
    const rows = rowsOf<{ id: string; title: string; summary: string | null; link: string | null; tags: string[] | null }>(await capped(
      `SELECT id::text AS id, title, summary, original_urls[1] AS link, tags
         FROM signals
        WHERE id = ANY(?::uuid[]) AND location IS NULL`,
      [ids.slice(i, i + BATCH)],
    ))
    const before = changed.length
    for (const r of rows) {
      const src = sourceOf(r.tags)
      if (!src) continue
      const f = placeNow(r.title, r.summary, r.link, src)
      if (f.lat === null || f.lng === null) continue
      const result = await db.raw(
        'UPDATE signals SET location = ST_MakePoint(?, ?), location_name = ?, country_code = ?, pin_source = ? WHERE id = ?::uuid AND location IS NULL',
        [f.lng, f.lat, f.locationName, f.countryCode, PIN_SOURCE.readerCatchUp, r.id],
      )
      if (Number((result as { rowCount?: number } | undefined)?.rowCount ?? 0) > 0) changed.push(r.id)
    }
    // each batch's changes to the search index as they are made (a run that fails later still sends them)
    if (changed.length > before) await queueReindex(changed.slice(before))
  }
  return changed
}

interface Member extends StoryReport {
  id: string
  story: string
  status: string
  created_at: Date | string
  verified_at: Date | string | null
}

/** Part 2 of a day: its verified stories with no pin at their outlets' country. Returns the changed ids, by country */
export async function outletsCountryDay(day: string, notHome: ReadonlySet<string>): Promise<{ ids: string[]; stories: number; countries: Record<string, number> }> {
  const out = { ids: [] as string[], stories: 0, countries: {} as Record<string, number> }
  const found = rowsOf<{ ids: string[] | null }>(await capped(
    `SELECT array_agg(DISTINCT story_id)::text[] AS ids
       FROM signals
      WHERE status = 'verified' AND location IS NULL AND story_id IS NOT NULL AND created_at >= ? AND created_at < ?`,
    [`${day}T00:00:00Z`, dayEnd(day)],
  ))
  const stories = found[0]?.ids ?? []
  if (stories.length === 0) return out
  const byStory = new Map<string, Member[]>()
  for (let i = 0; i < stories.length; i += 2_000) {
    const members = rowsOf<Member>(await capped(
      `SELECT id::text AS id, story_id::text AS story, status::text AS status, created_at, verified_at, tags,
              category::text AS category, (location IS NOT NULL) AS pinned, original_urls[1] AS link
         FROM signals
        WHERE story_id = ANY(?::uuid[])`,
      [stories.slice(i, i + 2_000)],
    ))
    for (const m of members) {
      const list = byStory.get(m.story) ?? []
      list.push(m)
      byStory.set(m.story, list)
    }
  }
  const byId = feedsWithRemoved()
  const cut = Date.parse(CATCHUP_CUT)
  const first = Date.parse(`${CATCHUP_FIRST_DAY}T00:00:00Z`)
  const time = (t: Date | string | null) => (t === null ? NaN : t instanceof Date ? t.getTime() : Date.parse(t))
  let sent = 0
  for (const members of byStory.values()) {
    const code = outletsCountry(members.map(m => ({ tags: m.tags, category: m.category, pinned: m.pinned === true, link: m.link ?? null })), byId, notHome)
    if (!code) continue
    // the pass pins each verified report of the story with no pin: here those verified before the cut, stored after Oct 12
    const rows = members.filter(m => m.status === 'verified' && m.pinned !== true
      && (Number.isFinite(time(m.verified_at)) ? time(m.verified_at) : time(m.created_at)) < cut && time(m.created_at) >= first)
    if (rows.length === 0) continue
    const point = countryPin(code)!
    const name = countryNameOf(code)!
    let pinned = 0
    for (const r of rows) {
      const result = await db.raw(
        'UPDATE signals SET location = ST_MakePoint(?, ?), location_name = ?, country_code = ?, pin_source = ? WHERE id = ?::uuid AND location IS NULL',
        [point.lng, point.lat, name, code, PIN_SOURCE.outletsCountryCatchUp, r.id],
      )
      if (Number((result as { rowCount?: number } | undefined)?.rowCount ?? 0) > 0) {
        out.ids.push(r.id)
        pinned++
      }
    }
    if (pinned > 0) {
      out.stories++
      out.countries[code] = (out.countries[code] ?? 0) + 1
    }
    // to the search index 200 at a time, as they are made (a run that fails later still sends them)
    if (out.ids.length - sent >= BATCH) {
      await queueReindex(out.ids.slice(sent))
      sent = out.ids.length
    }
  }
  if (out.ids.length > sent) await queueReindex(out.ids.slice(sent))
  return out
}

export interface CatchUpProgress {
  at: string
  /** The next UTC day to do; null once done */
  next: string | null
  done: boolean
  /** The live pass's earlier pins marked (null until that step ran) */
  liveMarked: number | null
  days: number
  reader: number
  stories: number
  reports: number
  /** Why the last run waited, if it did */
  waiting?: string
  error?: string
}

async function progress(): Promise<CatchUpProgress> {
  try {
    const raw = await redis.get(PROGRESS_KEY)
    if (raw) return JSON.parse(raw) as CatchUpProgress
  } catch { /* start afresh */ }
  return { at: new Date().toISOString(), next: CATCHUP_FIRST_DAY, done: false, liveMarked: null, days: 0, reader: 0, stories: 0, reports: 0 }
}

async function saveProgress(p: CatchUpProgress): Promise<void> {
  await redis.set(PROGRESS_KEY, JSON.stringify(p), 'EX', KEEP_S)
}

/** One run: the live pins once, then one day. Returns the progress after it */
export async function runMapCatchUp(now = new Date(), deps: CatchUpDeps = defaultDeps): Promise<CatchUpProgress> {
  const p = await progress()
  p.at = now.toISOString()
  delete p.waiting
  delete p.error
  if (p.done || !MAP_CATCHUP_ON) return p
  if (await redis.set(LOCK_KEY, '1', 'EX', 1_200, 'NX') !== 'OK') return p
  try {
    if (QUIET_HOURS_ET.includes(newYorkHour(now))) {
      p.waiting = 'quiet hours: 3 to 6 AM New York time'
      return p
    }
    const gate = await deps.gate()
    if (gate === null || gate === 'closed') {
      p.waiting = gate === null ? 'the feeds gate could not be read' : 'the feeds gate is closed'
      return p
    }
    const load = deps.load()
    if (load === null || load >= MAX_LOAD) {
      p.waiting = load === null ? 'the load could not be read' : `the 1-minute load is ${load}`
      return p
    }
    if (!(await ensurePinSourceColumn())) {
      p.waiting = 'signals.pin_source is not there yet'
      return p
    }
    const notHome = loadNotHomeOutlets()
    if (!notHome) {
      p.waiting = 'no list of agencies and international outlets'
      return p
    }

    if (p.liveMarked === null) {
      p.liveMarked = await markLivePins(notHome)
      await redis.set(LIVE_MARKED_KEY, String(p.liveMarked), 'EX', KEEP_S)
      logger.info({ marked: p.liveMarked }, 'Map catch-up: the live outlets\' country pins marked')
      return p
    }

    const day = p.next ?? CATCHUP_FIRST_DAY
    // the reader first: a report it places leaves its story's other reports to it, not to the outlets' country
    const reader = await placeReaderDay(day)
    const outlets = await outletsCountryDay(day, notHome)
    const record = { day, reader: reader.length, stories: outlets.stories, reports: outlets.ids.length, countries: outlets.countries, at: p.at }
    await redis.rpush(DAYS_KEY, JSON.stringify(record))
    await redis.expire(DAYS_KEY, KEEP_S)
    p.days++
    p.reader += reader.length
    p.stories += outlets.stories
    p.reports += outlets.ids.length
    p.next = day === CATCHUP_LAST_DAY ? null : nextDay(day)
    p.done = p.next === null
    await redis.set(NEXT_KEY, p.next ?? 'done', 'EX', KEEP_S)
    logger.info(record, 'Map catch-up: day %s done (%d placed by the reader, %d stories at their outlets\' country)', day, reader.length, outlets.stories)
    if (p.done) logger.info(p, 'Map catch-up: finished')
  } catch (err) {
    p.error = err instanceof Error ? err.message : String(err)
    logger.warn({ err }, 'Map catch-up: run failed (non-fatal; the same day again next run)')
  } finally {
    await saveProgress(p).catch(() => undefined)
    await redis.del(LOCK_KEY).catch(() => undefined)
  }
  return p
}

/** Every 10 minutes from 15 minutes after the start, until done */
export function startMapCatchUp(): void {
  if (!MAP_CATCHUP_ON) return
  let timer: ReturnType<typeof setInterval> | null = null
  const run = () => {
    runMapCatchUp()
      .then(p => { if (p.done && timer) { clearInterval(timer); timer = null } })
      .catch(err => logger.warn({ err }, 'Map catch-up failed (non-fatal)'))
  }
  setTimeout(() => {
    run()
    timer = setInterval(run, INTERVAL_MS)
    timer.unref?.()
  }, FIRST_RUN_MS).unref?.()
}
