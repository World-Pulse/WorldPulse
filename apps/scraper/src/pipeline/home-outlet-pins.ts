/**
 * The home outlet's country (Dec 24, 2026). Devon, 2:28 PM ET, on stories that only one outlet carried: they're never
 * pinned, "Ok to fix here"; 2:29 PM: "Yes take 3 here and fix #3 here" (the stats chat; the map chat works on the
 * outlets' country's misses and the place-finder's gaps). The numbers: claude/no-country-dec24.md.
 *
 * The outlets' country (outlets-country.ts) draws a verified story with no pin at its outlets' country when two or
 * more of that country's own outlets tell it. A story that one outlet told stays pending and never gets there, and
 * those are most of what has no country: in the week of Dec 17 to 23, 235,102 of 672,623 stories (35%) had none,
 * 197,852 of them from an outlet that writes for its own country. Most name no place because their readers know
 * where they are ("415 diputados federales", Egypt's supply minister, Ukraine's NABU).
 *
 * So every 5 minutes, a pending story with no pin, 15 to 60 minutes old, gets its outlet's country when every
 * report of it is one outlet's article (a row with a second outlet's web address added is left to the outlets'
 * country, which reads every address since the Sources chat's d792cb93) and comes from that one country's own outlets (not an agency, an international outlet, an official
 * source or an aggregator: config/feeds/not-home-outlets.json) and each of those outlets mostly writes about home:
 * of its stories placed from their own words over the last two days (20 at least), 60% or more in its country.
 * Left out, as the outlets' country leaves them: sports, technology, science, space and culture, and links in a world
 * or foreign section. Left out here too: lifestyle, entertainment, health, tech and other soft sections, and
 * horoscopes, recipes and quizzes by their titles. Drawn as the country, at its capital's point under the country's
 * own name (geo.ts countryPin), never as a town; marked signals.pin_source = 'home-outlet', so these pins can be
 * counted and undone apart from the others.
 *
 * Read by hand first (Dec 24, 100 stories the rule would have pinned from 15:56 to 19:16 UTC, before the last
 * section filters): 83 were their outlet's home news, 5 another country's (Putin at the G20 in a Ukrainian paper,
 * Danish winter habits, US cancer patients against Bayer in a Brazilian one) and 12 about no country (health tips,
 * a wine bottle's dimple, the year's films). The sections added after (digital, por-las-redes, kultura, other, a world
 * word anywhere in a section's name) leave out 6 of the 17 and none of the 83.
 */

import { db } from '../lib/postgres'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'
import { NEWS_SOURCE_REGISTRY, type NewsSource } from '../sources/news-rss'
import { countryPin } from './geo'
import { countryNameOf } from './world-countries'
import { reindexLater } from './reindex'
import { ensurePinSourceColumn, PIN_SOURCE } from './pin-source'
import { ANY_COUNTRY_CATEGORIES, feedOf, inWorldSection, loadNotHomeOutlets, type StoryReport } from './outlets-country'

export const HOME_OUTLET_INTERVAL_MS = 5 * 60_000
/** A story waits this long first (the place-finder, the editor and the outlet matching come first) */
export const HOME_OUTLET_MIN_AGE_MS = 15 * 60_000
/** ...and is looked at until it is this old */
export const HOME_OUTLET_MAX_AGE_MS = 60 * 60_000
/** Stories a pass reads at most (about 1,000 an hour come in pending with no pin, Dec 24) */
const MAX_PER_PASS = 2_000
/** Of an outlet's stories placed from their own words, at least this share in its home country */
export const MIN_HOME_SHARE = 0.6
/** ...out of at least this many */
export const MIN_PLACED = 20
/** The days those shares are counted over, and how often they are counted again */
export const SHARE_DAYS = 2
export const SHARES_EVERY_MS = 12 * 3_600_000

const LOCK_KEY = 'pins:home-outlet:lock'
const SHARES_KEY = 'pins:home-outlet:shares'
const STATS_KEY = 'pins:home-outlet:last'
const RECENT_KEY = 'pins:home-outlet:recent'
const RECENT_KEPT = 300
export const homeOutletDayKey = (now = new Date()) => `pins:home-outlet:day:${now.toISOString().slice(0, 10)}`

/** A world or foreign word starting a section's name anywhere in the path (/worldfun/, /around-the-world/, /mundo-hoy/) */
export const WORLD_WORD = /(?:^|[/-])(?:world\w*|mundo|monde|welt|svet|swiat|dunya|zarubezh\w*|zagranic\w*)(?:[-/.]|$)/i

