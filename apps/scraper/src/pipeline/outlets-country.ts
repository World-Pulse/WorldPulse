/**
 * The outlets' country (Dec 16, 2026; Devon, 7:43 AM ET, on the weekly accuracy read: "we really need to improve these
 * numbers"). The Dec 12 read found 106 of 192 verified stories pinned right (55%); 69 of the 86 misplaced had no pin, 58
 * of them stories that plainly belong to one country: its own politics, a named town, a local crime or accident.
 *
 * Most of those come from outlets that write for their own country and name no place, because their readers know
 * where they are ("the Supreme Court asks the Centre ...", "a cold wave in 10 districts"). So every 5 minutes a story
 * that turned verified in the last 3 hours with no pin gets its outlets' country, when every report of it comes from a
 * national, local or specialist outlet of that one country: drawn as the country, at its capital's point under the
 * country's own name, as a country-wide story is (geo.ts countryPin; apps/web/src/lib/map-countrywide.ts draws it as the
 * country), never as a town. A story with a pin keeps it, and so does a story any report of which has a pin.
 *
 * Read by hand on Dec 16 (verified stories from 10:48 AM to 12:51 PM UTC): of 97 stories it would pin, 91 were that
 * country's news, 5 another's (the UN's next Secretary-General and a US court's summons to Modi in Bangladesh's papers,
 * an Indian businesswoman in Bangladesh's, Sweden's bell for Thailand's Queen Mother in Thailand's, a history of the
 * countries freed in the 1970s) and 1 was unclear. Left out, as most of the misses before them were: sports,
 * technology, science, space and culture stories (a World Cup final, Taylor Swift's Oscar song, BLACKPINK's Lisa, a
 * chip's benchmark), and news agencies, international outlets, official sources and aggregators
 * (config/feeds/not-home-outlets.json), which carry other countries' news too.
 *
 * From Dec 17, 2026 each pin it sets is marked signals.pin_source = 'outlets-country' (pin-source.ts), so these pins,
 * drawn from the outlets and not from the story's words, can be told apart and counted (an internal review's ask;
 * Devon, Dec 16, 10:22 PM ET: "1&2 ok"). And a story is left out when a report's web address sits in its outlet's
 * world or foreign section ("/world/", "/svet/", "/mundo/", "/dunya/", "/kulfold/"...): read by hand on the map
 * catch-up's sample (100 stories), that removed 3 of the 7 wrong pins (migrants off the Canary Islands in Ukrainian papers,
 * the UN Security Council's vote, a home tip from El Cronista's US section) and 1 unclear, and no right one; it leaves out
 * about 3% of the stories (Devon, Dec 16, 11:33 PM ET: "Yes and yes").
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { db } from '../lib/postgres'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'
import { NEWS_SOURCE_REGISTRY, type NewsSource } from '../sources/news-rss'
import { feedFilePath } from '../sources/feed-file'
import { countryPin } from './geo'
import { countryNameOf } from './world-countries'
import { reindexLater } from './reindex'
import { ensurePinSourceColumn, PIN_SOURCE } from './pin-source'

export const OUTLETS_COUNTRY_INTERVAL_MS = 5 * 60_000
/** How far back a pass looks for stories that turned verified */
export const OUTLETS_COUNTRY_WINDOW_MS = 3 * 3_600_000
/** Stories a pass reads at most (about 1,400 an hour turn verified, about a third of them with no pin, Dec 16) */
const MAX_PER_PASS = 2_000
/** Stories of these kinds are news from anywhere, whoever tells them */
export const ANY_COUNTRY_CATEGORIES: ReadonlySet<string> = new Set(['sports', 'technology', 'science', 'space', 'culture'])

const LOCK_KEY = 'pins:outlets-country:lock'
const STATS_KEY = 'pins:outlets-country:last'
const RECENT_KEY = 'pins:outlets-country:recent'
const RECENT_KEPT = 300
export const outletsCountryDayKey = (now = new Date()) => `pins:outlets-country:day:${now.toISOString().slice(0, 10)}`

/** The kinds of outlet whose stories aren't only their own country's */
export const NOT_HOME_KINDS = ['agency', 'international', 'official', 'aggregator'] as const

/**
 * config/feeds/not-home-outlets.json, beside the feed file (on the server, in the folder mounted into the collector), so
 * an agency or international outlet added with new feeds counts here with no rebuild. Written by
 * scripts/outlets/build-outlet-directory.py from scripts/outlets/outlet-kinds.json.
 */
export function notHomeFilePath(env: NodeJS.ProcessEnv = process.env): string {
  return join(dirname(feedFilePath(env)), 'not-home-outlets.json')
}