/** Soft sections: lifestyle, entertainment, health, tech, sport, viral ... (a section of the path, not a word of a headline) */
export const SOFT_SECTION = new RegExp(
  '(?:^|/)(?:' + [
    'lifestyle', 'life-style', 'estilo', 'estilo-de-vida', 'vida', 'vida-y-estilo', 'gaya-hidup', 'living',
    'horoscopo', 'horoscope', 'horoscopes', 'horoskop', 'horoskope', 'zodiak', 'zodiac', 'astrologia', 'astrology',
    'recetas', 'receitas', 'recipes?', 'gastronomia', 'cocina', 'culinaria', 'kuliner', 'food',
    'quiz', 'quizzes', 'puzzles?', 'games?', 'juegos', 'sudoku', 'crossword', 'ristikot',
    'digital', 'tecnologia', 'technology', 'tech', 'tecno', 'teknologi', 'tekno', 'gadgets?',
    'deportes', 'esportes', 'sports?', 'spor', 'futbol', 'futebol', 'football',
    'entretenimiento', 'entretenimento', 'entertainment', 'famosos', 'celebrity', 'celebridades', 'showbiz', 'hiburan',
    'cultura', 'culture', 'kultur', 'kultura', 'tv', 'cinema', 'cine', 'musica', 'music',
    'otomotif', 'autos?', 'motor', 'viajes', 'turismo', 'travel', 'moda', 'fashion', 'beauty', 'belleza',
    'salud', 'saude', 'health', 'bem-estar', 'wellness', 'ciencia', 'science',
    'por-las-redes', 'virales?', 'curiosidades', 'insolito', 'bizarre', 'weird', 'offbeat', 'other',
  ].join('|') + ')(?:/|-|$)', 'i')

/** Titles that are no country's news whoever prints them */
export const SOFT_TITLE = /hor[óo]scopo|horoscope|horoskop|zodiac|zodiak|\bshio\b|ramalan|\breceta|\breceita|\brecipe|\bquiz\b|crossword|ristikko|sudoku|wordle|\bsignos?\b/i

/** One report of a story, as this pass reads it: the outlets' country's, with its title */
export interface HomeReport extends StoryReport {
  title?: string | null
  /** Its web addresses: a second outlet's article is added to the first report's row (correlate.ts, second-outlet.ts) */
  urls?: number | string | null
}

/** An outlet feed's stories placed from their own words over SHARE_DAYS: [in its home country, placed in all] */
export type HomeShares = Record<string, [number, number]>

export type HomeSkip = 'pinned' | 'more-outlets' | 'category' | 'world-section' | 'soft' | 'no-feed' | 'not-home' | 'no-share' | 'share'
  | 'countries' | 'no-point'

/** The path of a link, or '' */
function pathOf(link: string | null | undefined): string {
  if (!link) return ''
  try {
    return new URL(link).pathname
  } catch {
    return ''
  }
}

/** Whether a link sits in a world or foreign section, by the outlets' country's rule or a world word starting a section */
export function inWorldPath(link: string | null | undefined): boolean {
  return inWorldSection(link) || WORLD_WORD.test(pathOf(link))
}

/** Whether a link sits in a soft section, or a title is a horoscope, a recipe or a quiz */
export function softStory(link: string | null | undefined, title: string | null | undefined): boolean {
  return SOFT_SECTION.test(pathOf(link)) || SOFT_TITLE.test(title ?? '')
}

/** Each feed's shares from the counts by tag and country (the tags carry the feed's id) */
export function sharesFromCounts(
  rows: ReadonlyArray<{ tag: string; cc: string | null; n: number | string }>,
  byId: ReadonlyMap<string, NewsSource>,
): HomeShares {
  const out: HomeShares = {}
  for (const row of rows) {
    const feed = byId.get(row.tag)
    if (!feed || !row.cc) continue
    const entry = out[feed.id] ?? (out[feed.id] = [0, 0])
    const n = Number(row.n) || 0
    entry[1] += n
    if (row.cc.toUpperCase() === feed.countryCode.toUpperCase()) entry[0] += n
  }
  return out
}

/**
 * The country a story with no pin gets from its home outlets, or why not: every report from one country's own
 * outlets, none pinned, none in a category of news from anywhere, a world section or a soft one, and each outlet
 * writing mostly about home.
 */
export function homeOutletCountry(
  reports: readonly HomeReport[],
  byId: ReadonlyMap<string, NewsSource>,
  notHome: ReadonlySet<string>,
  shares: HomeShares,
): { code: string } | { skip: HomeSkip } {
  if (reports.length === 0) return { skip: 'no-feed' }
  const countries = new Set<string>()
  for (const report of reports) {
    if (report.pinned) return { skip: 'pinned' }
    // a row with two outlets' web addresses is the outlets' country's to judge, once verified: only its first outlet is in the tags
    if (Number(report.urls ?? 1) > 1) return { skip: 'more-outlets' }
    if (report.category && ANY_COUNTRY_CATEGORIES.has(report.category)) return { skip: 'category' }
    if (inWorldPath(report.link)) return { skip: 'world-section' }
    if (softStory(report.link, report.title)) return { skip: 'soft' }
    const feed = feedOf(report.tags, byId)
    if (!feed) return { skip: 'no-feed' }
    if (notHome.has(feed.id)) return { skip: 'not-home' }
    const share = shares[feed.id]
    if (!share || share[1] < MIN_PLACED) return { skip: 'no-share' }
    if (share[0] / share[1] < MIN_HOME_SHARE) return { skip: 'share' }
    countries.add(feed.countryCode.toUpperCase())
  }
  if (countries.size !== 1) return { skip: 'countries' }
  const [code] = countries
  return code && countryPin(code) && countryNameOf(code) ? { code } : { skip: 'no-point' }
}

export interface HomeOutletStats {
  at: string
  /** Pending stories 15 to 60 minutes old with no pin */
  looked: number
  /** ...of them pinned at their home outlet's country this pass */
  pinned: number
  /** ...by country */
  countries: Record<string, number>
  /** ...and why the others weren't */
  skipped: Partial<Record<HomeSkip, number>>
  /** Feeds with a share counted, and when it was counted */
  shares?: { feeds: number; at: string }
  error?: string
}

/** The shares as kept, counted again when they are older than SHARES_EVERY_MS (null when there are none yet) */
async function homeShares(now: Date, byId: ReadonlyMap<string, NewsSource>, marked: boolean): Promise<{ feeds: HomeShares; at: string } | null> {
  let kept: { feeds: HomeShares; at: string } | null = null
  try {
    const raw = await redis.get(SHARES_KEY)
    if (raw) kept = JSON.parse(raw) as { feeds: HomeShares; at: string }
  } catch { kept = null }
  if (kept && now.getTime() - Date.parse(kept.at) < SHARES_EVERY_MS) return kept
  try {
    const since = new Date(now.getTime() - SHARE_DAYS * 86_400_000).toISOString()
    // placed from their own words only: not the outlets' country's pins, nor this pass's, nor the catch-ups'
    const counted: unknown = await db.transaction(async (trx): Promise<unknown> => {
      await trx.raw(`SET LOCAL statement_timeout = '60s'`)
      return await trx.raw(
        `SELECT t.tag, s.country_code AS cc, count(*)::int AS n
           FROM signals s CROSS JOIN LATERAL unnest(s.tags) AS t(tag)
          WHERE s.status IN ('verified', 'pending')
            AND s.created_at > ?
            AND s.country_code IS NOT NULL${marked ? `
            AND s.pin_source IS NULL` : ''}
          GROUP BY 1, 2`,
        [since],
      )
    })
    const rows = ((counted as { rows?: Array<{ tag: string; cc: string; n: number }> })?.rows ?? [])
    const fresh = { feeds: sharesFromCounts(rows, byId), at: now.toISOString() }
    await redis.set(SHARES_KEY, JSON.stringify(fresh), 'EX', 3 * 86_400)
    return fresh
  } catch (err) {
    logger.warn({ err }, 'Home outlet\'s country: the outlets\' shares could not be counted (the kept ones stand)')
    return kept
  }
}