/** Those outlets' feeds by id, read afresh for each pass; null when the file is missing or names none (then nothing is pinned) */
export function loadNotHomeOutlets(file: string = notHomeFilePath()): ReadonlySet<string> | null {
  try {
    const kinds = (JSON.parse(readFileSync(file, 'utf8')) as { kinds?: Record<string, unknown> } | null)?.kinds ?? {}
    const ids = new Set<string>()
    for (const kind of NOT_HOME_KINDS) {
      const list = kinds[kind]
      if (Array.isArray(list)) for (const id of list) if (typeof id === 'string' && id) ids.add(id)
    }
    return ids.size > 0 ? ids : null
  } catch {
    return null
  }
}

/** One report of a story, as the pass reads it */
export interface StoryReport {
  tags: readonly string[] | null
  category: string | null
  pinned: boolean
  /** Its web address (the first of original_urls), when known */
  link?: string | null
}

/**
 * A world or foreign section in a web address's path: the outlet filed it as another country's news (Dec 17, 2026).
 * English, Spanish and Portuguese, French, German, Italian, Czech, Slovak and the Balkans' languages, Polish, Hungarian,
 * Turkish, Hindi; and El Cronista's US section ("/usa/").
 */
export const WORLD_SECTION = /(?:^|\/)(?:world|world-news|worldnews|world-politics|kulfold|foreign|international|internacional|internacionales|mundo|monde|welt|esteri|ausland|svet|swiat|zagranica|vilag|dunya|duniya|usa|global|politica-internacional)(?:\/|-|$)/i

/** Whether a report's web address sits in a world or foreign section (its path only) */
export function inWorldSection(link: string | null | undefined): boolean {
  if (!link) return false
  try {
    return WORLD_SECTION.test(new URL(link).pathname)
  } catch {
    return false
  }
}

/** The feed a report came from, by the feed id its tags carry ('news', 'rss', the feed's id, its country ...) */
export function feedOf(tags: readonly string[] | null | undefined, byId: ReadonlyMap<string, NewsSource>): NewsSource | undefined {
  for (const tag of tags ?? []) {
    const feed = byId.get(tag)
    if (feed) return feed
  }
  return undefined
}

/**
 * The one country every report of a story comes from, when that country may stand for where the story is; else null:
 * a report with a pin, a sports, technology, science, space or culture story, a report in a world or foreign section, a
 * report from no news feed (GDELT's) or from an agency, international outlet, official source or aggregator, or feeds of
 * two countries
 */
export function outletsCountry(
  reports: readonly StoryReport[],
  byId: ReadonlyMap<string, NewsSource>,
  notHome: ReadonlySet<string>,
): string | null {
  if (reports.length < 2) return null
  const countries = new Set<string>()
  for (const report of reports) {
    if (report.pinned) return null
    if (report.category && ANY_COUNTRY_CATEGORIES.has(report.category)) return null
    if (inWorldSection(report.link)) return null
    const feed = feedOf(report.tags, byId)
    if (!feed || notHome.has(feed.id)) return null
    countries.add(feed.countryCode.toUpperCase())
  }
  if (countries.size !== 1) return null
  const [code] = countries
  return code && countryPin(code) && countryNameOf(code) ? code : null
}

export interface OutletsCountryStats {
  at: string
  /** Stories that turned verified in the window with no pin */
  looked: number
  /** ...of them pinned at their outlets' country this pass */
  pinned: number
  /** ...by country */
  countries: Record<string, number>
  /** The agencies', international outlets', official sources' and aggregators' feeds left out (config/feeds/not-home-outlets.json) */
  notHomeFeeds?: number
  /** The map catch-up's progress (map-catchup.ts), while it runs and after */
  catchUp?: unknown
  error?: string
}

/** One pass: the stories that turned verified in the last 3 hours with no pin, each at its outlets' country where it has one */
export async function runOutletsCountryPass(now = new Date()): Promise<OutletsCountryStats> {
  const stats: OutletsCountryStats = { at: now.toISOString(), looked: 0, pinned: 0, countries: {} }
  if (await redis.set(LOCK_KEY, '1', 'EX', 240, 'NX') !== 'OK') return stats
  try {
    // without the list of agencies and international outlets nothing is pinned: their stories are often another country's
    const notHome = loadNotHomeOutlets()
    if (!notHome) {
      stats.error = `no list of agencies and international outlets (${notHomeFilePath()})`
      logger.warn(stats, 'Outlets\' country: the list of agencies and international outlets is missing; nothing pinned')
      return stats
    }
    stats.notHomeFeeds = notHome.size
    const since = new Date(now.getTime() - OUTLETS_COUNTRY_WINDOW_MS)
    const found = await db.raw(
      `SELECT id::text AS id, story_id::text AS story, title
         FROM signals
        WHERE status = 'verified'
          AND location IS NULL
          AND verified_at > ?
          AND created_at > ?
          AND story_id IS NOT NULL
        ORDER BY verified_at DESC
        LIMIT ${MAX_PER_PASS}`,
      // (created within three days before the window, which the status and created_at index finds, as the editor's)
      [since.toISOString(), new Date(since.getTime() - 3 * 86_400_000).toISOString()],
    )
    const rows = ((found as { rows?: Array<{ id: string; story: string; title: string }> })?.rows ?? [])
    stats.looked = rows.length
    if (rows.length === 0) return stats

    const stories = [...new Set(rows.map(r => r.story))]
    const members = await db.raw(
      `SELECT story_id::text AS story, tags, category::text AS category, (location IS NOT NULL) AS pinned,
              original_urls[1] AS link
         FROM signals
        WHERE story_id = ANY(?::uuid[])`,
      [stories],
    )
    const byStory = new Map<string, StoryReport[]>()
    for (const m of ((members as { rows?: Array<StoryReport & { story: string }> })?.rows ?? [])) {
      const list = byStory.get(m.story) ?? []
      list.push({ tags: m.tags, category: m.category, pinned: m.pinned === true, link: m.link ?? null })
      byStory.set(m.story, list)
    }

    const byId = new Map(NEWS_SOURCE_REGISTRY.map(feed => [feed.id, feed]))
    const recent: string[] = []
    // (each pin marked as this pass's once signals.pin_source is there; unmarked, as before, until then)
    const marked = await ensurePinSourceColumn()
    for (const row of rows) {
      const code = outletsCountry(byStory.get(row.story) ?? [], byId, notHome)
      if (!code) continue
      const point = countryPin(code)!
      const name = countryNameOf(code)!
      // only while it still has no pin (the editor may have placed it since)
      const result = await db.raw(
        marked
          ? 'UPDATE signals SET location = ST_MakePoint(?, ?), location_name = ?, country_code = ?, pin_source = ? WHERE id = ?::uuid AND location IS NULL'
          : 'UPDATE signals SET location = ST_MakePoint(?, ?), location_name = ?, country_code = ? WHERE id = ?::uuid AND location IS NULL',
        marked ? [point.lng, point.lat, name, code, PIN_SOURCE.outletsCountry, row.id] : [point.lng, point.lat, name, code, row.id],
      )
      if (Number((result as { rowCount?: number } | undefined)?.rowCount ?? 0) === 0) continue
      stats.pinned++
      stats.countries[code] = (stats.countries[code] ?? 0) + 1
      reindexLater([row.id])
      recent.push(JSON.stringify({ id: row.id, cc: code, t: row.title.slice(0, 120), at: stats.at }))
    }

    if (recent.length > 0) {
      await redis.rpush(RECENT_KEY, ...recent)
      await redis.ltrim(RECENT_KEY, -RECENT_KEPT, -1)
      await redis.expire(RECENT_KEY, 14 * 86_400)
      const day = outletsCountryDayKey(now)
      await redis.incrby(day, stats.pinned)
      await redis.expire(day, 40 * 86_400)
    }
  } catch (err) {
    stats.error = err instanceof Error ? err.message : String(err)
    logger.warn({ err }, 'Outlets\' country: pass failed (non-fatal)')
  } finally {
    await redis.del(LOCK_KEY).catch(() => undefined)
    // the map catch-up's progress rides along, so the status file shows it (map-catchup.ts; its key, not its module: no loop)
    try {
      const catchUp = await redis.get('map-catchup:progress')
      if (catchUp) stats.catchUp = JSON.parse(catchUp)
    } catch { /* not there, or not readable: left out */ }
    await redis.set(STATS_KEY, JSON.stringify(stats), 'EX', 7 * 86_400).catch(() => undefined)
  }
  return stats
}

/** Every 5 minutes, the first pass three minutes after the start */
export function startOutletsCountry(): void {
  const run = () => {
    runOutletsCountryPass()
      .then(stats => { if (stats.pinned > 0) logger.info(stats, 'Outlets\' country: %d stories pinned at their outlets\' country', stats.pinned) })
      .catch(err => logger.warn({ err }, 'Outlets\' country pass failed (non-fatal)'))
  }
  setTimeout(run, 3 * 60_000)
  setInterval(run, OUTLETS_COUNTRY_INTERVAL_MS)
}