/** One pass: the pending stories 15 to 60 minutes old with no pin, each at its home outlets' country where it has one */
export async function runHomeOutletPass(now = new Date()): Promise<HomeOutletStats> {
  const stats: HomeOutletStats = { at: now.toISOString(), looked: 0, pinned: 0, countries: {}, skipped: {} }
  if (await redis.set(LOCK_KEY, '1', 'EX', 240, 'NX') !== 'OK') return stats
  try {
    const notHome = loadNotHomeOutlets()
    if (!notHome) {
      stats.error = 'no list of agencies and international outlets'
      logger.warn(stats, 'Home outlet\'s country: the list of agencies and international outlets is missing; nothing pinned')
      return stats
    }
    const byId = new Map(NEWS_SOURCE_REGISTRY.map(feed => [feed.id, feed]))
    const marked = await ensurePinSourceColumn()
    const shares = await homeShares(now, byId, marked)
    if (!shares) {
      stats.error = 'no outlet shares yet'
      return stats
    }
    stats.shares = { feeds: Object.keys(shares.feeds).length, at: shares.at }

    const found = await db.raw(
      `SELECT id::text AS id, story_id::text AS story, title, tags, category::text AS category,
              original_urls[1] AS link, coalesce(cardinality(original_urls), 0) AS urls
         FROM signals
        WHERE status = 'pending'
          AND location IS NULL
          AND created_at > ?
          AND created_at <= ?
        ORDER BY created_at DESC
        LIMIT ${MAX_PER_PASS}`,
      [new Date(now.getTime() - HOME_OUTLET_MAX_AGE_MS).toISOString(), new Date(now.getTime() - HOME_OUTLET_MIN_AGE_MS).toISOString()],
    )
    const rows = ((found as { rows?: Array<HomeReport & { id: string; story: string | null }> })?.rows ?? [])
    stats.looked = rows.length
    if (rows.length === 0) return stats

    // a joined story's other reports count too: every one must be the same country's own outlet's
    const stories = [...new Set(rows.map(r => r.story).filter((s): s is string => !!s))]
    const byStory = new Map<string, HomeReport[]>()
    if (stories.length > 0) {
      const members = await db.raw(
        `SELECT story_id::text AS story, title, tags, category::text AS category, (location IS NOT NULL) AS pinned,
                original_urls[1] AS link, coalesce(cardinality(original_urls), 0) AS urls
           FROM signals
          WHERE story_id = ANY(?::uuid[])`,
        [stories],
      )
      for (const m of ((members as { rows?: Array<HomeReport & { story: string }> })?.rows ?? [])) {
        const list = byStory.get(m.story) ?? []
        list.push({ tags: m.tags, category: m.category, pinned: m.pinned === true, link: m.link ?? null, title: m.title ?? null, urls: m.urls })
        byStory.set(m.story, list)
      }
    }

    const recent: string[] = []
    for (const row of rows) {
      const own: HomeReport = { tags: row.tags, category: row.category, pinned: false, link: row.link ?? null, title: row.title ?? null, urls: row.urls }
      const reports = row.story ? byStory.get(row.story) ?? [own] : [own]
      const got = homeOutletCountry(reports, byId, notHome, shares.feeds)
      if ('skip' in got) {
        stats.skipped[got.skip] = (stats.skipped[got.skip] ?? 0) + 1
        continue
      }
      const point = countryPin(got.code)!
      const name = countryNameOf(got.code)!
      // only while it still has no pin (the editor or the place-finder may have placed it since)
      const result = await db.raw(
        marked
          ? 'UPDATE signals SET location = ST_MakePoint(?, ?), location_name = ?, country_code = ?, pin_source = ? WHERE id = ?::uuid AND location IS NULL'
          : 'UPDATE signals SET location = ST_MakePoint(?, ?), location_name = ?, country_code = ? WHERE id = ?::uuid AND location IS NULL',
        marked ? [point.lng, point.lat, name, got.code, PIN_SOURCE.homeOutlet, row.id] : [point.lng, point.lat, name, got.code, row.id],
      )
      if (Number((result as { rowCount?: number } | undefined)?.rowCount ?? 0) === 0) continue
      stats.pinned++
      stats.countries[got.code] = (stats.countries[got.code] ?? 0) + 1
      reindexLater([row.id])
      recent.push(JSON.stringify({ id: row.id, cc: got.code, t: String(row.title ?? '').slice(0, 120), at: stats.at }))
    }

    if (recent.length > 0) {
      await redis.rpush(RECENT_KEY, ...recent)
      await redis.ltrim(RECENT_KEY, -RECENT_KEPT, -1)
      await redis.expire(RECENT_KEY, 14 * 86_400)
      const day = homeOutletDayKey(now)
      await redis.incrby(day, stats.pinned)
      await redis.expire(day, 40 * 86_400)
    }
  } catch (err) {
    stats.error = err instanceof Error ? err.message : String(err)
    logger.warn({ err }, 'Home outlet\'s country: pass failed (non-fatal)')
  } finally {
    await redis.del(LOCK_KEY).catch(() => undefined)
    await redis.set(STATS_KEY, JSON.stringify(stats), 'EX', 7 * 86_400).catch(() => undefined)
  }
  return stats
}

/** Every 5 minutes, the first pass 7½ minutes after the start (2½ minutes off the outlets' country's passes) */
export function startHomeOutletPins(): void {
  const run = () => {
    runHomeOutletPass()
      .then(stats => { if (stats.pinned > 0) logger.info(stats, 'Home outlet\'s country: %d stories pinned', stats.pinned) })
      .catch(err => logger.warn({ err }, 'Home outlet\'s country pass failed (non-fatal)'))
  }
  setTimeout(() => {
    run()
    setInterval(run, HOME_OUTLET_INTERVAL_MS)
  }, 7 * 60_000 + 30_000)
}
