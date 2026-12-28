/**
 * WorldPulse Global News RSS Adapter
 *
 * Ingests about 515 international news RSS feeds and creates WorldPulse signals from
 * breaking/world news items. Provides editorial-sourced signal coverage to
 * complement the OSINT/sensor feeds already in the pipeline.
 *
 * Tier 1 — Wire services & flagship broadcasters:
 *   BBC World, NPR, Deutsche Welle, UN News, UPI, ANSA, Yonhap, NYT, WSJ, PBS
 *   (Reuters and AP closed their public RSS feeds, so they aren't polled)
 * Tier 2 — Strong independent international outlets:
 *   Al Jazeera, The Guardian, France24, Euronews, Japan Times, Straits Times,
 *   The Hindu, SCMP, VOA, Kyiv Independent, Middle East Eye, Haaretz,
 *   Times of India, Sydney Morning Herald, DW Africa, The East African
 * Tier 2b — Regional & emerging-market outlets:
 *   Le Monde, Der Spiegel Intl, El País (EN), Daily Maverick,
 *   Nikkei Asia, Arab News, AllAfrica, Folha de S.Paulo, The Conversation,
 *   EURACTIV, Moscow Times, Taipei Times, Dawn Pakistan, Premium Times Nigeria,
 *   Bangkok Post, Al-Monitor, EUobserver, Africanews, RFE/RL,
 *   Asia Times, Channel NewsAsia
 * Tier 3 — State-controlled media (lower reliability, flagged):
 *   TASS (EN), CGTN, Anadolu Agency, Antara
 * Tier 4 — Financial intelligence:
 *   Bloomberg Markets, FT, MarketWatch, CoinDesk,
 *   The Block, ECB, Federal Reserve
 * Tier 4b — Premium finance (expanded):
 *   Barron's, CNBC Markets, CNN Business, TheStreet, Investing.com,
 *   WSJ Markets, Forbes Business
 * Tier 5 — Expanded regional & specialist coverage (50 new feeds, cycle 10):
 *   Africa: Nation Africa (KE), The Punch (NG), BusinessDay (NG),
 *     The Africa Report, Ahram Online (EG), Mail & Guardian (ZA),
 *     Vanguard (NG), Daily Trust (NG), The Reporter Ethiopia,
 *     Graphic Online (GH)
 *   SE Asia business: NST Malaysia, Philippine Daily Inquirer, VnExpress Intl,
 *     Myanmar Now
 *   LatAm investigative: Agência Pública (BR), CIPER Chile, La Silla Vacía (CO)
 *   Pacific: RNZ Pacific, Islands Business (FJ), ABC Pacific, RNZ National
 *   Climate/energy: Carbon Brief, Climate Home News, Renewable Energy World,
 *     OilPrice.com, Solar Power World, pv magazine, IEA News
 *   Science: Nature News, New Scientist, Phys.org, ScienceDaily,
 *     MIT Technology Review
 *   Defense/security: War on the Rocks, Bellingcat, Lawfare, Breaking Defense,
 *     Just Security
 *   Other: Balkan Insight, OCCRP, The Irrawaddy, The Diplomat, Eurasia Review,
 *     The Arab Weekly, Georgia Today
 *
 * Reliability scores reflect editorial independence, fact-check track records,
 * and MBFC/NewsGuard ratings. State-controlled outlets (Xinhua, TASS) are
 * tagged "state-media" and assigned lower reliability.
 *
 * Polling: staggered 30-min intervals (sources polled sequentially, 5 s apart).
 * A feed that fails 3 polls in a row is paused for 6 hours at a time (sites
 * that block us, or move their feed, aren't asked again every 30 minutes).
 * Dedup: Redis key with 24-hour TTL per article URL
 *
 * Feeds checked October 2026: 20 dead ones moved to their new addresses, and 20
 * that no longer exist were removed (Reuters and AP among them).
 *
 * Checked again Oct 14, 2026, every feed fetched from outside the server: 14
 * answered every request with a bot check or an error (403: EURACTIV, TheStreet,
 * Barron's, Nation Africa, Ahram Online, IEA, Lawfare, The Arab Weekly, Maritime
 * Global Security, Port Technology, IISS; 503: Naval News; 500: Georgia Today;
 * a broken certificate: Islands Business) and 6 still answered but had gone
 * quiet, so nothing new ever came from them (Xinhua's feed stopped in 2018,
 * CNN's two in 2018 and 2023, WHO's in March 2026, Nature's serves a web page,
 * and NHK's was Japanese and two months old). All 20 were removed; WSJ Markets
 * moved to Dow Jones' new feed address; 37 tested replacements were added at the
 * end of the registry. Failing feeds show in /ops-status.json (pipeline.sources.
 * news_feeds), and a feed that only lists old stories logs "News feed items
 * skipped as old".
 *
 * Oct 17, 2026: four feeds that had failed every poll from our server since
 * they were added were removed (Anadolu, The New Arab, The Thaiger, and
 * ReliefWeb's updates feed, whose firewall answers our server with a browser
 * check; ReliefWeb's disasters keep coming through reliefweb.ts). They answer
 * from elsewhere, so the block is on our server's side of the internet. Each
 * failing feed now records why its newest poll failed, as a fixed phrase
 * (feedFailureWhy), so /ops-status.json and HQ say why it fails.
 *
 * Oct 20, 2026 (plan R2): 10 more, each answering the server's own request
 * with fresh items that day: six first-hand official sources (the UN's
 * meeting record, the European Commission, the UK foreign ministry, the Bank
 * of England, the International Criminal Court, the Red Cross) and four
 * outlets for regions with none or few (Sudan and South Sudan, Mali and the
 * Sahel, Central Asia, Central America). Several of them allow only personal
 * or non-commercial use of their pages: like every feed here, only the
 * headline, at most 600 characters of the feed's own text and the link are
 * kept, and readers are sent to the original. Later that day 9 more (R2b):
 * Radio Dabanga (Sudan), JAMnews (South Caucasus), Post-Courier (Papua New
 * Guinea), Vanuatu Daily Post, Security Council Report, EconomyNext (Sri
 * Lanka), Amu TV (Afghanistan), The Haitian Times and Shafaq News (Iraq).
 */

import https from 'node:https'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import http  from 'node:http'
import zlib  from 'node:zlib'
import { promisify } from 'node:util'
import type { Knex }     from 'knex'
import type Redis        from 'ioredis'
import type { Producer } from 'kafkajs'
import { logger as rootLogger } from '../lib/logger'
import type { Category, SignalSeverity } from '@worldpulse/types'
import { insertAndCorrelate, insertTimings } from '../pipeline/insert-signal'
import { matchTimings, matchLooks, recentWords, recentPieces, recentTitles, setThinPlaces } from '../pipeline/correlate'
import { noteCoverage, COVERAGE_KEY } from './coverage'
import { createFeedFile, feedFilePath } from './feed-file'
import { readFeedDate, feedTimeZone, type FeedDateOptions } from './feed-dates'
// Feed items published more than 3 days ago aren't news
import { MAX_ITEM_AGE_MS, isStaleItem } from '../pipeline/freshness'
// Feeds send "&#x27;" and "&amp;" in titles and summaries
import { decodeEntities, cleanSummary, repeatsTitle, feedText, clipText } from '../pipeline/text'
import { placeFromText, splitPlaces, withHomeNames, mentionedCountries, homePlaceFromText, findGazetteerPlace, namedCountryHomePlace, homeTwinPlace, placeInCountry, withoutEnvoyCountries, withoutNonPlaceNames, withoutSiteSuffix } from '../pipeline/geo'
import { bengaliFiledPlace, hindiFiledPlace, regionalFiledPlace } from '../pipeline/hindi-places'
import { withLocalNames } from '../pipeline/local-names'
import { namesInTitle } from '../pipeline/world-names'
import { cjkPlaces } from '../pipeline/cjk-places'
import { rateSeverity } from '../pipeline/severity'
import { categorizeText } from '../pipeline/categories'
import { gdacsAlertLevel, gdacsSeverity, gdacsTags, tidyGdacsTitle } from './gdacs'
import { parsePlainSitemap, parseListPage, pageHeadline, pageLinkDate, articleTime, hostTurn, PAGES_PER_READ, pagesLeftToday, notePageRead } from './page-headlines'
import {
  FAST_LANE_ON, FAST_LANE_KEY, FAST_LANE_OFF_KEY, FAST_LANE_TICK_MS, FAST_LANE_REFRESH_MS, FAST_LANE_STATS_KEEP_S,
  FAST_LANE_CHOICE_SIZE, fastLanePace, FAST_LANE_RETRY_MS, FAST_LANE_CHOICE_VERSION, FAST_LANE_LOAD_LIMIT, serverBusy,
  fastLaneStatsKey, pickHotFeeds, loadFirstReports, pickFastReads, VALIDATORS_KEY, validatorHeaders, validatorsToKeep,
  parseValidators, lagBucket, emptyLane, pickupStatsKey, pickupFields, hourKey, PICKUP_KEEP_S, withPins, fastLaneMax,
  type HotFeeds, type ReadLane, type LaneCounts,
} from './fast-lane'
export { MAX_ITEM_AGE_MS, isStaleItem, decodeEntities }

const log = rootLogger.child({ module: 'news-rss-source' })

// Longer than MAX_ITEM_AGE_MS, so an item is never processed twice while it's
// young enough to be news. With 24 hours, an item still in its feed a day later
// could come back as a new signal (the title check in insert-signal.ts only
// looks back 6 hours).
const DEDUP_TTL_S   = 4 * 24 * 3_600      // 4 days
const POLL_INTERVAL = 30 * 60_000         // 30 minutes between full cycles
const SOURCE_DELAY  = 5_000               // 5 s stagger between sources, while the list is small
const SOURCE_DELAY_MIN = 1_000            // never closer than 1 s
/** The cycle's pauses take at most this share of POLL_INTERVAL */
const CYCLE_SHARE = 0.75

/**
 * The pause between two feeds (Oct 20, 2026, growing to 300 feeds): 5 s while
 * the list is small, shorter as it grows, so that a whole cycle still fits in
 * its 30 minutes. At 5 s each, 300 feeds' pauses alone took 25 minutes, and
 * with the fetching and storing a cycle ran past the next one's start.
 */
export function sourceDelay(sources: number): number {
  if (sources <= 0) return SOURCE_DELAY
  return Math.max(SOURCE_DELAY_MIN, Math.min(SOURCE_DELAY, Math.floor((POLL_INTERVAL * CYCLE_SHARE) / sources)))
}

/** A whole poll cycle should end in this, a little under its 30 minutes, so the next one starts on time */
export const CYCLE_BUDGET = Math.round(POLL_INTERVAL * 0.9)
/** The shortest pause between two feeds (each is on its own host) */
export const SOURCE_PAUSE_MIN = 250

/**
 * The pause before the next feed (Oct 20, 2026, 405 feeds): what is left of the
 * cycle's budget, shared by the feeds still to read, less the time reading one
 * takes (the average so far), between SOURCE_PAUSE_MIN and SOURCE_DELAY. The
 * reader reads READ_AT_ONCE feeds a round, so it passes rounds and a round's time.
 * Reading a feed takes about 3 seconds as well, so the fixed pause
 * (sourceDelay(405) = 3.3 s) made a pass take 44 minutes, longer than its 30:
 * every other start was skipped and each feed was read once an hour (the
 * 7:05 PM audit: the reader reached the 389th feed 42 minutes after it started).
 */
export function cyclePause(feedsLeft: number, msLeft: number, avgReadMs: number): number {
  if (feedsLeft <= 0) return 0
  const share = msLeft / feedsLeft - Math.max(0, Number.isFinite(avgReadMs) ? avgReadMs : 0)
  if (!Number.isFinite(share)) return SOURCE_PAUSE_MIN
  return Math.max(SOURCE_PAUSE_MIN, Math.min(SOURCE_DELAY, Math.floor(share)))
}

/**
 * Feeds read at once (Oct 20, 2026, 475 feeds). Reading one takes about 3
 * seconds, so one after another the reads alone took 25 of the cycle's 30
 * minutes, with no room for slow answers or more feeds. Two at a time (each
 * feed is on its own host) a round takes about as long as its slower read, and
 * a pass has room to grow well past 500. The geocoder books its own slots
 * (throttleNominatim), so two readers never ask it at once.
 *
 * Six at a time (Nov 19, 2026, 1,004 feeds): a pass took 4 to 6 hours, not 30
 * minutes. The live reports showed the reader 100 to 160 feeds further on each
 * hour (it reached the 261st an hour after the 8:06 deploy), so every feed
 * added that day, from the 899th on, went unread: a round waits for the slower
 * of its feeds, and a feed that is slow to answer (up to its 20-second limit)
 * held the next one back. Each feed is on its own host, and the geocoder keeps
 * its own pace however many feeds are read.
 */
export const READ_AT_ONCE = 6

/** The cycle's rounds from startAt: [first, end) index ranges of READ_AT_ONCE feeds (the last may be shorter) */
export function readRounds(total: number, startAt: number, size = READ_AT_ONCE): Array<[number, number]> {
  const step = Math.max(1, Math.floor(size))
  const rounds: Array<[number, number]> = []
  for (let i = Math.max(0, startAt); i < total; i += step) rounds.push([i, Math.min(total, i + step)])
  return rounds
}

/**
 * One poll cycle at a time (Oct 20, 2026): the timer starts a cycle every 30
 * minutes, and one that hadn't finished ran on beside the next, so each feed
 * was asked twice as often. A cycle that is still running when the timer
 * fires lets that start go by. Returns the function the timer calls.
 */
export function oneCycleAtATime(run: () => Promise<void>, onSkip?: () => void): () => Promise<void> {
  let running = false
  return async () => {
    if (running) { onSkip?.(); return }
    running = true
    try { await run() } finally { running = false }
  }
}
/** Where an interrupted cycle stands, kept across restarts (every deploy restarts the scraper) */
const CYCLE_KEY = 'news-rss:cycle'
/**
 * A saved place older than this starts a fresh cycle instead. An hour until Nov 19, 2026: a pass took longer than
 * that, so every deploy sent the reader back to the top, and on a day of four deploys it never got past the 900th
 * feed. Half a day now: a pass carries on to the end of the list across deploys.
 */
export const CYCLE_RESUME_MS = 12 * 3_600_000

export interface CyclePlace { startedAt: number; nextId: string }

/** When each feed was last read: a hash of feed id → time (Nov 20, 2026; neverRead) */
const READ_KEY = 'news-rss:read'

/**
 * How often each feed posts (Dec 24, 2026; Devon, 2:13 PM: "Proceed", after the collector speed tests,
 * claude/collector-speed-tests-dec24.md): a hash of feed id → items a day, from the dates in its last full answer.
 * 506 of 1,779 dated feeds posted under 4 a day (0.6% of the items) and were read every pass all the same; they are
 * read every SLOW_FEED_GAP_MS now (slowFeedDue), which shortens a pass by about a tenth.
 */
export const PACE_KEY = 'news-rss:pace'
export const SLOW_FEED_PER_DAY = 4
export const SLOW_FEED_GAP_MS = 2 * 3_600_000

/**
 * A feed's items a day from its items' dates: those of the last 24 hours, or, when every item is newer than that
 * (a short list), the items over the time they span (at least an hour). Null with fewer than two dated items.
 */
export function feedPace(pubDates: ReadonlyArray<string | undefined>, now: number = Date.now()): number | null {
  const ts = pubDates.map(d => (d ? Date.parse(d) : NaN)).filter(t => Number.isFinite(t) && t <= now + 3_600_000)
  if (ts.length < 2) return null
  const day = ts.filter(t => now - t <= 86_400_000).length
  if (day < ts.length) return day
  const spanDays = Math.max((now - Math.min(...ts)) / 86_400_000, 1 / 24)
  return Math.round((ts.length / spanDays) * 10) / 10
}

/**
 * Continuous reading (Dec 24, 2026): `readers` loops, each taking the next item as soon as its own is done, until the
 * queue is empty or stop() says so. A round of readers no longer waits for its slowest item.
 */
export async function readContinuously<T>(queue: readonly T[], readers: number, work: (item: T, index: number) => Promise<void>,
  stop: () => boolean = () => false): Promise<void> {
  let next = 0
  const loop = async (): Promise<void> => {
    while (!stop() && next < queue.length) {
      const k = next++
      await work(queue[k]!, k)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.floor(readers)) }, loop))
}

/** Whether the cycle reads a feed now: always, unless it posts under SLOW_FEED_PER_DAY and was read within SLOW_FEED_GAP_MS */
export function slowFeedDue(pace: number | null | undefined, lastRead: string | null | undefined, now: number = Date.now()): boolean {
  if (pace === null || pace === undefined || !Number.isFinite(pace) || pace >= SLOW_FEED_PER_DAY) return true
  const at = lastRead ? Date.parse(lastRead) : NaN
  return !Number.isFinite(at) || now - at >= SLOW_FEED_GAP_MS
}

/**
 * Feeds asked to be read out of turn (Dec 6, 2026): a Redis sorted set of feed ids, each scored with the time it
 * was last asked. A full cycle reads every feed once in 30 minutes, so a new article waits about 15 minutes on
 * average before the reader sees it. Anything that learns a feed has a new article (one of its site's articles
 * seen elsewhere before WorldPulse has it) can ask here, and the feed is read within READ_NEXT_EVERY_MS. Polite by design: at most READ_NEXT_MAX feeds a check, each feed at most once in
 * READ_NEXT_GAP_MS (READ_NEXT_QUIET_GAP_MS for a feed whose last out-of-turn reads found nothing), and not within
 * READ_NEXT_FRESH_MS of the cycle's own read. An ask the cycle has answered since (it read the feed after the ask)
 * or older than READ_NEXT_STALE_MS is dropped; one only waiting for its gap stays.
 */
export const READ_NEXT_KEY = 'news-rss:read-next'
/** Out-of-turn reads per hour: a hash per UTC hour (YYYYMMDDHH) with read, found, saved_min, covered, stale */
export const readNextStatsKey = (hour: string): string => `news-rss:read-next:h:${hour}`
export const READ_NEXT_EVERY_MS = 20_000
export const READ_NEXT_GAP_MS = 10 * 60_000
export const READ_NEXT_QUIET_GAP_MS = 60 * 60_000
export const READ_NEXT_FRESH_MS = 2 * 60_000
export const READ_NEXT_STALE_MS = 10 * 60_000
export const READ_NEXT_MAX = 2
/**
 * No out-of-turn read while the 5-minute load per processor is above this (8 on the server's 4). Dec 14, 2026
 * (Devon: "it's to much for the server"): 2 feeds a check, from 4, and none above 1.5 (6). Dec 18, 2026 (Devon:
 * "Yes"): up to 2 (8), since the load now sits above 6 most of the day and these reads are a few percent of the
 * cycle's. The fast lane keeps its own, lower limit (FAST_LANE_LOAD_LIMIT).
 */
export const READ_NEXT_LOAD_LIMIT = 2
/** A feed whose last this many out-of-turn reads found nothing is quiet: READ_NEXT_QUIET_GAP_MS between them */
export const READ_NEXT_QUIET_AFTER = 4
const READ_NEXT_KEEP_S = 10 * 24 * 3_600

export interface ReadNextPick {
  /** Read now, oldest ask first */
  read: string[]
  /** Answered by a later read, too old, or not a feed read out of turn: taken off the list */
  drop: string[]
  /** Of drop, answered by a read since the ask */
  covered: number
  /** Of drop, too old */
  stale: number
}

/**
 * Which asked feeds to read now (pure). cycleReadAt and ownReadAt: when the cycle and the out-of-turn reads last
 * read each feed (ms).
 */
export function pickReadNext(
  asked: ReadonlyArray<{ id: string; at: number }>,
  now: number,
  opts: {
    canRead: (id: string) => boolean
    cycleReadAt: ReadonlyMap<string, number>
    ownReadAt: ReadonlyMap<string, number>
    /** Feeds whose recent out-of-turn reads found nothing */
    quiet?: ReadonlySet<string>
    /** Feeds the cycle is reading right now: their asks wait */
    busy?: ReadonlySet<string>
    max?: number
  },
): ReadNextPick {
  const { canRead, cycleReadAt, ownReadAt, quiet = new Set<string>(), busy = new Set<string>(), max = READ_NEXT_MAX } = opts
  const out: ReadNextPick = { read: [], drop: [], covered: 0, stale: 0 }
  const seen = new Set<string>()
  for (const { id, at } of [...asked].sort((a, b) => a.at - b.at)) {
    if (seen.has(id)) continue
    seen.add(id)
    if (!canRead(id)) { out.drop.push(id); continue }
    if (!(now - at <= READ_NEXT_STALE_MS)) { out.drop.push(id); out.stale++; continue }
    const cycle = cycleReadAt.get(id)
    const own = ownReadAt.get(id)
    if ((cycle !== undefined && cycle >= at) || (own !== undefined && own >= at)) { out.drop.push(id); out.covered++; continue }
    if (out.read.length >= max || busy.has(id)) continue
    if (cycle !== undefined && now - cycle < READ_NEXT_FRESH_MS) continue
    if (own !== undefined && now - own < (quiet.has(id) ? READ_NEXT_QUIET_GAP_MS : READ_NEXT_GAP_MS)) continue
    out.read.push(id)
  }
  return out
}

/**
 * Minutes out-of-turn reads saved, measured (Dec 8, 2026). The articles a read found would otherwise have come in
 * when the cycle next read that feed, so each counts the time from the out-of-turn read to that cycle read, credited to
 * the hour of the out-of-turn read. It replaced a guess (a full POLL_INTERVAL after the cycle's last read), which gave
 * 0 whenever the cycle ran behind, the very time the gain is largest: on Dec 8 the articles asked about that the cycle
 * stored itself came a median 29 minutes after the ask, a quarter of them over 51.
 */
export interface OwedRead { at: number; found: number; hour: string }
/** Finds of a feed the cycle hasn't read again after this long are dropped uncounted */
export const OWED_KEEP_MS = 3 * 3_600_000
/** Minutes saved per hour (YYYYMMDDHH) by a feed's out-of-turn finds, for the cycle's read of it at cycleReadAt */
export function owedMinutes(owed: readonly OwedRead[], cycleReadAt: number): Map<string, number> {
  const out = new Map<string, number>()
  for (const o of owed) {
    if (!(o.found > 0) || !Number.isFinite(o.at) || cycleReadAt - o.at > OWED_KEEP_MS) continue
    out.set(o.hour, (out.get(o.hour) ?? 0) + o.found * Math.max(0, cycleReadAt - o.at) / 60_000)
  }
  for (const [hour, minutes] of out) out.set(hour, Math.round(minutes))
  return out
}

/** When each feed last brought a new report: a hash of feed id → time (Nov 22, 2026; /ops-status.json quiet feeds) */
const NEW_KEY = 'news-rss:new'

/**
 * The feeds a cycle reads before the others: those never read yet (Nov 20, 2026), by their place in the list. A feed
 * added to the list waited for the reader to reach it at the end of a pass, which took over three hours that morning
 * on the overloaded server: the 37 outlets that went live at 7:44 AM had no report by 9 AM. Read first, a new outlet's
 * stories come in within minutes of its deploy. While the record knows fewer than half the feeds (new, or lost with
 * Redis), every feed would look new: then none, except when it knows none at all, the list's `newest` feeds (new
 * outlets are added at its end), so the outlets added just before the record began are read first too.
 */
export function neverRead(ids: readonly string[], readAt: Readonly<Record<string, string>> | null | undefined, newest = 0): number[] {
  if (!readAt || typeof readAt !== 'object') return []
  const known = ids.filter(id => Object.hasOwn(readAt, id)).length
  if (known === 0) return ids.map((_, i) => i).slice(Math.max(0, ids.length - Math.max(0, Math.floor(newest))))
  if (known < ids.length / 2) return []
  return ids.flatMap((id, i) => (Object.hasOwn(readAt, id) ? [] : [i]))
}

/** The list's newest feeds read first while the record of reads is empty (neverRead): Nov 20, 2026's 46 and a few more */
export const NEWEST_FIRST = 50

/**
 * Where a poll cycle starts (Oct 20, 2026). Every deploy restarts the
 * scraper, and a cycle always started again at the top of the list, so on a
 * day of deploys every 5 to 10 minutes the reader never got past the first
 * 211 feeds: the 183 added that afternoon went unread for up to 100 minutes,
 * while the first feeds were read after every deploy. A cycle that a restart
 * interrupted now carries on from the feed it had reached, when it started
 * less than an hour ago and that feed is still listed.
 */
export function cycleStart(saved: CyclePlace | null | undefined, ids: string[], now: number): { index: number; startedAt: number } {
  if (saved && typeof saved.nextId === 'string' && Number.isFinite(saved.startedAt) && now - saved.startedAt < CYCLE_RESUME_MS) {
    const index = ids.indexOf(saved.nextId)
    if (index > 0) return { index, startedAt: saved.startedAt }
  }
  return { index: 0, startedAt: now }
}

const MAX_ITEMS     = 20                  // max signals per source per poll
const MAX_FEED_BYTES     = 5 * 1024 * 1024 // a feed bigger than this isn't a feed
const FAILS_BEFORE_PAUSE = 3               // failed polls in a row before a feed is paused
const PAUSE_S            = 6 * 3_600       // how long a failing feed is paused

// ─── SOURCE REGISTRY ─────────────────────────────────────────────────────────

export interface NewsSource {
  /** Unique ID — also used as Redis key prefix and watchdog ID */
  id:          string
  /** Human-readable outlet name */
  name:        string
  /** RSS/Atom feed URL */
  feedUrl:     string
  /** Primary WorldPulse category for items from this outlet */
  category:    Category
  /** MBFC/NewsGuard-informed bias label for transparency */
  biasLabel:   'left' | 'center-left' | 'center' | 'center-right' | 'right' | 'state-media' | 'unknown'
  /** Reliability 0.0–1.0 (0.9+ = top-tier; <0.6 = state-controlled) */
  reliability: number
  /** ISO 3166-1 alpha-2 country code for outlet's editorial home */
  countryCode: string
  /** Default signal coordinates (outlet HQ / primary coverage area) */
  defaultLat:  number
  defaultLng:  number
  /** Default human-readable location string */
  defaultLocation: string
  /** Extra tags appended to every signal from this source */
  extraTags:   string[]
  /** Language of the feed */
  language:    string
  /**
   * Set (Nov 5, 2026) when the feed's site turns every automated reader away
   * with a bot check: why, in a few words. A parked feed is tried once a day,
   * not every 30 minutes, its failed reads aren't counted as failing, and it is
   * read as usual again from the first time it answers (parkedFeedDue).
   */
  parked?:     string
  /**
   * Set (Nov 6, 2026) for a feed whose site-wide feed mixes in a section the
   * reader can't place: items whose link matches aren't read (skippedLink).
   * 15min's world section is in Lithuanian, whose foreign place names the
   * place-finder doesn't know, so its stories would be pinned in Vilnius.
   */
  skipLinks?:  RegExp
  /**
   * Set (Dec 5, 2026) for a sitemap that lists article addresses without
   * headlines (People's Daily's and Guangming's channels): each read takes the
   * newest few addresses not read yet and reads the headline, summary and
   * time from each article's page, in the background (readFromPages).
   */
  headlinesFromPages?: true
  /**
   * Set (Dec 7, 2026), with headlinesFromPages, for a site that publishes no
   * feed or sitemap, only its own latest-news page (China's ministries): its
   * feedUrl is that page, whose links under its own folder with a day in the
   * address are the articles (parseListPage); listLinks chooses them instead
   * where a site keeps its articles elsewhere.
   */
  listPage?: true
  listLinks?: RegExp
  /**
   * Set (Dec 24, 2026), with listPage and listLinks, for a front page whose story links carry no day the list reader can
   * see: those links are kept in the page's order, and each story's time comes from its own page (articleTime in
   * page-headlines.ts); a story page without one is passed over.
   */
  undatedLinks?: true
  /**
   * Set (Dec 24, 2026), with listPage, for a front page that writes each story's day out beside its link ("December 20,
   * 2026", "23 December 2026", "18 décembre 2026"); with dayFirst, "17/12/2026" read day first (printedDay)
   */
  printedDates?: true
  dayFirst?: true
}

export const NEWS_SOURCE_REGISTRY: NewsSource[] = [
  // The open-source edition carries only the first 5 feeds of WorldPulse's list, as examples: the
  // full list stays private (Dec 23, 2026). Add your own feeds here, or in config/feeds/news-feeds.json,
  // which the collector reads without a rebuild (feed-file.ts).
  {
    id:              'bbc-world',
    name:            'BBC World News',
    feedUrl:         'https://feeds.bbci.co.uk/news/world/rss.xml',
    category:        'geopolitics',
    biasLabel:       'center',
    reliability:     0.92,
    countryCode:     'GB',
    defaultLat:      51.50,
    defaultLng:      -0.12,
    defaultLocation: 'London, United Kingdom',
    extraTags:       ['bbc', 'uk-media'],
    language:        'en',
  },
  {
    id:              'npr-news',
    name:            'NPR News',
    feedUrl:         'https://feeds.npr.org/1001/rss.xml',
    category:        'geopolitics',
    biasLabel:       'center-left',
    reliability:     0.88,
    countryCode:     'US',
    defaultLat:      38.90,
    defaultLng:      -77.04,
    defaultLocation: 'Washington D.C., United States',
    extraTags:       ['npr', 'us-media'],
    language:        'en',
  },
  {
    id:              'dw-world',
    name:            'Deutsche Welle — World',
    feedUrl:         'https://rss.dw.com/rdf/rss-en-all',
    category:        'geopolitics',
    biasLabel:       'center',
    reliability:     0.88,
    countryCode:     'DE',
    defaultLat:      50.74,
    defaultLng:      7.09,
    defaultLocation: 'Bonn, Germany',
    extraTags:       ['dw', 'germany', 'europe'],
    language:        'en',
  },
  {
    id:              'un-news',
    name:            'UN News',
    feedUrl:         'https://news.un.org/feed/subscribe/en/news/all/rss.xml',
    category:        'geopolitics',
    biasLabel:       'center',
    reliability:     0.90,
    countryCode:     'US',
    defaultLat:      40.75,
    defaultLng:      -73.97,
    defaultLocation: 'New York, United Nations',
    extraTags:       ['un', 'united-nations', 'international'],
    language:        'en',
  },
  {
    id:              'al-jazeera',
    name:            'Al Jazeera English',
    feedUrl:         'https://www.aljazeera.com/xml/rss/all.xml',
    category:        'geopolitics',
    biasLabel:       'center-left',
    reliability:     0.82,
    countryCode:     'QA',
    defaultLat:      25.28,
    defaultLng:      51.53,
    defaultLocation: 'Doha, Qatar',
    extraTags:       ['al-jazeera', 'middle-east', 'gulf'],
    language:        'en',
  },
]

/**
 * The feed file laid over the list above (feed-file.ts, Dec 5, 2026): config/feeds/news-feeds.json adds, changes
 * or takes out feeds with no rebuild and no restart. Read when the poller starts and before every cycle; the list
 * above stays as built, and NEWS_SOURCE_REGISTRY is rewritten in place to the two together.
 */
export const FEED_FILE = createFeedFile(NEWS_SOURCE_REGISTRY, feedFilePath())
/** What the feed file did, for /ops-status.json (scraper_process.feed_file) */
export const FEED_FILE_KEY = 'news-rss:feed-file'
// Under the tests (vitest), the list is the one the collector will read, the repo's feed file laid over it, so every
// check of the list (unique ids, languages the place-finder knows, state media's labels, outlets left out) covers
// the file's feeds too
if (process.env.VITEST) FEED_FILE.refresh()

// ─── TYPE GUARDS ──────────────────────────────────────────────────────────────

/** Narrow a string to Category if it's valid, else fall back to 'other'. */
function toCategory(s: string): Category {
  const valid: Category[] = [
    'breaking', 'conflict', 'geopolitics', 'climate', 'health',
    'economy', 'technology', 'science', 'elections', 'culture',
    'disaster', 'security', 'sports', 'space', 'finance', 'other',
  ]
  return (valid as string[]).includes(s) ? (s as Category) : 'other'
}

// ─── SEVERITY DETECTION ───────────────────────────────────────────────────────

/**
 * Heuristically derive signal severity from article title + description.
 * Errs on the side of 'medium' to avoid alarm fatigue.
 */
export function detectNewsSeverity(title: string, description: string, category?: Category | null, lang?: string | null): SignalSeverity {
  // Counts the dead and injured and weighs the kind of event (pipeline/severity.ts, plan 0u)
  // in its feed's language too: French, Spanish, Portuguese and German (severity-languages.ts, Nov 10, 2026)
  return rateSeverity(title, (description ?? '').replace(/<[^>]+>/g, ' '), category, lang)
}

// ─── CATEGORY DETECTION ───────────────────────────────────────────────────────

/**
 * The article's category from its words (pipeline/categories.ts, shared with
 * classify.ts): the headline first, then the headline and description, else
 * the outlet's own category. Lets a geopolitics outlet (e.g. BBC) file a
 * disease outbreak as health. A French, Spanish, Portuguese or German feed's
 * report is read in its language too (Nov 10, 2026).
 */
export function detectNewsCategory(
  title:           string,
  description:     string,
  sourceDefault:   Category,
  lang?:           string | null,
): Category {
  return categorizeText(title, description, lang) ?? sourceDefault
}

// ─── HTTP HELPER ──────────────────────────────────────────────────────────────

/**
 * A feed's text in the character set it declares: the Content-Type header's
 * charset, else the XML prolog's encoding="…", else an HTML page's <meta>
 * charset (Dec 5, 2026: the headline reader reads article pages, and Chinese
 * sites often write GBK, saying so only there), else UTF-8. Folha de S.Paulo's
 * feed is ISO-8859-1 (said only in its prolog); read as UTF-8, its accented
 * letters were lost ("ameaça" became "amea\uFFFDa" on the map, Oct 11, 2026).
 */
export function decodeFeed(buf: Buffer, contentType = ''): string {
  const fromHeader = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1]
  const head = buf.subarray(0, 256).toString('latin1')
  // (a UTF-8 byte-order mark reads as "\u00EF\u00BB\u00BF" in latin1)
  const fromProlog = /^(?:\u00EF\u00BB\u00BF)?\s*<\?xml[^>]*?\bencoding\s*=\s*["']([\w.:-]+)["']/i.exec(head)?.[1]
  const fromMeta = fromHeader || fromProlog ? undefined
    : /<meta\b[^>]*?\bcharset\s*=\s*["']?([\w.:-]+)/i.exec(buf.subarray(0, 2048).toString('latin1'))?.[1]
  const label = (fromHeader ?? fromProlog ?? fromMeta ?? 'utf-8').toLowerCase()
  if (label === 'utf-8' || label === 'utf8') return buf.toString('utf8')
  try {
    return new TextDecoder(label).decode(buf)
  } catch {
    return buf.toString('utf8')   // a label Node doesn't know
  }
}

const gunzip  = promisify(zlib.gunzip)
const inflate = promisify(zlib.inflate)
const inflateRaw = promisify(zlib.inflateRaw)
const unbrotli = promisify(zlib.brotliDecompress)

/**
 * A response body decompressed by its Content-Encoding (Dec 4, 2026; Devon, 3:47 PM: "Also En Segundos, whose
 * feed wrongly says it's compressed"). En Segundos (Panama) labels its plain XML "gzip"; decoded as a stream,
 * every read failed ("incorrect header check") and the feed stayed paused. A body that won't decompress but
 * is plainly text (it starts with "<") is taken as it is; anything else still fails as before. A "deflate"
 * body may come without zlib's header (raw deflate). Decompressed, it is held to MAX_FEED_BYTES too.
 */
export async function decodeBody(raw: Buffer, encoding: string): Promise<Buffer> {
  const enc = encoding.toLowerCase()
  if (!enc || enc === 'identity' || raw.length === 0) return raw
  const opts = { maxOutputLength: MAX_FEED_BYTES }
  try {
    if (enc.includes('br'))   return await unbrotli(raw, opts)
    if (enc.includes('gzip')) return await gunzip(raw, opts)
    if (enc.includes('deflate')) return await inflate(raw, opts).catch(() => inflateRaw(raw, opts))
    return raw
  } catch (err) {
    if (looksUncompressed(raw)) return raw
    if (err instanceof RangeError || (err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') {
      throw new Error(`Response over ${MAX_FEED_BYTES} bytes once decompressed`)
    }
    throw err
  }
}

/** Text that starts with "<" (after a byte-order mark or spaces): an XML or HTML body, not a compressed one */
function looksUncompressed(raw: Buffer): boolean {
  return /^(?:\uFEFF)?\s*</.test(raw.subarray(0, 256).toString('utf8'))
}

/**
 * Sites whose compressed answer is broken, asked for their feed uncompressed. Dec 5, 2026: asked for
 * gzip, En Segundos labels its feed gzip but sends plain XML, declaring the compressed size (17,489
 * bytes of a feed of about 60,500). Elsewhere that cut the feed short; on the server it sent more than
 * it declared, which Node's HTTP reader rejects ("Parse Error: Expected HTTP/, RTSP/ or ICE/"). Asked
 * for it uncompressed, it sends the whole feed with no gzip label, properly framed.
 */
export const PLAIN_ANSWER_HOSTS: ReadonlySet<string> = new Set(['ensegundos.com.pa'])

function asksPlain(url: string): boolean {
  try {
    return PLAIN_ANSWER_HOSTS.has(new URL(url).hostname.replace(/^www\./, ''))
  } catch {
    return false
  }
}

/**
 * Fetch a URL using node http/https, following up to 3 redirects.
 * Sets a 20-second timeout and identifies as WorldPulse. Decodes gzip, deflate
 * and brotli bodies: some servers compress whatever the client asks for, and
 * undecoded the feed reads as binary with no items (The Independent, Middle
 * East Eye).
 */
export function fetchUrl(url: string, redirectCount = 0): Promise<string> {
  return requestUrl(url, {}, redirectCount).then(a => (a.notModified ? '' : a.body))
}

/** A feed's answer: its body and validators, or "not modified" when it was asked "anything new?" and had nothing */
export type FeedAnswer =
  | { notModified: true }
  | { notModified: false; body: string; etag?: string; lastModified?: string }

/**
 * A feed, asked "anything new?" when ask holds its last ETag or Last-Modified (fast-lane.ts validatorHeaders, Dec 13,
 * 2026): a 304 answer comes back as notModified, with no body to read or items to check.
 */
export function fetchFeed(url: string, ask: Record<string, string> = {}): Promise<FeedAnswer> {
  return requestUrl(url, ask, 0)
}

function requestUrl(url: string, extra: Record<string, string>, redirectCount: number): Promise<FeedAnswer> {
  return new Promise((resolve, reject) => {
    if (redirectCount > 3) {
      reject(new Error('Too many redirects'))
      return
    }

    const isHttps = url.startsWith('https')
    const client  = isHttps ? https : http

    const req = client.get(url, {
      timeout: 20_000,
      headers: {
        'User-Agent':      'WorldPulse/1.0 (open-source global intelligence; https://world-pulse.io)',
        'Accept':          'application/rss+xml, application/xml, application/atom+xml, text/xml, */*',
        'Accept-Encoding': asksPlain(url) ? 'identity' : 'gzip, deflate, br',
        ...extra,
      },
    }, (res) => {
      if (res.statusCode === 304) {
        res.resume()
        resolve({ notModified: true })
        return
      }
      // Follow redirects; the new address may be relative ("/feed/")
      if (
        [301, 302, 303, 307, 308].includes(res.statusCode ?? 0) &&
        res.headers.location
      ) {
        res.resume()
        let next: string
        try {
          next = new URL(res.headers.location, url).toString()
        } catch {
          reject(new Error(`Bad redirect from ${url}`))
          return
        }
        requestUrl(next, extra, redirectCount + 1).then(resolve, reject)
        return
      }

      if ((res.statusCode ?? 0) >= 400) {
        res.resume()
        reject(new Error(`HTTP ${res.statusCode} from ${url}`))
        return
      }

      // The body as sent, then decompressed whole (decodeBody: Dec 4, 2026, En Segundos labels plain XML "gzip")
      const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase()
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_FEED_BYTES) {
          req.destroy()
          reject(new Error(`Response over ${MAX_FEED_BYTES} bytes from ${url}`))
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        const etag = typeof res.headers.etag === 'string' ? res.headers.etag : undefined
        const lastModified = typeof res.headers['last-modified'] === 'string' ? res.headers['last-modified'] : undefined
        decodeBody(Buffer.concat(chunks), encoding)
          .then(buf => resolve({
            notModified: false, body: decodeFeed(buf, String(res.headers['content-type'] ?? '')), etag, lastModified,
          }), reject)
      })
      res.on('error', reject)
    })

    req.on('error',   reject)
    req.on('timeout', () => {
      req.destroy()
      reject(new Error(`Timeout fetching ${url}`))
    })
  })
}

// ─── RSS / ATOM PARSING ───────────────────────────────────────────────────────

export interface FeedItem {
  title:       string
  link:        string
  pubDate:     string
  description: string
  /** The item's own point, when the feed gives one (GeoRSS or W3C geo tags; GDACS does) */
  point?:      { lat: number; lng: number } | null
  /** GDACS's alert level (Red, Orange, Green) */
  alertLevel?: string
}

/** An item's point from <georss:point>lat lng</georss:point> or <geo:lat>/<geo:long>, or null */
export function feedPoint(block: string): { lat: number; lng: number } | null {
  const georss = /<georss:point[^>]*>\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*<\/georss:point>/i.exec(block)
  const lat = Number(georss ? georss[1] : /<geo:lat[^>]*>\s*(-?[\d.]+)\s*<\/geo:lat>/i.exec(block)?.[1])
  const lng = Number(georss ? georss[2] : /<geo:long[^>]*>\s*(-?[\d.]+)\s*<\/geo:long>/i.exec(block)?.[1])
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null
  return { lat, lng }
}

/**
 * An item's date from its own link, for a feed that dates nothing (Oct 31, 2026: the Greenland
 * government's feed gives a link and a title only, but .../Nyheder/2026/10/3010_styrelseschef is
 * Oct 30, 2026). An undated item counts as new, so its 2,584 releases would all have come in as
 * today's. The day only: noon UTC, never later than now; '' when the link carries no date.
 */
export function dateFromLink(link: string, now: number = Date.now()): string {
  const path = (link || '').replace(/^https?:\/\/[^/]+/i, '')
  // .../2026/10/3010_slug (the day, then the month again), or .../2026/10/30/slug
  const glued = /\/(20\d{2})\/(\d{2})\/(\d{2})(\d{2})_/.exec(path)
  const parts = glued && glued[4] === glued[2] ? glued : /\/(20\d{2})\/(\d{2})\/(\d{2})\//.exec(path)
  if (!parts) return ''
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])]
  const t = Date.UTC(year, month - 1, day, 12)
  const d = new Date(t)
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return ''
  return new Date(Math.min(t, now)).toISOString()
}

/**
 * One compiled pattern per feed tag name ("title", "pubDate", ...). parseFeedItems built it again for every tag of every
 * item of every feed, thousands of throwaway patterns an hour (the scraper's "code space" kept growing, Dec 20, AD32).
 * The pattern has no g or y flag, so sharing it keeps no state between calls.
 */
const FEED_TAG_PATTERNS = new Map<string, RegExp>()
function feedTagPattern(tag: string): RegExp {
  let re = FEED_TAG_PATTERNS.get(tag)
  if (!re) {
    // Try CDATA first, then plain content, then attribute href. Whitespace
    // may wrap the CDATA section (OC Media's titles came out empty, Oct 14, 2026)
    re = new RegExp(
      `<${tag}[^>]*(?:href="([^"]*)")?[^>]*>\\s*(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*|([^<]*))<\\/${tag}>|<${tag}[^>]*href="([^"]*)"[^>]*\\/?>`,
      'i',
    )
    FEED_TAG_PATTERNS.set(tag, re)
  }
  return re
}

/**
 * Minimal RSS 2.0 + Atom parser.
 * Handles: RSS <item>, Atom <entry>, CDATA sections, encoded HTML. An item date in a form Date.parse() can't
 * read is read by readFeedDate (Dec 4, 2026), in the feed's own time zone when it names none (feed-dates.ts).
 */
export function parseFeedItems(xml: string, dates: FeedDateOptions = {}): FeedItem[] {
  const items: FeedItem[] = []

  // Support both RSS <item> and Atom <entry>
  const blockPattern = /<(?:item|entry)[\s>]([\s\S]*?)<\/(?:item|entry)>/gi
  let match: RegExpExecArray | null

  while ((match = blockPattern.exec(xml)) !== null) {
    const block = match[1]

    const extract = (tags: string[]): string => {
      for (const tag of tags) {
        const re = feedTagPattern(tag)
        const m = re.exec(block)
        if (m) {
          return (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').trim()
        }
      }
      return ''
    }

    const link =
      extract(['link', 'id', 'guid']) ||
      // Atom <link href="..."/> self-closing
      (() => {
        const m = /<link[^>]+href="([^"]+)"/i.exec(block)
        return m?.[1] ?? ''
      })()

    items.push({
      title:       extract(['title']),
      link:        link.replace(/^https?:\/\/feedproxy\.google\.com\/~r\//i, 'https://'),
      // (the Council of the EU's feed dates its items in Atom's <a10:updated>; the Greenland
      // government's dates nothing but its links)
      pubDate:     readFeedDate(extract(['pubDate', 'published', 'updated', 'dc:date', 'a10:updated']), dates) || dateFromLink(link),
      description: extract(['description', 'summary', 'content', 'content:encoded']),
      point:       feedPoint(block),
      alertLevel:  extract(['gdacs:alertlevel']) || undefined,
    })
  }

  if (items.length === 0 && /<news:news[\s>]/i.test(xml)) return newestFirst(parseNewsSitemap(xml)).slice(0, MAX_ITEMS)
  return newestFirst(items).slice(0, MAX_ITEMS)
}

/**
 * A site's news sitemap read as a feed (Nov 19, 2026; Devon, 8:29 AM: "Go on 1"). Most outlets checked in the
 * source rounds advertise no feed, but many publish a Google News sitemap and name it themselves in robots.txt:
 * each <url> gives the article's address, its <news:title> and <news:publication_date>, and no summary.
 */
export function parseNewsSitemap(xml: string, now: number = Date.now()): FeedItem[] {
  const items: FeedItem[] = []
  const unwrap = (s: string) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').trim()
  const tag = (block: string, name: string) => {
    const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i').exec(block)
    return m ? unwrap(m[1]) : ''
  }
  for (const m of xml.matchAll(/<url[\s>]([\s\S]*?)<\/url>/gi)) {
    const block = m[1]
    if (!/<news:news[\s>]/i.test(block)) continue
    const link = tag(block, 'loc').replace(/&amp;/g, '&')
    const title = tag(block, 'news:title')
    if (!link || !title) continue
    items.push({ title, link, pubDate: sitemapDay(tag(block, 'news:publication_date'), now) || dateFromLink(link, now), description: '', point: null })
  }
  return items
}

/**
 * A news sitemap's day without a time (Nov 20, 2026: Geo News and The News give "2026-11-20"): read as midnight UTC,
 * today's stories sat up to a day behind. Today's, or a later day's (a site ahead of UTC), counts as now, when the
 * reader first sees it (each article is stored once, the first time); an earlier day's as its noon UTC, as dateFromLink
 * dates a link's day. Any other value as it is.
 */
export function sitemapDay(value: string, now: number = Date.now()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const today = new Date(now).toISOString().slice(0, 10)
  return value >= today ? new Date(now).toISOString() : `${value}T12:00:00.000Z`
}

/**
 * A feed's items newest first, before the reader takes MAX_ITEMS (Oct 31, 2026). Most feeds list their
 * newest first, but some list their oldest first (IranWire, found in sources round 8), and the first 20
 * in file order then gave the server only month-old items. A stable sort: a feed already newest first is
 * unchanged, and items without a date (each counts as new) come first in their own order.
 */
export function newestFirst<T extends { pubDate: string }>(items: T[]): T[] {
  return items
    .map((item, i) => {
      const t = Date.parse(item.pubDate)
      return { item, i, t: Number.isNaN(t) ? Number.POSITIVE_INFINITY : t }
    })
    .sort((a, b) => (b.t - a.t) || (a.i - b.i))
    .map((x) => x.item)
}

/** How far ahead of now an item's date may be before it counts as "just published" (clocks differ a little) */
export const FUTURE_SLACK_MS = 10 * 60_000

/**
 * When an item happened (Oct 31, 2026): its date, or now when it has none, can't be read, or lies ahead of
 * now. Jordan News dates its items about 3 hours ahead (Amman's time marked as UTC, found in sources round 8),
 * and an item from the future sat above the day's real news and looked like a scheduled event.
 */
export function eventTimeOf(pubDate: string | undefined, now: number = Date.now()): Date {
  const d = pubDate ? new Date(pubDate) : new Date(now)
  if (Number.isNaN(d.getTime()) || d.getTime() > now + FUTURE_SLACK_MS) return new Date(now)
  return d
}


// ─── DEDUP ────────────────────────────────────────────────────────────────────

export function newsRedisKey(sourceId: string, articleUrl: string): string {
  // Hash the URL into a short slug to keep key length bounded
  const slug = articleUrl
    .replace(/^https?:\/\//, '')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .slice(0, 80)
  return `osint:news-rss:${sourceId}:${slug}`
}

// ─── GEOGRAPHIC ENRICHMENT ───────────────────────────────────────────────────

interface GeoHint { lat: number; lng: number; name: string; code?: string }

/** Rough keyword → coordinates for common geographic entities in headlines. */
const GEO_HINTS: Array<{ keywords: string[]; geo: GeoHint }> = [
  // Nov 14, 2026 (the first weekly accuracy read): the Punch's "Democrats pledge climate action at COP31 despite Trump's
  // absence" sat in Washington, and Nation News' "FAA orders nationwide ground stop for all flights" in Bridgetown
  { keywords: ['cop31'], geo: { lat: 36.8969, lng: 30.7133, name: 'Antalya, Turkey', code: 'TR' } },
  { keywords: ['faa', 'federal aviation administration'], geo: { lat: 38.90, lng: -77.04, name: 'United States', code: 'US' } },
  { keywords: ['ukraine', 'kyiv', 'zaporizhzhia', 'zaporizhia', 'kharkiv', 'donetsk', 'kherson', 'odesa', 'dnipropetrovsk', 'chernihiv', 'sumy'],      geo: { lat: 50.45,  lng: 30.52,   name: 'Ukraine',          code: 'UA' } },
  { keywords: ['russia', 'moscow', 'kremlin', 'putin'],             geo: { lat: 55.75,  lng: 37.62,   name: 'Moscow, Russia',   code: 'RU' } },
  { keywords: ['israel', 'tel aviv', 'jerusalem', 'idf', 'netanyahu'], geo: { lat: 31.77, lng: 35.22, name: 'Israel',           code: 'IL' } },
  { keywords: ['gaza', 'palestin', 'hamas', 'west bank'],           geo: { lat: 31.50,  lng: 34.47,   name: 'Gaza',             code: 'PS' } },
  { keywords: ['china', 'beijing', 'shanghai', 'ccp', 'xi jinping'], geo: { lat: 39.91, lng: 116.39,  name: 'Beijing, China',   code: 'CN' } },
  { keywords: ['taiwan', 'taipei'],                                  geo: { lat: 25.03,  lng: 121.57,  name: 'Taipei, Taiwan',   code: 'TW' } },
  { keywords: ['north korea', 'pyongyang', 'dprk', 'kim jong'],     geo: { lat: 39.02,  lng: 125.75,  name: 'Pyongyang, North Korea', code: 'KP' } },
  { keywords: ['iran', 'tehran', 'irgc'],                            geo: { lat: 35.69,  lng: 51.39,   name: 'Tehran, Iran',     code: 'IR' } },
  { keywords: ['saudi arabia', 'riyadh', 'aramco'],                  geo: { lat: 24.69,  lng: 46.72,   name: 'Riyadh, Saudi Arabia', code: 'SA' } },
  { keywords: ['syria', 'damascus', 'aleppo'],                       geo: { lat: 33.51,  lng: 36.29,   name: 'Damascus, Syria',  code: 'SY' } },
  { keywords: ['india', 'new delhi', 'modi', 'bjp', 'mumbai'],      geo: { lat: 28.60,  lng: 77.21,   name: 'New Delhi, India', code: 'IN' } },
  { keywords: ['pakistan', 'islamabad', 'lahore', 'karachi'],        geo: { lat: 33.72,  lng: 73.06,   name: 'Islamabad, Pakistan', code: 'PK' } },
  { keywords: ['japan', 'tokyo', 'osaka', 'abe'],                    geo: { lat: 35.68,  lng: 139.69,  name: 'Tokyo, Japan',     code: 'JP' } },
  { keywords: ['germany', 'berlin', 'bundestag'],                    geo: { lat: 52.52,  lng: 13.41,   name: 'Berlin, Germany',  code: 'DE' } },
  { keywords: ['france', 'paris', 'macron', 'elysee'],               geo: { lat: 48.85,  lng: 2.35,    name: 'Paris, France',    code: 'FR' } },
  { keywords: ['united kingdom', 'london', 'britain', 'uk', 'westminster'], geo: { lat: 51.50, lng: -0.12, name: 'London, United Kingdom', code: 'GB' } },
  { keywords: ['united states', 'washington', 'white house', 'pentagon', 'congress', 'biden', 'trump'], geo: { lat: 38.90, lng: -77.04, name: 'Washington D.C., USA', code: 'US' } },
  { keywords: ['brazil', 'brasilia', 'sao paulo', 'lula'],           geo: { lat: -15.79, lng: -47.88,  name: 'Brasília, Brazil', code: 'BR' } },
  { keywords: ['africa', 'sahel', 'west africa', 'sub-saharan'],     geo: { lat:  0.00,  lng: 20.00,   name: 'Africa',           code: 'ZZ' } },
  { keywords: ['sudan', 'khartoum'],                                  geo: { lat: 15.55,  lng: 32.53,   name: 'Khartoum, Sudan',  code: 'SD' } },
  { keywords: ['ethiopia', 'addis ababa', 'tigray'],                  geo: { lat:  9.02,  lng: 38.75,   name: 'Addis Ababa, Ethiopia', code: 'ET' } },
  { keywords: ['somalia', 'mogadishu', 'al-shabaab'],                 geo: { lat:  2.05,  lng: 45.34,   name: 'Mogadishu, Somalia', code: 'SO' } },
  { keywords: ['myanmar', 'burma', 'rangoon', 'naypyidaw'],           geo: { lat: 16.80,  lng: 96.16,   name: 'Naypyidaw, Myanmar', code: 'MM' } },
  { keywords: ['turkey', 'ankara', 'istanbul', 'erdogan'],            geo: { lat: 39.93,  lng: 32.86,   name: 'Ankara, Turkey',   code: 'TR' } },
  { keywords: ['venezuela', 'caracas', 'maduro'],                     geo: { lat: 10.49,  lng: -66.88,  name: 'Caracas, Venezuela', code: 'VE' } },
  { keywords: ['mexico', 'mexico city', 'pemex'],                     geo: { lat: 19.43,  lng: -99.13,  name: 'Mexico City, Mexico', code: 'MX' } },
]

/**
 * A hint matches at the start of a word, so "iran" no longer pins "Tirana".
 * Short hints ("uk", "abe", "idf") must also end the word, or they pin "Dukes"
 * and "label"; longer ones may be prefixes ("palestin" for Palestinian).
 */
/**
 * Words that start like a place hint but aren't one. A hint matches the start
 * of a word ("Indian" is India, "Parisian" Paris), so "modifier" was Modi: on
 * Oct 14, 2026 a Le Monde reader survey asking who would modify their holiday
 * plans was pinned on New Delhi. "Parish" isn't Paris, "Indiana" isn't India,
 * German "Trumpf" (a trump card, a machine maker) isn't Trump; nor are Modivo (a Polish retailer: "MODIVO Platform
 * Q3 2026 slides" sat in New Delhi on Nov 7, 2026), Modigliani or Matthew Modine Modi. Chinakuri is a coal mine at Asansol,
 * India (Dec 16, 2026: "Chinakuri Coal Mine Blast Toll Climbs To 8" sat in Beijing). Catalan, Portuguese and Italian "congresso"/"congressos"
 * is a convention or a congress of any country (Dec 23, 2026: Diari d'Andorra's "La gala dels 30 anys d'RTVA omple el Centre de Congressos" sat in Washington).
 */
const NOT_A_HINT = /^(?:modif|modic|modish|modiv|modig|modin|indiana|parish|trumpet|trumpf|turkeys|chinatown|chinaku|congresso)/

/**
 * "Congress" that isn't the US Congress (Oct 20, 2026): a party, as Sierra
 * Leone's All People's Congress, Nigeria's All Progressives Congress, South
 * Africa's African National Congress or India's Congress party, or another
 * country's congress, as China's National People's Congress. The "congress"
 * hint placed 3 of 10 Sierraloaded stories in Washington.
 */
const OTHER_CONGRESS = /\bnational\s+(?:[a-z']+\s+)?congress\b|\bpeople'?s\s+congress\b|\bprogressives?\s+congress\b|\bcongress\s+party\b|\bcongress-led\b|\b(?:bjp|lok sabha|rajya sabha|kharge)\b/

// One compiled pattern per hint keyword. Building it again for every story made V8 compile
// thousands of throwaway patterns an hour (the scraper's "code space" grew about 51 MB/h, Dec 19, AD32).
// matchAll works on a copy, so the shared pattern's lastIndex is never touched.
const HINT_PATTERNS = new Map<string, RegExp>()
function hintPattern(keyword: string): RegExp {
  let re = HINT_PATTERNS.get(keyword)
  if (!re) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const end = keyword.length <= 3 ? '(?![a-z0-9])' : ''
    // (the whole word the hint starts, to rule out the words above)
    re = new RegExp(`(?<![a-z0-9])${escaped}${end}[a-z0-9]*`, 'g')
    HINT_PATTERNS.set(keyword, re)
  }
  return re
}

/**
 * A hint word that starts a person's name, by the word after it (Dec 24, 2026: Nepal's Home Minister Sudan Gurung; the
 * reports naming him were pinned in Sudan, world-countries.ts has the country's own pattern; Devon, 3:07 PM ET: "Yes")
 */
const NAME_AFTER: Record<string, RegExp> = { sudan: /^[ \t]+gurung\b/ }

function hintMatches(text: string, keyword: string): boolean {
  if (keyword === 'congress' && OTHER_CONGRESS.test(text)) return false
  const after = NAME_AFTER[keyword]
  for (const m of text.matchAll(hintPattern(keyword))) {
    if (NOT_A_HINT.test(m[0])) continue
    const end = (m.index ?? 0) + m[0].length
    if (after && after.test(text.slice(end, end + 12))) continue
    return true
  }
  return false
}

/** Government press offices whose stories are their own country's day (inferGeo; Nov 5, 2026) */
export const PRESS_OFFICES = new Set(['pmo-brunei', 'statehouse-seychelles', 'fsm-president-office', 'opm-pressroom-dm', 'sknis-kn',
  'naalakkersuisut-gl', 'regierung-li'])
/** A visit received at home: "receives", "hosts", "welcomes", "in audience", "courtesy call", "credentials" */
const HOSTING_WORDS = /\b(?:receives?|received|hosts?|hosted|welcomes?|welcomed|in audience|courtesy call|credentials|bids? farewell)\b/i

/** A place with this many of its own feeds or fewer is thinly covered (Nov 5, 2026) */
export const THIN_PLACE_FEEDS = 3

/**
 * The thinly covered places (upper-case codes): those with THIN_PLACE_FEEDS or fewer feeds of their own.
 * Two of their outlets' reports of one story may be a day or two apart (weeklies, a press office), so the
 * same-story second look reaches back two days for them (correlate.ts setThinPlaces).
 */
export function thinPlaces(sources: readonly NewsSource[] = NEWS_SOURCE_REGISTRY): string[] {
  const feeds = new Map<string, number>()
  for (const s of sources) if (s.countryCode) feeds.set(s.countryCode, (feeds.get(s.countryCode) ?? 0) + 1)
  return [...feeds].filter(([, n]) => n <= THIN_PLACE_FEEDS).map(([code]) => code).sort()
}

/**
 * National outlets whose stories are mostly about their own country: a story
 * that names no place is pinned at the outlet's home. Every other outlet's
 * story without a place gets no pin: until Oct 11, 2026 all of them fell back
 * to the outlet's office, so ABC Australia's US stories sat in Sydney,
 * Investing.com's stock trades in Limassol, CNA's Panama earthquake coverage
 * in Singapore and GDACS's alerts in Ispra, Italy (about 1 in 5 map points).
 */
/** A Christmas or Easter headline that names no place (Bengali "বড়দিন", Spanish "Navidad", Portuguese "Natal") */
const HOLIDAY_HEADLINE = /বড়দিন|ইস্টার|\b(?:Christmas|Easter)\b|\bNavidad\b|\bNatal\b|\bPascua\b|\bNoël\b|\bWeihnachten\b|Рождеств|Пасх/iu

export const HOME_PIN_SOURCES = new Set([
  'kyiv-independent', 'haaretz', 'times-of-india', 'the-hindu-national', 'japan-times', 'daily-maverick',
  'folha-sao-paulo', 'moscow-times', 'taipei-times', 'dawn-pakistan', 'premium-times-nigeria',
  'punch-nigeria', 'businessday-ng', 'mail-guardian-za',
  'vanguard-ng', 'daily-trust-ng', 'graphic-online-gh', 'nst-malaysia',
  'philippine-inquirer', 'vnexpress-intl', 'myanmar-now', 'irrawaddy', 'agencia-publica', 'ciper-chile',
  'la-silla-vacia', 'rnz-national', 'ecb-press', 'fed-press',
  // Oct 14, 2026
  'ansa-en', 'yonhap-en', 'antara-en', 'japan-today', 'thelocal-ch', 'hurriyet-dn', 'egypt-independent',
  'mada-masr', 'the-national-uae', 'standard-ke', 'capitalfm-ke', 'civil-ge', 'ukrainska-pravda',
  'khaosod-en', 'mexico-news-daily', 'ba-times',
  'gulf-news', 'saudi-gazette', 'fana-en', 'scroll-in', 'meduza-en', 'folha-en',
  // Oct 20, 2026
  'boe-news', 'ec-press-corner', 'studio-tamani', 'tico-times',
  'radio-dabanga', 'post-courier-pg', 'vanuatu-daily-post', 'economynext-lk', 'amu-tv', 'shafaq-iraq',
  'eu-council',
  // Oct 20, 2026 (Q5, batch A): national outlets; a story that names no place is pinned at home
  'notes-from-poland', 'daily-news-hungary', 'bnr-en', 'novinite-bg', 'err-news', 
  'lrt-en', 'sarajevo-times', 'newsinenglish-no', 'ruv-en', 'rte-news', 'radio-prague-en',
  'romania-insider', 'croatia-week', 'total-croatia-news', 'radio-sweden', 'yle-news',
  'helsinki-times', 'copenhagen-post', 'portugal-resident', 'the-shift-mt', 'tovima-en',
  'rtl-today-lu', 'slovak-spectator', 'independent-ug', 'nile-post-ug', 'nation-malawi',
  'the-namibian', 'kun-uz-en', 'daryo-uz-en', 'astana-times', 'asia-plus-tj', 'bianet-en',
  'taarifa-rw', 'arab-times-kw', 'times-of-oman', 'news-of-bahrain', 'somali-guardian',
  'ethiopia-insight', 'syria-direct', 'frontpage-africa',
  'mimi-mefo-info', 'myjoyonline-gh', 'naharnet', 'hong-kong-free-press', 'camboja-news',
  'businessworld-ph', 'kaniva-tonga', 'korea-herald', 'onlinekhabar-en', 'laotian-times',
  'prachatai-en', 'sibc-sb', 'solomon-times', 'talamua-ws', 'tatoli-en', 'tuoi-tre-news',
  'gma-news-nation', 'bbs-bhutan', 'news-mn-en', 'island-times-pw',
  'cook-islands-news', 'malay-mail', 'friday-times-pk', 'the-nation-pk', 'corporate-maldives',
  'caracas-chronicles', 'dominican-today', 'jamaica-observer', 'tribune-242', 'amandala-bz',
  'st-lucia-times', 'kaieteur-news', 'nation-news-bb', 'trinidad-express',
  // Oct 20, 2026 (Q5, round 2)
  'serbian-monitor', 'business-review-ro', 'wanted-in-rome', 'budapest-times', 
  'iceland-review', 'reykjavik-grapevine', 'newswire-lk', 'rthk-en', 'japan-forward',
  '1news-nz', 'now-grenada', 'iwitness-news-vc', 'bernews-bm', 'cayman-news-service',
  'cnc3-tt', 'zambia-monitor', 'cite-zw', '263chat-zw', 'sunday-standard-bw', 'botswana-gazette',
  'daily-news-tz', 'zitamar-mz', 'times-of-eswatini', 'togo-first',
  'cameroon-news-agency', 'yemen-monitor', 'pnn-english',
  // Oct 20, 2026 (Q5, round 3)
  'kerr-fatou-gm', 'sierraloaded-sl', 'libya-review', 'kt-press-rw', 'windhoek-observer',
  'hetq-am', 'evn-report', 'tdh-turkmenistan', 'monaco-life', 'newsbook-mt',
  'gulf-times-qatar', 'times-kuwait', 'iraq-business-news', 'antigua-news',
  '7news-belize', 'demerara-waves', 'jamaica-gleaner', 'vbtc-vu',
  // Oct 20/21, 2026 (Q5, round 4)
  'euronews-albania', 'diplomat-in-spain', 'zf-english-ro', 'ammon-news-en',
  'news-central-asia-tm', 'tengrinews-en', 'gazeta-uz-en', 'globes-en', 'sixth-tone',
  'focus-taiwan', 'new-bloom', 'cambodia-investment-review', 'khabarhub-en', 'malaysiakini-en',
  'vietnamplus-en', 'fiji-one-news', 'island-sun-sb', 'in-depth-solomons', 'opm-pressroom-dm',
  'newsroom-panama', 'city-paper-bogota', 'our-news-bs', 'le360-en', 'almarsad-en',
  'analyst-liberia', '3news-gh', 'egyptian-streets', 'newsday-ls', 'the-reporter-ls',
  'sunday-express-ls', 'zambian-business-times', 'capital-ethiopia', 'newshawks-zw',
  'sabc-news',
  // Oct 21, 2026 (Q5, round 5). bdnews24 left out Oct 29: its site-wide feed carries world business
  // news, so "Asian shares fall after Alphabet earnings miss" sat in Dhaka
  'luxtoday-lu', 'the-ditch-ie', 'tirana-times', 'cin-ba-en', 'kyiv-post',
  'interfax-ukraine-en', 'keep-talking-greece', 'the-arabian-stories', 'khaleej-times-uae',
  'kazakhstan-today-en', 'dhaka-tribune', 'lanka-business-online',
  'tpn-national-th', 'guam-daily-post', 'fritong-post', 'gambiana', 'smart-news-liberia',
  'malawi-voice', 'pml-daily-ug', 'weekend-post-bw', 'inews-guyana',
  // Oct 29, 2026 (H-0033)
  'tehran-times',
  // Oct 31, 2026 (Q9, sources round 6)
  'african-manager-en', 'echorouk-en', 'marshall-islands-journal', 'de-ware-tijd-sr',
  'starnieuws-sr', 'suriname-herald-sr', 'von-radio-kn', 'cuenca-high-life-ec', 'asuncion-times-py',
  'statehouse-seychelles', 'maka-angola-en', 'thelocal-at', 'thelocal-dk', 'thelocal-se',
  'rtv-slo-slovenija', 'moldovalive-md', 'zdg-md', 'tv8-md',
  'aktuelno-me', 'rtnk-me', 'prishtina-insight', 'lajmi-net-xk', 'el-periodic-andorra',
  'san-marino-rtv',
  // Oct 31, 2026 (Q9, sources round 7)
  'confidencial-en', 'islands-business-kiribati', 'islands-business-tuvalu', 'fresh-fruit-portal-chile',
  'fresh-fruit-portal-peru', 'fsm-president-office', 'sos-medias-burundi-en', 'mauritius-times',
  // Oct 31, 2026 (Q9, the last four places)
  'pmo-brunei', 'naalakkersuisut-gl', 'regierung-li', 'islands-business-nauru',
  // Oct 31, 2026 (round 8: depth)
  'altaveu-ad', 'abs-tv-radio-ag', 'antigua-observer-ag', 'balkanweb-al', 'rtsh-al', 'kleine-zeitung-at',
  'azertac-en', 'cbc-barbados-bb', 'tbs-bangladesh', 'sofia-globe-bg', 'zns-bahamas-bs', 'love-fm-bz',
  'san-pedro-sun-bz', 'corbeau-news-centrafrique', 'journal-de-brazza-cg', 'aip-cote-divoire', 'rti-info-ci',
  'business-in-cameroon', 'datacameroon', 'direct-infos-gabon', 'lunion-gabon', 'e-global-equatorial-guinea',
  'ang-guinea-bissau', 'e-global-guinea-bissau', 'bgen-croatia', 'shafaq-kurdistan', 'nationwide-news-jm',
  'kuwait-times-kw', 'the-voice-lc', 'lsm-english-lv', 'hello-monaco', 'borba-me',
  'portalb-mk', 'tv21-mk', 'maldives-voice-mv', 'mfr-maldives', 'namibian-sun-na',
  'new-era-na', 'actuniger-politique', 'le-sahel-niger', 'qatar-tribune', 'rwanda-dispatch-rw',
  'primorske-novice-si', 'calabash-newspaper-sl', 'corriere-romagna-sm', 'the-dawn-ss', 'rstp-sao-tome',
  'stp-press', 'eswatini-observer-sz', 'eswatini-positive-news-sz', 'atpe-tchad', '24heureinfo-tg',
  'khovar-en', 'diligente-tl', 'ttt-news-tt', 'crux-vatican', 'zenit-pope-va', 'samoa-global-news-ws',
  'saba-yemen-en', 'mwebantu-zm', 'news-diggers-zm',
  // Oct 31, 2026, 7:02 PM (round 8, Devon: "add them anyway"): national outlets, Macau's gaming trade paper and
  // Nice-Matin's Monaco edition
  'dominica-news-online-dm', 'doha-news-qa', 'shabait-er', 'breaking-belize-news-bz', 'starcom-barbados-bb', 'asgam-macau-mo',
  'libertas-sm', 'nice-matin-monaco-mc', 'oon-at', 'alsat-mk',
  // Nov 3, 2026: KBC News, Kenya's public broadcaster (in place of The East African)
  'kbc-ke',
  // Nov 5, 2026: national outlets for places left thin by parked and down feeds; at 8:18 PM (Devon: "Go in
  // anyway") four more. Not The Citizen (Tanzania), a third of whose feed is world news, nor Dan (Montenegro):
  // its site-wide feed carries world, celebrity and sport, and on its first read (9:45 PM) a London court
  // verdict, a Hollywood interview and a horoscope sat in Podgorica
  'haitilibre-ht', 'noticel-pr', 'barbados-today-bb', 'portal-analitika-me', 'le-nouvelliste-ht', 'observer-ug',
  // Nov 5, 2026, 11:45 PM: farmdoc daily (the US farm economy); not North Press (Syria, Iraq's Kurdistan and
  // Jordan alike), ECDC, NASA, AirlineGeeks or The Conversation's editions. And Top FM's politics section (plan Q10):
  // in French, it had no home pin when it came in (Oct 21, before the reader knew French place names), so its
  // stories named no place it knew ("Navin Ramgoolam", "Paul Bérenger") and none of its week's stories was
  // Mauritius's (Defimedia, Mauritius's busiest feed, went on Nov 3)
  'farmdoc-daily', 'top-fm-mu',
  // Nov 6, 2026, 12:10 AM: Honduras's, Djibouti's and Equatorial Guinea's second newsrooms, each mostly its own country's news
  'el-pulso-hn', 'la-nation-dj', 'ahora-eg-gq',
  // Nov 6, 2026, 8 AM: 15min (less its world section) and LRT's "In Lithuania" section, Estonian World and St Vincent
  // Times; not This is Beirut (mostly the region) or Spaceflight Now
  '15min-lt', 'lrt-lt', 'estonian-world-ee', 'st-vincent-times-vc',
  // Nov 6, 2026, 10 AM: SKNIS, and TASR and Les Nouvelles Calédoniennes (parked); not Islands Business (the region's)
  'sknis-kn', 'tasr-en', 'les-nouvelles-caledoniennes',
  // Nov 6, 2026, 11 AM: Cayman Compass and FBC News, each mostly its own place's news
  'cayman-compass-ky', 'fbc-news-fj',
  // Nov 6, 2026, 1 PM: 24.kg and Vesti.kg in Russian, mostly Kyrgyzstan's news; not Roya or JO24 (the region's too)
  '24kg-ru', 'vesti-kg',
  // Nov 6, 2026, 2 PM: The Royal Gazette, SANA, Al-Watan and Ikon.mn, each mostly its own country's news; not Syria TV
  // or Al Bilad (the region's and the world's too)
  'royal-gazette-bm', 'sana-sy-ar', 'al-watan-sy-ar', 'ikon-mn',
  // Nov 7, 2026: Paraguay's three national outlets, each almost only its own country's news (ABC Color's national
  // section; of 30 unplaced headlines sampled from each, all but one Paraguay's own); in two days 100 of their unplaced
  // headlines named President Peña during his impeachment, and dozens more the collapse of ueno bank, none of them on the map
  'abc-color-py', 'la-nacion-py', 'el-nacional-py',
  // Nov 9, 2026: Sermitsiaq.AG, about 8 in 10 of its stories Greenland's own; its wire stories name their place, in
  // Danish too (local-names.ts)
  'sermitsiaq-gl',
  // Nov 10, 2026: SBC, Seychelles' public broadcaster, all its own country's news (in Creole); not EmoNews (Dominica),
  // half of whose stories are the region's
  'sbc-seychelles',
  // Nov 11, 2026: Tonga Independent News, nearly all Tonga's own news (in English and Tongan), as Kaniva Tonga's
  'tonga-independent',
  // Nov 15, 2026 (weekly accuracy read, missing pins): RTP's national (País) feed and Juno7 (Haiti). Their 50 and 10
  // newest stories, run both ways: 33 placeless stories gained their own country's pin and no pin moved abroad.
  // Not La Tercera or Cooperativa (Chile): about 1 in 4 of the stories that would change were Argentina's, Panama's,
  // Nvidia's or a tennis final's
  'rtp-noticias', 'juno7-ht',
  // Dec 4, 2026 (sources round toward 1,500)
  'the-bruneian', 'rtcg-me', 'pobjeda-me', 'lessentiel-lu', 'diari-andorra', 'bondia-ad', 'knr-gl', 'adiac-cg', 'matangi-tonga', 'the-point-gm', 'citizen-digital-ke', 'kenyans-co-ke', 'ghanaian-times', 'daily-news-egypt',
  // Dec 4, 2026 (second sweep)
  'daily-guide-gh', 'people-daily-ke', 'kna-ke', 'times-mw', 'mbc-mw', 'aim-mz', 'ayin', 'iraqi-news', 'gnlm', 'bernama', 'the-vibes', 'citi-newsroom', '964media', 'new-times-rw', 'lusaka-times',
  // Dec 12, 2026: second outlets for places with one (feed file), pinned at home as their first outlets are
  // (NOW Grenada, BBS, Island Times, Post-Courier)
  'gbn-gd', 'daily-bhutan', 'tia-belau', 'nbc-png',
  // and Liechtenstein's lie:zeit (Devon, Dec 12, 1:35 PM: "Add all 3"), as the government's releases
  'lie-zeit',
])

export interface InferredGeo {
  lat: number | null
  lng: number | null
  locationName: string | null
  countryCode: string | null
}

/**
 * "Russian drones", "Russian troops" in a Ukrainian outlet's headline are the
 * war in Ukraine, not Moscow (Oct 29, 2026: Interfax-Ukraine's and Ukrainska
 * Pravda's air-defence and front-line stories sat in Moscow). Only the noun
 * or its capital pins them in Russia.
 */
const RUSSIA_NOUN = /\b(?:russia|moscow|kremlin)\b/

/**
 * Stories with no place of their own: league football and crypto-exchange news
 * (Oct 30, 2026: a Premier League story sat in Accra, a Binance hack in Dublin,
 * both home pins of national outlets), and horoscopes (Nov 5, 2026: Portal
 * Analitika's and Dan's daily one, "Horoskop za 6. novembar"). They get no pin
 * unless the text names a place.
 */
/** Names only a Chilean story carries: its institutions, president, regions, parties as the press writes them
 * ("Vodanovic (PS)") and football clubs; used by HOME_WHEN_NAMED */
const CHILE_MARKS = /(?<![\p{L}\p{N}])(?:Chile|chilen[oa]s?|La Moneda|Kast|Congreso|Senado|Cámara de Diputad[oa]s|diputad[oa]s?|senador(?:a|es|as)?|Carabineros|PDI|Senapred|Minsal|Mineduc|MOP|Metro de Santiago|red de Metro|Cadem|Criteria|Contraloría|Corte Suprema|Servel|Colo[- ]Colo|Universidad de Chile|U\. de Chile|Universidad Católica|Cobreloa|Primera B|ANFP|[Ss]eremi|Biobío|Ñuble|Araucanía|Atacama|Coquimbo|Valparaíso|Antofagasta|Tarapacá|Magallanes|Maule|Los Lagos|Aysén|Limarí|Rancagua|Temuco|Iquique|Arica|Talca|Concepción|Puerto Montt|Viña del Mar)(?![\p{L}\p{N}])|\((?:PS|UDI|RN|PC|PDG|FA|DC|PPD|PR|Rep\.?)\)/u
/** Outlets whose placeless stories are pinned at home only when they name their own country (inferGeo) */
/** Names only a Galician-language story about Galicia carries (Galicia Confidencial, Dec 19, 2026: its stories on the Xunta, the
 * concellos and the party leaders Rueda and Besteiro had no pin at all); used by HOME_WHEN_NAMED, with Santiago de Compostela as home */
const GALICIA_MARKS = /(?<![\p{L}\p{N}])(?:Xunta|Galiza|Galicia|galeg[oa]s?|concellos?|alcaldes?|Rueda|Besteiro|PPdeG|PSdeG|BNG|Parlamento de Galicia|Sergas|Deputaci[oó]ns?|Vigo|Lugo|Ourense|Pontevedra|Ferrol|Compostela|A Coruña)(?![\p{L}\p{N}])/u
const HOME_WHEN_NAMED: Record<string, RegExp> = { 'la-tercera-cl': CHILE_MARKS, 'cooperativa-cl': CHILE_MARKS, 'galicia-confidencial': GALICIA_MARKS }
/** Another country named in Spanish, often as an adjective ("el Congreso argentino"), which mentionedCountries misses */
const FOREIGN_ES = /(?<![\p{L}])(?:argentin[oa]s?|Argentina|Buenos Aires|peruan[oa]s?|Perú|Lima|bolivian[oa]s?|Bolivia|brasileñ[oa]s?|Brasil|venezolan[oa]s?|Venezuela|colombian[oa]s?|Colombia|mexican[oa]s?|México|estadounidense|EE\.\s?UU\.?|Estados Unidos|Washington|uruguay[oa]s?|Uruguay|paraguay[oa]s?|Paraguay|ecuatorian[oa]s?|Ecuador|español[ae]?s?|España|panameñ[oa]s?|Panamá|cuban[oa]s?|Cuba|chin[oa]s?|China|rus[oa]s?|Rusia|ucranian[oa]s?|Ucrania|israelíes|Israel|europe[oa]s?|Europa|Vaticano|Papa|León XIV)(?![\p{L}])/u

// Nov 23, 2026: Gulf News' Percy Jackson and IShowSpeed stories sat at Dubai;
// streaming and celebrity news has no place of its own, so it joins league football and horoscopes
const NO_PLACE_TOPIC = /\b(?:premier league|champions league|europa league|la liga|serie a|bundesliga|man(?:chester)? (?:utd|united|city)|fifa|uefa|infantino|binance|coinbase|bitcoin|ethereum|crypto(?:currency)? (?:exchange|hack)|horoscopes?|horoskop[aeiu]?|hor[oó]scopos?|oroscopo|netflix|box office|streaming (?:series|show)|(?:tv )?season \d+|tv (?:series|show)|(?:film|movie|series|show) trailer|youtuber|tiktoker|ishowspeed|grammys?|emmys?|golden globes?|met gala)\b/i

/**
 * A big tech service's outage reaches readers everywhere (Nov 12-13, 2026: the Microsoft Outlook outage sat at an
 * outlet's home in Samoa, Jamaica, Uganda, Thailand and Canada, five outlets in two days): with no place in the
 * headline it gets no pin, like league football above.
 */
const NO_PLACE_OUTAGE = /\b(?:global|worldwide|world-wide)\s+(?:\w+\s+){0,2}(?:outage|disruption)s?\b|\b(?:microsoft|outlook|office 365|microsoft 365|azure|aws|amazon web services|cloudflare|google cloud|gmail|youtube|whatsapp|chatgpt)\s+(?:\w+\s+){0,2}(?:outage|disrupt\w*)|\boutage\b[^.]{0,60}\b(?:worldwide|globally|around the world)\b|\b(?:ca[ií]da|apag[oó]n|interrupci[oó]n|falla|queda|falha|apag[aã]o|panne|coupure)\s+(?:global|mundial|mondiale)\b/i

/**
 * Countries whose own Congress the English-language press calls just "Congress": India's and Nepal's
 * parties, the Philippines' legislature and Latin America's congresses
 */
const OWN_CONGRESS = new Set(['IN', 'NP', 'PH', 'MX', 'GT', 'HN', 'DO', 'CO', 'PE', 'EC', 'BO', 'CL', 'AR', 'PY'])

/**
 * A fixture headline ("Villarreal vs. PSG", "Everton v Chelsea"): two clubs, so a city found only in
 * the summary is one team's, not where the story is (Nov 3, 2026: "Where to watch Villarreal vs. PSG"
 * sat in Paris because the summary said Paris Saint-Germain)
 */
const FIXTURE_HEADLINE = /\S\s(?:vs?\.?|contra|frente a|gegen|contre)\s+\p{Lu}/u

/**
 * Leaders' names among the hints. Two countries' leaders in one headline with no place named are a meeting or a quarrel
 * between them, not a place (Nov 19, 2026: "Xi-Trump-Putin summit seen as more optics than outcomes" in Japan Today and
 * "Trump tells Putin of long-standing ties at APEC" in Nikkei Asia sat in Moscow, the first of them on the list; the
 * summit was in Shenzhen).
 */
const LEADER_HINTS = new Set(['putin', 'xi jinping', 'trump', 'biden', 'modi', 'macron', 'netanyahu', 'erdogan', 'lula', 'maduro', 'kim jong', 'abe'])

/** The hints that match are only leaders' names, of two or more countries */
function leadersOnly(lower: string): boolean {
  const countries = new Set<string>()
  for (const { keywords, geo } of GEO_HINTS) {
    const hit = keywords.filter(kw => hintMatches(lower, kw))
    if (hit.length === 0) continue
    if (!hit.every(kw => LEADER_HINTS.has(kw))) return false
    countries.add(geo.code ?? geo.name)
  }
  return countries.size >= 2
}

function fromHints(text: string, homeCountry?: string, national = false): InferredGeo | null {
  const lower = text.toLowerCase()
  if (leadersOnly(lower)) return null
  for (const { keywords, geo } of GEO_HINTS) {
    if (geo.code === 'RU' && homeCountry === 'UA' && !RUSSIA_NOUN.test(lower)) continue
    // A bare "Congress" from a national outlet of a country with its own is that one (Oct 30, 2026: The Hindu's
    // "Cyclone Arnab: Congress says Centre must lead ... relief" sat in Washington).
    // Any Indian outlet's too (Dec 12, 2026: Deccan Chronicle's "Subhash Slams Rahul Gandhi's UP Poll Campaign, Questions
    // Congress's Credibility" sat in Washington): a US Congress story names the US, a senator or the capital as well
    const words = geo.code === 'US' && (national ? OWN_CONGRESS.has(homeCountry ?? '') : homeCountry === 'IN') ? keywords.filter(kw => kw !== 'congress') : keywords
    if (words.some(kw => hintMatches(lower, kw))) {
      return { lat: geo.lat, lng: geo.lng, locationName: geo.name, countryCode: geo.code ?? null }
    }
  }
  return null
}

function fromPlace(text: string): InferredGeo | null {
  const place = placeFromText(text)
  return place.point && place.lat !== undefined && place.lng !== undefined
    ? { lat: place.lat, lng: place.lng, locationName: place.name ?? null, countryCode: place.countryCode ?? null }
    : null
}

/** The outlet's own country's town of the same name as the place found in the text (geo.ts homeTwinPlace) */
function fromTwin(text: string, source: NewsSource, named: InferredGeo | null): InferredGeo | null {
  if (!named || named.countryCode === source.countryCode) return null
  const found = findGazetteerPlace(text)
  // not when the text names the other place's country: a Dominican outlet's "cineasta chileno ... Santiago" is Chile's
  if (!found || mentionedCountries(text).includes(found.coords.country)) return null
  const place = homeTwinPlace(text, source.countryCode, found.place)
  return place?.point && place.lat !== undefined && place.lng !== undefined
    ? { lat: place.lat, lng: place.lng, locationName: place.name ?? null, countryCode: place.countryCode ?? null }
    : null
}

/** A home-only town of a country the text names by name (geo.ts namedCountryHomePlace): "Rosario, Argentina" */
function fromNamedCountry(text: string): InferredGeo | null {
  const place = namedCountryHomePlace(text)
  return place?.point && place.lat !== undefined && place.lng !== undefined
    ? { lat: place.lat, lng: place.lng, locationName: place.name ?? null, countryCode: place.countryCode ?? null }
    : null
}

/**
 * A match or stadium story whose headline names no place and whose summary says where it was played ("in Tromsø",
 * "at Anfield"): the venue, not the outlet's home (Nov 8, 2026: Vanguard's "Fan rushed to hospital after stadium
 * stand collapses during Bodo/Glimt match" sat in Lagos; its summary put it in Tromsø). Only a town found in the
 * summary after "in" or "at", so a player's home town or a club's name doesn't move a story.
 */
const SPORTS_VENUE_TOPIC = /\b(?:match|stadium|stands?|fixture|derby|pitch|kick-?off|fans?)\b/i
export function sportsVenue(title: string, body: string): InferredGeo | null {
  if (!SPORTS_VENUE_TOPIC.test(title)) return null
  const place = fromPlace(body)
  if (!place?.locationName) return null
  const name = place.locationName.split(',')[0]!.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\b(?:in|at)\\s+(?:the\\s+)?${name}(?![\\p{L}])`, 'iu').test(body) ? place : null
}

/**
 * A place in a national outlet's own country that its summary names, when its headline names none (Nov 7, 2026: of 120
 * random stories pinned at a spot, 9 sat at the outlet's home though the summary named the town, among them the
 * Windhoek Observer's "The Swakopmund town hall meeting" and the Friday Times' "Upper Swat district of Khyber
 * Pakhtunkhwa"). Never another country's: a place abroad anywhere in the summary misplaced 1 in 8 placeless headlines
 * (Oct 30, 2026, M57).
 */
function ownPlace(text: string, source: NewsSource): InferredGeo | null {
  const place = placeInCountry(text, source.countryCode)
  // not the territory its home is written with ("Guam" for "Hagåtña, Guam")
  const around = (source.defaultLocation ?? '').toLowerCase().split(/,\s*/).slice(1)
  return place?.point && place.lat !== undefined && place.lng !== undefined && !around.includes((place.name ?? '').toLowerCase())
    ? { lat: place.lat, lng: place.lng, locationName: place.name ?? null, countryCode: place.countryCode ?? null }
    : fromHome(text, source)
}

/** A result between two sides: "Japan stun Brazil 3-2", "Wales defeat All Blacks", "India beat Pakistan" */
const RESULT_HEADLINE = /\s(?:beats?|stuns?|defeats?|edges?|thrash(?:es)?|downs?|sinks?|shocks?|upsets?|routs?|crush(?:es)?|overcomes?|vence|derrota|golea|bat|schlägt)\s+(?:y\s+\p{L}+\s+)?(?:(?:a|al)\s+)?\p{Lu}/u
/** Words that make a "X beats Y" headline a match, not a strike or a sinking: a score, a competition, a Spanish result verb */
const SPORT_RESULT = /\d\s*[-–]\s*\d|\b(?:match|game|cup|league|qualifier|friendly|goals?|tournament|final|semi-?final|rugby|cricket|football|soccer|basketball|volleyball|tennis|partido|copa|mundial|goles?|fútbol|amistoso|humilla|golea|vence|derrota)\b/i
/** The place a summary says a match was played "in" or "at" (as sportsVenue, without needing a stadium word) */
function playedIn(body: string): InferredGeo | null {
  const place = fromPlace(body)
  if (!place?.locationName) return null
  const name = place.locationName.split(',')[0]!.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\b(?:in|at)\\s+(?:the\\s+)?${name}(?![\\p{L}])`, 'iu').test(body) ? place : null
}

/** A town only its own country's outlets are read for (geo.ts homePlaceFromText): "Mandeville" in a Jamaican outlet */
function fromHome(text: string, source: NewsSource): InferredGeo | null {
  const place = homePlaceFromText(text, source.countryCode)
  return place?.point && place.lat !== undefined && place.lng !== undefined
    ? { lat: place.lat, lng: place.lng, locationName: place.name ?? null, countryCode: place.countryCode ?? null }
    : null
}

/** One capitalised word of a dateline's place: "PARIS", "Kathmandu", "Bukit", "Abu", "D.C." */
const DATELINE_WORD = "\\p{Lu}[\\p{L}'’.-]*"
/**
 * A summary's dateline: one to four capitalised words, maybe ", Kenya", maybe
 * "(Reuters)", then a colon, a dash or ", October 30" (the month is checked in code).
 */
const DATELINE = new RegExp(
  `^\\s*(${DATELINE_WORD}(?:\\s+${DATELINE_WORD}){0,3}(?:,\\s*${DATELINE_WORD}(?:\\s+${DATELINE_WORD}){0,2})?)` +
  `\\s*(?:\\([^)]{1,40}\\)\\s*)?` +
  `(?::|\\s[—–-]{1,2}\\s|[—–]|,\\s*(\\p{L}+)\\.?\\s+\\d{1,2}\\b)`, 'u')
const MONTH = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i

/**
 * The place a summary's dateline names: "PARIS:", "Mumbai:", "NAIROBI, Kenya —",
 * "TOKYO (Kyodo) -", "Kathmandu, October 30". Only when every word before the
 * mark is a place name ("Opinion:", "Victoria Beckham —" are not).
 */
export function datelinePlace(text: string): InferredGeo | null {
  const m = DATELINE.exec(text)
  if (!m?.[1]) return null
  if (m[2] && !MONTH.test(m[2])) return null
  const { rest } = splitPlaces(m[1])
  if (rest.replace(/[\s,.'’-]+/g, '') !== '') return null
  return fromPlace(m[1])
}

/**
 * Where a news story is: the feed's own point for it (GDACS gives each
 * alert's coordinates), else a place its headline names (any city in the
 * gazetteer or any country, by its capital), else a leader or institution
 * it names ("Kremlin", "Modi"), else the same in its summary, else the
 * outlet's home for national outlets (HOME_PIN_SOURCES), else no pin.
 */
export function inferGeo(
  title:       string,
  description: string,
  source:      NewsSource,
  point?:      { lat: number; lng: number } | null,
): InferredGeo {
  // A Brazzaville outlet's "Congo", a Mauritian outlet's "Maurice" (geo.ts, withHomeNames; Oct 21, 2026), and
  // places named in the feed's own language: "Wien", "Rusiji", "Mali i Zi" (local-names.ts; Oct 31, 2026); not the
  // country an embassy or envoy is from ("Chinese Embassy Pledges More Support for Vulnerable Communities" is Uganda's;
  // geo.ts withoutEnvoyCountries, Nov 7, 2026); nor a title's place, or a place joined to who backs, runs or flags
  // something ("Duchess of Edinburgh due Monday", "Pakistan-based group", "Liberia-flagged tanker"; geo.ts
  // withoutNonPlaceNames, Nov 8, 2026)
  // ...nor the site's own name after a bar ("... | Arkansas Democrat Gazette"; geo.ts withoutSiteSuffix, Nov 14, 2026)
  title = withoutSiteSuffix(title)
  // (a country the headline names only in passing, "Moving Toward U.S. Border", "ahead of China visit", "Air Serbia",
  // is blanked out too: geo.ts passingSpans, Nov 14, 2026)
  const [head, body] = withoutNonPlaceNames(
    withoutEnvoyCountries(withLocalNames(withHomeNames(title, source.countryCode), source.language)),
    withoutEnvoyCountries(withLocalNames(withHomeNames(description, source.countryCode), source.language)),
    source.countryCode,
  )
  if (point) {
    const named = fromPlace(head)
    return { lat: point.lat, lng: point.lng, locationName: named?.locationName ?? null, countryCode: named?.countryCode ?? null }
  }
  // A town its own country's outlets name that is also a word, a person or another country's place ("Mandeville",
  // "Kingston"; geo.ts homePlaceFromText, Nov 6, 2026), when the headline names no other place, or names only its own
  // country ("Liberia: Lofa County University President ..."); before a leader or an institution it names
  const named = fromPlace(head)
  const home = !named || (named.countryCode === source.countryCode && !findGazetteerPlace(head)) ? fromHome(head, source) : null
  // ...and any outlet's, when the headline names the town's country and no other place ("Floods in Rosario, Argentina")
  const ofNamed = !home && named && !findGazetteerPlace(head) ? fromNamedCountry(head) : null
  // ...and its own country's town of the same name before another country's ("Los Ángeles" in a Chilean outlet)
  const twin = fromTwin(head, source, named)
  const fromHead = twin ?? home ?? ofNamed ?? named ?? fromHints(head, source.countryCode, HOME_PIN_SOURCES.has(source.id))
  // Two national sides ("Germany v Serbia"): the match is in neither country (Nov 13, 2026: it sat at Berlin)
  if (fromHead && FIXTURE_HEADLINE.test(head) && new Set(mentionedCountries(head)).size >= 2) {
    return { lat: null, lng: null, locationName: null, countryCode: null }
  }
  // AllAfrica files each story under its country, named first: "Malawi: 'Ngora Has No Power to Deregister HRDC'" is
  // Malawi's NGO regulator, not Uganda's Ngora district (Nov 6, 2026); another country's place there is a name
  const filedUnder = source.id === 'allafrica' ? /^([^:]{3,40}):\s/.exec(title)?.[1] : undefined
  if (filedUnder && fromHead && !findGazetteerPlace(filedUnder)) {
    const countries = mentionedCountries(filedUnder)
    if (countries.length === 1 && fromHead.countryCode !== countries[0]) return fromPlace(filedUnder) ?? fromHead
  }
  // A government's press office tells of its own country's day, also when a visitor's country is named: "His
  // Majesty receives in audience His Majesty The Sultan of Oman" and "Crown Prince Receives Outgoing High
  // Commissioner Islamic Republic Of Pakistan" (Brunei's PMO) sat in Muscat and Islamabad (Nov 5, 2026, plan Q10:
  // 5 of the office's 10 newest stories); a trip abroad ("President Simina Meets with JICA President in Tokyo")
  // goes where it names
  if (fromHead && fromHead.countryCode !== source.countryCode && PRESS_OFFICES.has(source.id)
    && (HOSTING_WORDS.test(head) || mentionedCountries(head).includes(source.countryCode))) {
    return { lat: source.defaultLat, lng: source.defaultLng, locationName: source.defaultLocation, countryCode: source.countryCode }
  }
  // Two national sides and a result ("Japan stun Brazil 3-2"): where the summary says it was played ("in Singapore"),
  // not the side named first (Nov 14, 2026: the Punch's sat in Japan)
  if (fromHead && RESULT_HEADLINE.test(head) && new Set(mentionedCountries(head)).size >= 2) {
    const venue = playedIn(body)
    if (venue && !mentionedCountries(head).includes(venue.countryCode ?? '')) return venue
    // ...and with no venue, and no "at home" to say it was the first side's ground, the match is in neither country
    // (Nov 14, 2026: "Dinamarca golea y humilla a Portugal" sat at Copenhagen)
    // (only for a match: "Israel downs Iranian drones" and "Russia sinks Ukrainian vessel" are war news that keep their pin)
    if (SPORT_RESULT.test(`${head} ${body}`) && !/\bat home\b|\bhome (?:win|soil|crowd|ground|defeat)\b|\ben casa\b|\bde local\b/i.test(body)) {
      return { lat: null, lng: null, locationName: null, countryCode: null }
    }
  }
  if (fromHead) return fromHead
  // A national paper that carries much foreign news (La Tercera, Cooperativa: Chile) pins a placeless story at home
  // only when it names something of its own country and no other (Nov 15, 2026: of their placeless stories, Kast's
  // ratings, Senapred's warnings and a Congress vote are Chile's; Milei, Nvidia and an ATP final are not)
  const ownMarks = HOME_WHEN_NAMED[source.id]
  if (ownMarks && ownMarks.test(`${title} ${description}`)
    && !FOREIGN_ES.test(`${title} ${description}`)
    && mentionedCountries(`${title} ${description}`).every((cc) => cc === source.countryCode)) {
    return datelinePlace(body) ?? ownPlace(body, source)
      ?? { lat: source.defaultLat, lng: source.defaultLng, locationName: source.defaultLocation, countryCode: source.countryCode }
  }
  // A national outlet's story that names no place in its headline is about its own country unless its
  // dateline says otherwise (Oct 30, 2026, M57: a place found anywhere in the summary won before, so
  // Haaretz's column on Netanyahu sat in Washington, a Penang court case in Myanmar, Japan's new
  // prime minister in Beijing and a Khyber Pakhtunkhwa story in Tehran: about 1 in 8 placeless headlines)
  if (HOME_PIN_SOURCES.has(source.id) && !NO_PLACE_TOPIC.test(`${title} ${description}`) && !NO_PLACE_OUTAGE.test(title)) {
    return datelinePlace(body) ?? ownPlace(body, source) ?? sportsVenue(title, body)
      ?? { lat: source.defaultLat, lng: source.defaultLng, locationName: source.defaultLocation, countryCode: source.countryCode }
  }
  if (FIXTURE_HEADLINE.test(title)) return { lat: null, lng: null, locationName: null, countryCode: null }
  // A space outlet's summary names the crew's agencies and countries, not where the story happens: Spaceflight
  // Now's spacewalks at the space station sat in Canada for "Canadian Space Agency astronaut Joshua Kutryk"
  // (Nov 6, 2026), so its stories are placed by their headline only
  if (source.category === 'space') return { lat: null, lng: null, locationName: null, countryCode: null }
  const bodyNamed = fromPlace(body)
  const fromBody = fromTwin(body, source, bodyNamed) ?? (bodyNamed && !findGazetteerPlace(body) ? fromNamedCountry(body) : null)
    ?? bodyNamed ?? fromHints(body, source.countryCode)
  // A holiday piece that tells where the holiday began ("Jesus was born in Bethlehem, Palestine") is not about that place:
  // Arthosuchak's "বড়দিন" (Christmas) sat in Palestine (Dec 25, 2026); it goes to the outlet's own country
  if (fromBody && HOLIDAY_HEADLINE.test(title) && (fromBody.countryCode === 'PS' || fromBody.countryCode === 'IL')
    && source.countryCode && source.countryCode !== fromBody.countryCode) {
    return { lat: source.defaultLat, lng: source.defaultLng, locationName: source.defaultLocation, countryCode: source.countryCode }
  }
  if (fromBody) return fromBody
  // A place named in the feed's own language that the rules above don't read (Nov 28, 2026): only for a story that would
  // otherwise get no pin, so no pin moves
  return ownLanguagePlace(title, description, source) ?? { lat: null, lng: null, locationName: null, countryCode: null }
}

/**
 * A Hindi outlet's story where its web address files it ("/local/uttar-pradesh/jalaun/...", "/jhabua-news/..."), when its words
 * name no place, only India, or one in another state or country (Dec 16, 2026; hindi-places.ts hindiFiledPlace has the counts).
 * Those outlets' local headlines name a village or nothing: 41% of their stories had no country, 21% with the address.
 * A town the words name within 100 km stays: it is the same spot on a map of the world, and an outlet's nearest office also files
 * what happens across the state line ("चिनाकुड़ी खदान हादसा", at Asansol, under Dhanbad).
 * Dec 16, 2026, evening (Devon, 5:32 PM ET): the Kannada, Malayalam, Marathi and Gujarati papers too, by the same addresses
 * and their own ("vijayavani.net/district/...", "mathrubhumi.com/thrissur/...", "esakal.com/pune/...",
 * "divyabhaskar.co.in/local/gujarat/..."; hindi-places.ts regionalFiledPlace). In a Dec 16 sample, 80 of their 132 stories
 * with no country had the district in the address. Telugu and Tamil the same night (eenadu.net, andhrajyothy.com, ntnews.com,
 * dinamalar.com, dinakaran.com, dinamani.com and others).
 * Dec 18, 2026 (Devon, 7:38 AM ET: "Proceed", the Bengali place names fix): the Bengali papers' pages for Kolkata, West Bengal
 * and its districts, India and Bangladesh (hindi-places.ts bengaliFiledPlace), only where the words name no place, or only
 * the country or the state the address names.
 */
const ADDRESS_LANGUAGES = new Set(['kn', 'ml', 'mr', 'gu', 'te', 'ta', 'bn'])
export function filedPlace(named: InferredGeo, title: string, link: string | undefined, source: NewsSource): InferredGeo {
  const language = (source.language ?? '').split('-')[0]!
  if (!link || (language !== 'hi' && !ADDRESS_LANGUAGES.has(language))) return named
  const filed = language === 'hi' ? hindiFiledPlace(title, link, named.locationName, named.countryCode)
    : language === 'bn' ? bengaliFiledPlace(link, named.locationName, named.countryCode)
      : regionalFiledPlace(link, named.locationName, named.countryCode)
  const there = filed && fromPlace(filed.as)
  if (!there) return named
  if (filed.overTown && named.lat !== null && named.lng !== null && there.lat !== null && there.lng !== null
    && Math.hypot(named.lat - there.lat, (named.lng - there.lng) * Math.cos(named.lat * Math.PI / 180)) * 111 < 100) return named
  return there
}

/**
 * Taiwan's counties that cjk-places.ts leaves out, for the pins of Taiwan's outlets only ("连江" is also a county of
 * Fujian): Yilan and Nantou by their county seats, which the gazetteer doesn't hold, Lienchiang as the Matsu Islands
 */
const TAIWAN_MORE: Array<[RegExp, InferredGeo]> = [
  [/宜蘭|宜兰/u, { lat: 24.757, lng: 121.753, locationName: 'Yilan, Taiwan', countryCode: 'TW' }],
  [/南投/u, { lat: 23.916, lng: 120.684, locationName: 'Nantou, Taiwan', countryCode: 'TW' }],
  [/連江縣|馬祖/u, { lat: 26.16, lng: 119.95, locationName: 'Matsu Islands', countryCode: 'TW' }],
  [/竹北/u, { lat: 24.8333, lng: 121.0119, locationName: 'Zhubei', countryCode: 'TW' }],
]
/** A headline about the whole country: its summary's places are examples, not where the story is ("全国多地气温将迎来大回暖") */
const NATIONWIDE_CJK = /全国|全國|全台|全臺|全韓|全国各地|전국/u

/**
 * The places a text in another language than English names in its own language, where the rules above don't read
 * them: the cities and provinces of Chinese, Japanese and Korean (cjk-places.ts), Taiwan's other counties, and, from
 * the name table (world-names.ts: Wikidata's names in every language WorldPulse reads), the cities of 300,000 people
 * or more and the heads of state and government of the outlet's own country.
 *
 * Not the table's countries, nor a city or leader abroad: hand-checking 60 such new pins on Nov 28, 2026, the CJK
 * places were right 27 times in 28, but the table's countries only 7 times in 17 among the stories the rules leave
 * unplaced: a word that is also a name ("La Russa", Freddy "Germanos", "Libertadores da América"), a word that is also a
 * place (Arabic "مالي", financial, as Mali; Korean "기자", reporter, as Giza) or a country named in passing (a
 * telegram to Albania's president, Polish-made meat in a Latvian inspection, an Afghan arrested in Kolkata).
 */
function placesNamedIn(text: string, lang: string, source: NewsSource): Array<InferredGeo & { city: boolean }> {
  const found: Array<InferredGeo & { city: boolean }> = []
  const cjk = lang === 'zh' || lang === 'ja' || lang === 'ko'
  if (cjk) {
    for (const name of cjkPlaces(text)) {
      const place = fromPlace(name)
      if (place?.lat != null && place.lng != null) found.push({ ...place, city: true })
    }
    if (lang === 'zh' && source.countryCode === 'TW') {
      for (const [re, place] of TAIWAN_MORE) if (re.test(text)) found.push({ ...place, city: true })
    }
  }
  for (const n of namesInTitle(text, lang)) {
    // (Chinese, Japanese and Korean cities only by cjk-places.ts, which reads "千葉" only with its 県 or 市: the table's
    // "千葉" pinned the skater Chiba Mone's NHK Trophy at Chiba); Hindi's are read above, with the words around them
    // (hindi-places.ts, Dec 16, 2026: the table read "सूरत", face, as Surat and "कल्याण", welfare, as Kalyan)
    const usable = n.kind === 'person' || (n.kind === 'city' && !cjk && lang !== 'hi')
    if (!usable) continue
    const place = n.kind === 'city' ? fromPlace(n.name) : fromHints(n.name, source.countryCode)
    if (place?.lat == null || place.lng == null || place.countryCode !== source.countryCode) continue
    found.push({ ...place, city: n.kind === 'city' })
  }
  return found
}

/**
 * The pin for the places placesNamedIn found: none when they lie in two or more countries (a meeting, a match, a
 * quarrel) or are two or more cities of one country with no leader to say it is the country's story; else the one city,
 * or the leader's capital
 */
function onePlace(found: Array<InferredGeo & { city: boolean }>): InferredGeo | null {
  if (found.length === 0 || new Set(found.map(p => p.countryCode)).size !== 1) return null
  const cities = [...new Map(found.filter(p => p.city).map(p => [p.locationName, p])).values()]
  const chosen = cities.length === 1 ? cities[0] : cities.length === 0 ? found[0] : undefined
  return chosen ? { lat: chosen.lat, lng: chosen.lng, locationName: chosen.locationName, countryCode: chosen.countryCode } : null
}

/**
 * A place a story in another language than English names in its own language: the headline's, else the summary's
 * unless the headline is about the whole country (Nov 28, 2026: of the newest 1,000 verified stories, 453 had no pin,
 * nearly all in the 62 languages added on Nov 18 and 19, whose places the rules above read only in part)
 */
function ownLanguagePlace(title: string, description: string, source: NewsSource): InferredGeo | null {
  const lang = (source.language ?? '').toLowerCase().split('-')[0] ?? ''
  if (!lang || lang === 'en' || !source.countryCode) return null
  const inTitle = placesNamedIn(title, lang, source)
  if (inTitle.length > 0) return onePlace(inTitle)
  if (!description || NATIONWIDE_CJK.test(title)) return null
  return onePlace(placesNamedIn(description, lang, source))
}

// ─── SIGNAL CREATION ──────────────────────────────────────────────────────────

/**
 * A shopping page, not news: coupon and promo codes, gift guides, product
 * galleries (Oct 11, 2026: Wired's feed sent "eBay Coupons: 20% Off in
 * October 2026" and "Best Lego Gifts for Brick Builders").
 */
export function isShoppingItem(item: Pick<FeedItem, 'title' | 'link'>): boolean {
  const title = item.title ?? ''
  const link  = (item.link ?? '').replace(/^https?:\/\/[^/]+/i, '')
  return /\b(?:promo|coupon|discount)\s+codes?\b|\bgift\s+guides?\b|\bcoupons\b.*\b(?:off|codes?|deals?)\b/i.test(title)
    || /\/(?:gallery|coupons?|deals|shopping|gift-guides?)\//i.test(link)
    || /(?:promo-codes?|coupon-codes?|discount-codes?|gifts-for)/i.test(link)
}

/**
 * A press office's notice, not news: media advisories, accreditation,
 * schedules and agendas, press briefing announcements (Oct 20, 2026: the
 * Council of the EU's feed sends "Media advisory - Accreditation for the
 * Special European Council" and "Weekly schedule of President António Costa"
 * beside its decisions)
 */
export function isPressNotice(item: Pick<FeedItem, 'title'>): boolean {
  const title = item.title ?? ''
  return /^\s*(?:media advisory|press briefing|forward look|weekly schedule|agenda highlights|background brief|provisional agenda)\b/i.test(title)
    || /\baccreditation (?:is )?(?:now )?open\b|\baccreditation requirements\b|\b(?:one-year|annual) (?:press )?badge\b/i.test(title)
}

/**
 * A headline for an item that has none, from its summary as plain text (feedText): the summary's first sentence (20 to
 * 200 characters), or the whole summary when it is that short and has no sentence end; '' when there is nothing to use
 * (Dec 13, 2026: an untitled post isn't a report, and "<outlet> — news item" stood in for its headline until then)
 */
export function summaryHeadline(text: string): string {
  const plain = cleanSummary(text || '').replace(/\s+/g, ' ').trim()
  const first = /^(.{20,200}?[.!?…])(?=\s|$)/u.exec(plain)?.[1]
  if (first) return first
  return plain.length >= 20 && plain.length <= 200 ? plain : ''
}

/** An obituary: from an obituaries section (or Legacy.com), or titled as one */
export function isObituary(item: Pick<FeedItem, 'title' | 'link'>): boolean {
  return /\/(?:obituaries|obituary|obits?)\//i.test(item.link ?? '')
    || /(?:^|\.)legacy\.com\//i.test((item.link ?? '').replace(/^https?:\/\//, ''))
    || /^\s*(?:obituary|obituaries|obit)\b/i.test(item.title ?? '')
}

async function processItem(
  db:       Knex,
  redis:    Redis,
  producer: Producer | null | undefined,
  source:   NewsSource,
  item:     FeedItem,
): Promise<'created' | 'stale' | 'none'> {
  if (!item.title && !item.link) return 'none'

  const key  = newsRedisKey(source.id, item.link || item.title)
  const seen = await redis.get(key)
  if (seen) return 'none'

  // An old story the feed still lists (or a backlog): remember it, don't post it
  if (isStaleItem(item.pubDate)) {
    await redis.setex(key, DEDUP_TTL_S, '1')
    return 'stale'
  }

  // Death notices from a local paper's obituaries section aren't world news
  // (Oct 11, 2026: "Frank J. Mauro", pinned in New York as health/high)
  if (isObituary(item)) {
    await redis.setex(key, DEDUP_TTL_S, '1')
    return 'none'
  }
  if (isShoppingItem(item) || isPressNotice(item)) {
    await redis.setex(key, DEDUP_TTL_S, '1')
    return 'none'
  }

  // The description as plain text: feeds send HTML, some of it encoded
  // ("&lt;p&gt;"), and its links and attributes aren't the story's words
  const text        = item.description ? feedText(item.description) : ''

  // GDACS alerts: severity from the alert level, a readable earthquake headline
  const alert       = source.id === 'gdacs' ? gdacsAlertLevel(item.title, item.alertLevel) : null
  const gdacs       = source.id === 'gdacs' ? tidyGdacsTitle(decodeEntities(item.title)) : null
  // An item without a headline takes its summary's first sentence; with neither it isn't a report, and is remembered
  // as read (until Dec 13, 2026 it was stored as "<outlet> — news item": GBN's untitled post of Dec 12)
  const title       = ((gdacs?.title ?? decodeEntities(item.title)).trim() || summaryHeadline(text)).slice(0, 500)
  if (!title) {
    await redis.setex(key, DEDUP_TTL_S, '1')
    return 'none'
  }
  const category    = detectNewsCategory(item.title, text, source.category, source.language)
  const severity    = alert ? gdacsSeverity(alert) : detectNewsSeverity(decodeEntities(item.title), text, category, source.language)
  // (the story's own words: a WordPress footer's "appeared first on BENIN WEB TV" named Benin for the outlet's world news)
  const found       = filedPlace(inferGeo(item.title, cleanSummary(text), source, item.point), item.title, item.link, source)
  const geo         = gdacs?.place && !found.locationName ? { ...found, locationName: gdacs.place } : found

  const eventTime = eventTimeOf(item.pubDate)

  // The article's own words, or none when they only repeat the headline. The
  // outlet, its reliability and bias are on the signal (its source and the
  // state-media tag), not in the summary: until Oct 11, 2026 a note there
  // ("Source: X (reliability: 76%, bias: center).") read as the story's score.
  const description = text ? clipText(cleanSummary(text), 600) : ''
  const summary = repeatsTitle(description, title) ? null : description

  const tags = [
    'news', 'rss', source.id, source.countryCode.toLowerCase(),
    category, severity,
    ...(source.id === 'gdacs' ? gdacsTags(item.title) : source.extraTags),
    ...(source.biasLabel === 'state-media' ? ['state-media'] : []),
  ]

  try {
    const signal = await insertAndCorrelate({
      title,
      summary,
      category,
      severity,
      status:            'pending',
      reliability_score: source.reliability,
      source_count:      1,
      source_ids:        [],
      original_urls:     item.link ? [item.link] : [],
      location:          geo.lat !== null && geo.lng !== null ? db.raw('ST_MakePoint(?, ?)', [geo.lng, geo.lat]) : null,
      location_name:     geo.locationName,
      country_code:      geo.countryCode ?? null,
      region:            null,
      tags,
      language:          source.language,
      event_time:        eventTime,
    }, { lat: geo.lat, lng: geo.lng, sourceId: source.id, articleUrl: item.link || null })

    await redis.setex(key, DEDUP_TTL_S, '1')

    // (a skipped duplicate has no id: nothing to announce)
    if (signal?.id && producer) {
      await producer.send({
        topic:    'signals.verified',
        messages: [{
          key:   category,
          value: JSON.stringify({
            event:   'signal.new',
            payload: signal,
            filter:  { category, severity },
          }),
        }],
      }).catch(() => {})
    }

    return 'created'
  } catch (err) {
    // Expected for dedup constraint violations
    log.debug({ err, sourceId: source.id, title }, 'news-rss signal skipped (likely duplicate)')
    return 'none'
  }
}

// ─── REPAIR: PINS AT AN OUTLET'S OFFICE ──────────────────────────────────────

/**
 * Re-pins the past week's RSS signals that sit at their outlet's home
 * (Oct 11, 2026; see HOME_PIN_SOURCES): at the place the headline or summary
 * names, else at the home for national outlets, else no pin. GDACS alerts
 * also get their alert level's severity and a readable earthquake headline.
 * Bounded (5,000 rows) and idempotent: a row is changed only when the answer
 * differs, and a moved row no longer sits at a home.
 */
export async function repinNewsHomePins(db: Knex): Promise<{ moved: number; cleared: number; retitled: number }> {
  const homes = [...new Set(NEWS_SOURCE_REGISTRY.map(src => src.defaultLocation))]
  const found = await db.raw(
    `SELECT id, title, summary, tags, location_name, severity::text AS severity
       FROM signals
      WHERE created_at > NOW() - INTERVAL '7 days'
        AND tags @> ARRAY['rss']::text[]
        AND location_name = ANY(?::text[])
      ORDER BY created_at DESC
      LIMIT 5000`,
    [homes],
  )
  const rows = ((found as { rows?: Array<{ id: string; title: string | null; summary: string | null; tags: unknown; location_name: string; severity: string }> })?.rows ?? [])
  const byId = new Map(NEWS_SOURCE_REGISTRY.map(src => [src.id, src]))
  const totals = { moved: 0, cleared: 0, retitled: 0 }
  for (const row of rows) {
    const tags = Array.isArray(row.tags) ? row.tags.map(String) : []
    const source = tags.map(t => byId.get(t)).find((src): src is NewsSource => src !== undefined)
    if (!source || row.location_name !== source.defaultLocation || typeof row.title !== 'string') continue

    const summary = (row.summary ?? '').split(/\s+Source: /)[0] ?? ''
    const changes: Record<string, unknown> = {}
    if (source.id === 'gdacs') {
      const tidy = tidyGdacsTitle(decodeEntities(row.title))
      if (tidy.title !== row.title) changes.title = tidy.title
      const level = gdacsAlertLevel(row.title)
      if (level && gdacsSeverity(level) !== row.severity) changes.severity = gdacsSeverity(level)
    }
    const geo = inferGeo(row.title, summary, source)
    const atHome = geo.lat === source.defaultLat && geo.lng === source.defaultLng && geo.locationName === row.location_name
    if (!atHome) {
      changes.location      = geo.lat !== null && geo.lng !== null ? db.raw('ST_MakePoint(?, ?)', [geo.lng, geo.lat]) : null
      changes.location_name = geo.locationName
      changes.country_code  = geo.countryCode
    }
    if (Object.keys(changes).length === 0) continue
    await db('signals').where('id', row.id).update(changes)
    if (!atHome) { if (geo.lat === null) totals.cleared++; else totals.moved++ }
    if (changes.title) totals.retitled++
  }
  return totals
}

// ─── FEED FAILURES ───────────────────────────────────────────────────────────

const failKey  = (sourceId: string) => `news-rss:fail:${sourceId}`
const pauseKey = (sourceId: string) => `news-rss:pause:${sourceId}`
const whyKey   = (sourceId: string) => `news-rss:why:${sourceId}`

/**
 * Why a poll failed, as a fixed phrase for /ops-status.json and HQ (Oct 17,
 * 2026: the failing list said only "news feed", so nobody could tell a site
 * that turns our server away from a feed that moved). Never the raw error,
 * which carries the address.
 */
export function feedFailureWhy(reason: string): string {
  const r = reason.replace(/https?:\/\/\S+/g, '').toLowerCase()   // the address could match a word below
  // Dec 5, 2026 (Devon, "1 go"): "malformed answer" alone couldn't say why Node's HTTP reader turns
  // En Segundos away on the server, or whether we can fix that on our side. The reader's own words
  // follow, with where it stopped (feedErrorText): letters, digits and hyphens only, so never an
  // address. Checked first, so a header's name can't match a word below
  const parse = r.indexOf('parse error')
  if (parse !== -1) {
    const words = r.slice(parse + 'parse error'.length).replace(/['’`]/g, '').replace(/[^a-z0-9-]+/g, ' ').trim().slice(0, 100).trim()
    return words ? `malformed answer (${words})` : 'malformed answer'
  }
  const status = /\bhttp (\d{3})\b/.exec(r)?.[1]
  if (status === '401' || status === '403' || status === '429') return `turned away (${status})`
  if (status === '404' || status === '410') return `feed gone (${status})`
  if (status) return `answered ${status}`
  if (r.includes('timeout') || r.includes('timed out') || r.includes('etimedout')) return 'timed out'
  if (r.includes('enotfound') || r.includes('eai_again')) return 'address not found'
  if (r.includes('econnreset') || r.includes('socket hang up') || r.includes('epipe')) return 'connection cut'
  if (r.includes('econnrefused')) return 'connection refused'
  if (r.includes('cert') || r.includes('ssl') || r.includes('tls')) return 'certificate problem'
  // Dec 3, 2026: nine feeds said only "other error". zlib's own words for an answer that says it is
  // compressed and isn't (En Segundos labels plain XML "gzip"), and for one cut off halfway
  if (r.includes('incorrect header check') || r.includes('invalid block type') || r.includes('unknown compression method') || r.includes('decompression failed')) return 'bad compression'
  if (r.includes('unexpected end of file')) return 'cut off mid-answer'
  if (r.includes('no items')) return 'not a feed (bot check or moved)'
  if (r.includes('empty response')) return 'empty answer'
  if (r.includes('redirect')) return 'redirect problem'
  if (r.includes('over ') && r.includes('bytes')) return 'too large'
  return 'other error'
}

/**
 * A failed poll's error as text for feedFailureWhy. Dec 5, 2026 (Devon, "1 go"): when Node's HTTP
 * reader won't accept an answer ("Parse Error: ..."), the error also holds the piece it read and
 * where in it the reader stopped. Name that place: the status line, a header (its name, never its
 * value) or the body. Any other error is its message, as before
 */
export function feedErrorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err)
  const { rawPacket, bytesParsed } = err as Error & { rawPacket?: unknown; bytesParsed?: unknown }
  if (!/^parse error/i.test(err.message) || !Buffer.isBuffer(rawPacket) || typeof bytesParsed !== 'number') return err.message
  const raw = rawPacket.toString('latin1')
  if (!raw.startsWith('HTTP/')) return err.message      // a later piece of the answer: nothing to place it by
  const at = Math.max(0, Math.min(bytesParsed, raw.length))
  const blank = /\r?\n\r?\n/.exec(raw)
  if (blank && at >= blank.index + blank[0].length) return `${err.message} in the body`
  const line = raw.lastIndexOf('\n', at - 1) + 1
  if (line === 0) return `${err.message} in the status line`
  const name = /^[A-Za-z0-9-]{1,40}/.exec(raw.slice(line))?.[0]
  return `${err.message} in ${name ? `header ${name.toLowerCase()}` : 'the headers'}`
}

export async function feedPaused(redis: Redis, sourceId: string): Promise<boolean> {
  try {
    return (await redis.exists(pauseKey(sourceId))) > 0
  } catch {
    return false
  }
}

/**
 * Count a failed poll. After FAILS_BEFORE_PAUSE in a row the feed is paused for
 * PAUSE_S, then tried once per pause until it works again. Every failure logs
 * the same message, so the pipeline stats can count them across feeds.
 */
export async function noteFeedFailure(
  redis:     Redis,
  source:    Pick<NewsSource, 'id' | 'feedUrl'>,
  sourceLog: Pick<typeof log, 'warn'>,
  reason:    string,
): Promise<void> {
  try {
    const fails = await redis.incr(failKey(source.id))
    await redis.expire(failKey(source.id), 7 * 86_400)
    await redis.set(whyKey(source.id), feedFailureWhy(reason), 'EX', 7 * 86_400)
    if (fails >= FAILS_BEFORE_PAUSE) {
      await redis.set(pauseKey(source.id), '1', 'EX', PAUSE_S)
      sourceLog.warn({ reason, fails, feedUrl: source.feedUrl }, 'News feed paused after repeated failures')
    } else {
      sourceLog.warn({ reason, fails, feedUrl: source.feedUrl }, 'News feed fetch failed')
    }
  } catch {
    sourceLog.warn({ reason, feedUrl: source.feedUrl }, 'News feed fetch failed')
  }
}

/**
 * Paused feeds to try again as soon as the reader starts (Dec 4, 2026). A fix in the reader itself, such as
 * decodeBody's for En Segundos, would otherwise wait out the rest of a 6-hour pause before its first read.
 * Their pauses are lifted at each start; their failure counts stay, so a feed that still fails is paused
 * again after one more try. Take an id out once its feed reads.
 */
export const RETRY_ON_START: ReadonlySet<string> = new Set(['en-segundos-pa'])

export async function retryPausedFeeds(redis: Pick<Redis, 'del'>, ids: Iterable<string>): Promise<number> {
  let lifted = 0
  try {
    for (const id of ids) lifted += await redis.del(pauseKey(id))
  } catch {
    // best effort: the pause runs out on its own
  }
  return lifted
}

export async function clearFeedFailures(redis: Redis, sourceId: string): Promise<void> {
  try {
    await redis.del(failKey(sourceId), whyKey(sourceId))
  } catch {
    // best effort
  }
}

// ─── PARKED FEEDS ────────────────────────────────────────────────────────────
// Nov 5, 2026: six of the 19 failing feeds' sites answer every automated reader
// with a bot check, from any network. Each was read every 30 minutes, counted as
// failing, paused and tried again every 6 hours, for nothing, and kept the
// failing list long enough to hide a feed that had just broken. A parked feed
// (NewsSource.parked) is tried once a day instead, isn't counted as failing,
// and is read as usual for as long as it answers again.

const PARKED_TRY_S   = 86_400                // a parked feed that doesn't answer is tried once a day
const PARKED_WORKS_S = 7 * 86_400            // one that answers is read as usual, for a week from its last answer
const PARKED_SET     = 'news-rss:parked'     // the parked feeds, for /ops-status.json
const parkedTryKey   = (sourceId: string) => `news-rss:parked-try:${sourceId}`
const parkedWorksKey = (sourceId: string) => `news-rss:parked-works:${sourceId}`

/**
 * Whether a parked feed is read now: 'answering' while it answers again (read
 * as usual), 'daily-try' for its one try of the day, otherwise null.
 */
export async function parkedFeedDue(redis: Redis, sourceId: string): Promise<'answering' | 'daily-try' | null> {
  try {
    if ((await redis.exists(parkedWorksKey(sourceId))) > 0) return 'answering'
    return (await redis.set(parkedTryKey(sourceId), '1', 'EX', PARKED_TRY_S, 'NX')) === 'OK' ? 'daily-try' : null
  } catch {
    return null
  }
}

/** A parked feed answered (read it as usual) or didn't (back to once a day). */
export async function noteParkedResult(redis: Redis, sourceId: string, answered: boolean): Promise<void> {
  try {
    if (answered) await redis.set(parkedWorksKey(sourceId), '1', 'EX', PARKED_WORKS_S)
    else await redis.del(parkedWorksKey(sourceId))
  } catch {
    // best effort
  }
}

/**
 * When the poller starts: the parked feeds leave the failing list (their
 * failure counts, pauses and reasons are cleared) and are listed in
 * news-rss:parked for /ops-status.json. Returns how many feeds are parked.
 */
export async function noteParkedFeeds(
  redis:   Redis,
  sources: ReadonlyArray<Pick<NewsSource, 'id' | 'parked'>>,
): Promise<number> {
  const ids = sources.filter(s => s.parked).map(s => s.id)
  try {
    await redis.del(PARKED_SET)
    if (ids.length > 0) await redis.sadd(PARKED_SET, ...ids)
    for (const id of ids) await redis.del(failKey(id), pauseKey(id), whyKey(id))
  } catch {
    // best effort: the next start tries again
  }
  return ids.length
}

/**
 * Forget the failure counts and pauses of feeds that are no longer in the
 * registry. A removed feed is never polled again, so its count would sit in
 * ops-status.json's failing list for a week (Oct 14, 2026: 17 of the 21 feeds
 * listed there had been taken out). Runs when the poller starts, which is every
 * deploy. Returns how many feeds it forgot.
 */
export async function forgetRemovedFeeds(redis: Redis, keep: Iterable<string>): Promise<number> {
  const live = new Set(keep)
  const gone = new Set<string>()
  try {
    for (const prefix of ['news-rss:fail:', 'news-rss:pause:', 'news-rss:why:']) {
      let cursor = '0'
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200)
        cursor = next
        for (const key of keys) {
          const id = key.slice(prefix.length)
          if (live.has(id)) continue
          await redis.del(key)
          gone.add(id)
        }
      } while (cursor !== '0')
    }
  } catch {
    // best effort: a count also expires a week after its feed's last failure
  }
  return gone.size
}

/**
 * Every feed id that left NEWS_SOURCE_REGISTRY from Mar 28 to Dec 4, 2026 (the file's git history). The site's
 * "sources read" is the size of scraper:health:index (scripts/ops-status.sh), which a source joins the first time
 * it reports and which nothing pruned, so a feed taken out of the list went on counting (Dec 4, 2026: Money.pl and
 * AMI English came out and the count stayed at 1,453). Later removals are found by news-rss:registry-ids.
 */
export const REMOVED_FEED_IDS: readonly string[] = [
  'abc-pacific', 'aci-congo', 'africa-report', 'ahram-online', 'ami-mauritania-en', 'anadolu-en', 'animal-politico',
  'ap-news', 'arab-news', 'arab-weekly', 'arctic-today', 'arms-control-today', 'bangkok-post', 'barrons-markets',
  'bleepingcomputer', 'bloomberg-businessweek', 'bnamericas', 'caixin-global', 'chiba-nippo', 'cidrap',
  'clarin-english', 'cnn-markets', 'cnn-world', 'colombia-reports', 'defimedia-mu', 'east-african', 'el-faro',
  'el-nuevo-dia-pr', 'election-guide', 'ethiopia-reporter', 'euractiv', 'eye-radio-ss', 'eyewitness-news-bs', 'fmt-my',
  'foroyaa-gm', 'gazeta-express-xk', 'gdacs-rss', 'georgia-today', 'guam-pdn', 'hellenic-shipping-news', 'hespress-ar',
  'hespress-en', 'hespress-fr', 'hiiraan', 'icc-cpi', 'icc-imb-piracy', 'iceland-monitor', 'iea-news', 'iiss-blog',
  'imf-news', 'imo-news', 'islands-business', 'jakarta-post', 'janes-news', 'jeune-afrique', 'jtm-macau',
  'krebs-on-security', 'kurier-at', 'lancet-rss', 'lawfare-blog', 'le-quotidien-sn', 'liga-net', 'loop-caribbean',
  'lsm-en', 'luxembourg-times-lu', 'maritime-global-security', 'middle-east-eye', 'mixed-migration', 'money-pl',
  'msf-press', 'nasaspaceflight', 'nation-africa-ke', 'national-post', 'nature-news', 'naval-news', 'new-arab',
  'new-eastern-europe', 'news-az', 'nhk-world', 'north-press-agency-en', 'nyasa-times', 'port-technology', 'radii-cn',
  'radio-tamazuj', 'reliefweb-rss', 'reliefweb-updates', 'renewableenergyworld', 'reuters-markets',
  'reuters-markets-wire', 'reuters-world', 'rfi-afrique', 'rfi-chinese', 'rti-en', 'safety4sea', 'spacenews',
  'talcual-ve', 'telegrafi-xk', 'telquel-ma', 'thaiger', 'the-astana-times', 'the-continent', 'the-local-sweden',
  'the-news-lens-intl', 'the-post-ls', 'the-record', 'the-reporter-et', 'the-verge-tech', 'the-wire-india',
  'thestreet-markets', 'tradewinds-news', 'usa-today-world', 'vietnam-news-vna', 'wadr', 'western-standard', 'who-news', 'wion-news',
  'world-bank-news', 'xinhua-en', 'yle-finland',
]

/**
 * Take the feeds no longer listed out of the site's count (Devon, Dec 4, 2026: "Yes", to counting only what is
 * still read, with feeds added first so the count stays above 1,500). Off: only counts them, so the status file
 * can say how far the count falls; on: each start takes them out of scraper:health:index and drops their health
 * record. On from Dec 4, 2026, once that day's two sweeps (113 feeds) had been read, so the count stays over 1,500.
 */
export const PRUNE_REMOVED_FEEDS = true

/** The feeds removed since the list was first counted: REMOVED_FEED_IDS, plus every id listed at an earlier start */
export const REMOVED_FEEDS_KEY = 'news-rss:removed'
/** The list as it was at the last start, to find what a deploy takes out */
export const REGISTRY_IDS_KEY = 'news-rss:registry-ids'
/** What the last start found, for /ops-status.json: { at, removed, counted, pruned, ids } */
export const REMOVED_NOTE_KEY = 'news-rss:removed-note'

/**
 * Find the feeds that left the registry and how many of them the site still counts; prune them when asked.
 * Runs when the poller starts, which is every deploy. Returns the numbers it noted.
 */
export async function noteRemovedFeeds(
  redis: Redis, keep: Iterable<string>, prune: boolean = PRUNE_REMOVED_FEEDS, now: Date = new Date(),
): Promise<{ removed: number; counted: number; pruned: number }> {
  const live = new Set(keep)
  const out = { removed: 0, counted: 0, pruned: 0 }
  if (live.size === 0) return out   // a registry that failed to load must not mark every feed removed
  try {
    const [before, known] = await Promise.all([redis.smembers(REGISTRY_IDS_KEY), redis.smembers(REMOVED_FEEDS_KEY)])
    const removed = [...new Set([...REMOVED_FEED_IDS, ...before, ...known])].filter(id => !live.has(id)).sort()
    const counted: string[] = []
    for (const id of removed) if (await redis.sismember('scraper:health:index', id)) counted.push(id)
    if (prune && counted.length > 0) {
      await redis.srem('scraper:health:index', ...counted)
      await redis.del(...counted.map(id => `scraper:health:${id}`))
      out.pruned = counted.length
    }
    await redis.del(REMOVED_FEEDS_KEY, REGISTRY_IDS_KEY)
    if (removed.length > 0) await redis.sadd(REMOVED_FEEDS_KEY, ...removed)
    await redis.sadd(REGISTRY_IDS_KEY, ...live)
    const still = out.pruned > 0 ? [] : counted
    await redis.set(REMOVED_NOTE_KEY, JSON.stringify({
      at: now.toISOString(), removed: removed.length, counted: still.length, pruned: out.pruned, ids: still.slice(0, 120),
    }))
    out.removed = removed.length
    out.counted = still.length
  } catch {
    // best effort: the next start tries again
  }
  return out
}

// ─── POLL ONE SOURCE ─────────────────────────────────────────────────────────

/**
 * Where the time of a pass goes (Nov 19, 2026; Devon, 1:12 PM: "How fast can we test this and figure it out? This is
 * a major bottle neck in our growth"). A pass meant for 30 minutes took 4 to 6 hours, and reading six feeds at once
 * instead of two left it at about two feeds a minute. Totals since the scraper started: fetching, the items'
 * processing, and within it storing and story-matching (insertTimings), with the reader's place in the list and its
 * slowest feeds. Written into news-rss:coverage as "reader" every few rounds, so /ops-status.json carries it.
 */
/**
 * How long the collector's one thread was held by other work while reads waited (Dec 24, 2026): Node's event-loop
 * delay, sampled every 20 ms, in ms (mean, 99th percentile, longest) since the collector started. The heavy jobs
 * that share the thread (story_split, join_meaning) show here; feed reading itself takes about 7 ms of processor
 * time a new report (claude/collector-speed-tests-dec24.md).
 */
const loopDelay = (() => {
  try { const h = monitorEventLoopDelay({ resolution: 20 }); h.enable(); return h } catch { return null }
})()

export const readerTiming = {
  since: new Date().toISOString(), feeds: 0, fetchMs: 0, processMs: 0, items: 0, newItems: 0,
  position: 0 as number, of: 0 as number, slowest: [] as Array<{ id: string; ms: number; items: number }>,
  /** Reads answered "not modified" (Dec 13, 2026, fast-lane.ts) */
  notModified: 0,
  /** Feeds the last cycle left for later because they post under SLOW_FEED_PER_DAY (Dec 24, 2026; slowFeedDue) */
  slowSkipped: 0,
  /** The last full cycle: minutes, feeds read, the average read, and how busy the READ_AT_ONCE readers were (0-1) */
  lastCycle: null as null | { at: string; minutes: number; feeds: number; slow_skipped: number; avg_read_ms: number | null; slot_use: number | null },
  /** Per part of the reader: reads, "not modified" answers, new reports, and how long the new ones had waited */
  lanes: { cycle: emptyLane(), fast: emptyLane(), next: emptyLane() } as Record<ReadLane, LaneCounts>,
  /** The fast lane's feeds, when chosen, and the share of grown stories they were first on; pinned: the feed file's
   * "fastLane" feeds it reads on top (Dec 25, 2026) */
  fastLane: null as null | { feeds: number; at: string; stories: number; covered: number; pinned?: number },
}

/** A lane's read (Dec 13, 2026): "not modified", or what it found and how long each new article had waited */
export function noteLaneRead(lane: ReadLane, found: { notModified: boolean; created: number; lagBuckets?: readonly number[] }): void {
  const l = readerTiming.lanes[lane]
  l.reads++
  if (found.notModified) { l.not_modified++; readerTiming.notModified++; return }
  l.created += found.created
  for (const b of found.lagBuckets ?? []) if (b >= 0 && b < l.lag.length) l.lag[b]!++
}

/** Note one feed's read: its fetch and processing time, and keep the five slowest */
export function noteFeedRead(id: string, fetchMs: number, processMs: number, items: number, created: number): void {
  readerTiming.feeds++; readerTiming.fetchMs += fetchMs; readerTiming.processMs += processMs
  readerTiming.items += items; readerTiming.newItems += created
  const ms = fetchMs + processMs
  const list = readerTiming.slowest.filter(s => s.id !== id)
  list.push({ id, ms, items: created })
  list.sort((a, b) => b.ms - a.ms)
  readerTiming.slowest = list.slice(0, 5)
}

/** The reader's timing as plain numbers (averages in ms) */
export function readerTimingSummary(timings: typeof insertTimings = insertTimings, match: typeof matchTimings = matchTimings,
  looks: typeof matchLooks = matchLooks): Record<string, unknown> {
  const t = readerTiming
  const per = (ms: number, n: number) => (n > 0 ? Math.round(ms / n) : null)
  return {
    since: t.since, at: new Date().toISOString(), position: t.position, of: t.of, feeds_read: t.feeds,
    avg_fetch_ms: per(t.fetchMs, t.feeds), avg_process_ms: per(t.processMs, t.feeds), new_items: t.newItems,
    avg_insert_ms: per(timings.insertMs, timings.inserts), avg_correlate_ms: per(timings.correlateMs, timings.correlations),
    avg_dedup_ms: per(timings.dedupMs, timings.inserts + 0), stored: timings.inserts, slowest: t.slowest,
    // "Anything new?" answered "not modified", and each lane's reads, new reports and waits (Dec 13, 2026; the lag
    // buckets are minutes from an article's own date: under 2, 2-5, 5-10, 10-20, 20-40, 40-360)
    not_modified: t.notModified, slow_skipped: t.slowSkipped, last_cycle: t.lastCycle,
    loop_delay_ms: loopDelay ? { mean: Math.round(loopDelay.mean / 1e6), p99: Math.round(loopDelay.percentile(99) / 1e6), max: Math.round(loopDelay.max / 1e6) } : null,
    lanes: t.lanes, fast_lane: t.fastLane,
    // Story-matching's steps (Nov 20, 2026; correlate.ts matchTimings), each a report's average
    matching: {
      reports: match.signals, recent_ms: per(match.recentMs, match.signals), title_search_ms: per(match.titleSearchMs, match.titleSearches),
      title_rows: per(match.titleRows, match.titleSearches), compare_ms: per(match.compareMs, match.signals),
      older_searches: match.olderSearches, older_search_ms: per(match.olderSearchMs, match.olderSearches),
      boosts: match.boosts, boost_ms: per(match.boostMs, match.boosts),
      // the Chinese, Japanese and Thai pieces search (correlate.ts RecentPieces): headlines, ms each, reports added
      piece_searches: match.pieceSearches ?? 0, piece_search_ms: per(match.pieceSearchMs ?? 0, match.pieceSearches ?? 0),
      piece_rows: match.pieceRows ?? 0, pieces_kept: recentPieces.size,
      // the headline-word search in memory (correlate.ts RecentTitles): headlines, ms each, reports found, held, filled
      memory_searches: match.memorySearches ?? 0, memory_search_ms: per(match.memorySearchMs ?? 0, match.memorySearches ?? 0),
      memory_rows: per(match.memoryRows ?? 0, match.memorySearches ?? 0), titles_kept: recentTitles.size, titles_ready: recentTitles.ready,
    },
    // ...which look found its matches, and whether the rare-words look has its counts (correlate.ts matchLooks)
    matching_looks: { ...looks, rare_ready: recentWords.ready, rare_words: recentWords.size },
  }
}

/** Write the timing into the coverage note (best effort) */
async function noteReaderTiming(redis: Pick<Redis, 'get' | 'set'>): Promise<void> {
  try {
    const raw = await redis.get(COVERAGE_KEY)
    const cov = raw ? JSON.parse(raw) as Record<string, unknown> : null
    if (!cov || typeof cov !== 'object') return
    cov.reader = readerTimingSummary()
    await redis.set(COVERAGE_KEY, JSON.stringify(cov))
  } catch { /* the next round tries again */ }
}

async function pollSource(
  db:       Knex,
  redis:    Redis,
  producer: Producer | null | undefined,
  source:   NewsSource,
  lane:     ReadLane = 'cycle',
): Promise<number> {
  const sourceLog = log.child({ sourceId: source.id, feed: source.name })
  // A parked feed (behind a bot check) is read while it answers again, else once a day
  const parked = source.parked ? await parkedFeedDue(redis, source.id) : null
  if (source.parked && !parked) return 0
  if (!source.parked && await feedPaused(redis, source.id)) {
    sourceLog.debug(`${source.name}: paused after repeated failures`)
    return 0
  }
  sourceLog.debug(`Polling ${source.name}...`)

  // A parked feed's failed reads aren't counted: it goes back to one try a day
  const failed = async (reason: string): Promise<void> => {
    if (!source.parked) return noteFeedFailure(redis, source, sourceLog, reason)
    await noteParkedResult(redis, source.id, false)
    sourceLog.debug({ reason: feedFailureWhy(reason) }, `${source.name}: parked feed still not answering`)
  }
  const answered = async (): Promise<void> => {
    if (source.parked) {
      await noteParkedResult(redis, source.id, true)
      if (parked === 'daily-try') sourceLog.info(`${source.name}: parked feed answered; read as usual while it does`)
    } else {
      await clearFeedFailures(redis, source.id)
    }
  }

  // A sitemap without headlines, or a latest-news page: its pages are read in the background, so the round doesn't
  // wait for them
  if (source.headlinesFromPages) {
    startPageRead(db, redis, producer, source, sourceLog, failed, answered)
    return 0  // counted by the page read itself
  }

  let xml: string
  const tFetch = Date.now()
  // "Anything new?" (Dec 13, 2026; fast-lane.ts): the feed's ETag and Last-Modified from its last full answer
  let saved: ReturnType<typeof parseValidators> = null
  try { saved = parseValidators(await redis.hget(VALIDATORS_KEY, source.id)) } catch { saved = null }
  let answer: FeedAnswer
  try {
    answer = await fetchFeed(source.feedUrl, validatorHeaders(saved, source.feedUrl, Date.now()))
  } catch (err) {
    await failed(feedErrorText(err))
    return 0
  }
  if (answer.notModified) {
    // nothing new since the last full answer: a read that answered, with no body to check
    await answered()
    noteFeedRead(source.id, Date.now() - tFetch, 0, 0, 0)
    noteLaneRead(lane, { notModified: true, created: 0 })
    return 0
  }
  xml = answer.body

  if (!xml || xml.length < 50) {
    await failed('empty response')
    return 0
  }

  const items = parseFeedItems(xml, { timeZone: feedTimeZone(source) })
  if (items.length === 0) {
    // A page that isn't a feed (moved feed, bot check) parses to nothing
    await failed('no items in the response')
    return 0
  }
  await answered()
  const pace = feedPace(items.map(i => i.pubDate), Date.now())
  if (pace !== null) void redis.hset(PACE_KEY, source.id, String(pace)).catch(() => {})
  const keep = validatorsToKeep(answer, source.feedUrl, Date.now())
  if (keep) void redis.hset(VALIDATORS_KEY, source.id, JSON.stringify(keep)).catch(() => {})
  else if (saved) void redis.hdel(VALIDATORS_KEY, source.id).catch(() => {})

  let created = 0
  let stale = 0
  const lagBuckets: number[] = []
  const fetchMs = Date.now() - tFetch
  const tProcess = Date.now()
  for (const item of items) {
    if (skippedLink(source, item.link)) continue
    if (isLotteryResult(item.title)) continue
    const result = await processItem(db, redis, producer, source, item)
    if (result === 'created') {
      created++
      const b = lagBucket(item.pubDate, Date.now())
      if (b !== null) lagBuckets.push(b)
    } else if (result === 'stale') stale++
  }
  noteFeedRead(source.id, fetchMs, Date.now() - tProcess, items.length, created)
  noteLaneRead(lane, { notModified: false, created, lagBuckets })
  if (created > 0) {
    // the pickups per hour, kept for good (Dec 24, 2026; fast-lane.ts pickupStatsKey, lib/kept-counts.ts)
    try {
      const H = pickupStatsKey(hourKey(Date.now()))
      const m = redis.multi()
      for (const [k, v] of Object.entries(pickupFields(lane, created, lagBuckets))) m.hincrby(H, k, v)
      void m.expire(H, PICKUP_KEEP_S).exec().catch(() => {})
    } catch { /* a count only: the read goes on */ }
    await redis.hset(NEW_KEY, source.id, new Date().toISOString()).catch(() => {})
  }
  if (stale > 0) {
    // Logged once per item (they're remembered): a feed that only lists old stories shows up here
    sourceLog.info({ stale, total: items.length }, 'News feed items skipped as old')
  }

  if (created > 0) {
    sourceLog.info({ created, total: items.length }, `${source.name}: ${created} new signals`)
  } else {
    sourceLog.debug({ total: items.length }, `${source.name}: poll complete (no new items)`)
  }
  return created
}

// ─── THE HEADLINE READER ─────────────────────────────────────────────────────

/** The feeds whose pages are being read: one read at a time per feed (a read can wait 40 minutes for its turn) */
const pageReads = new Set<string>()

/** A page that didn't answer: not tried again for a few hours (one that is gone, 4xx, is never tried again) */
const PAGE_RETRY_S = 3 * 3_600
const pageTriedKey = (sourceId: string, link: string): string => newsRedisKey(sourceId, link).replace('osint:news-rss:', 'osint:news-rss-page-tried:')

/** Start reading a headline sitemap's pages in the background, unless the last read of it hasn't ended */
function startPageRead(
  db: Knex, redis: Redis, producer: Producer | null | undefined, source: NewsSource, sourceLog: typeof log,
  failed: (reason: string) => Promise<void>, answered: () => Promise<void>,
): void {
  if (pageReads.has(source.id)) {
    sourceLog.debug(`${source.name}: the last read of its pages hasn't ended`)
    return
  }
  pageReads.add(source.id)
  void readFromPages(db, redis, producer, source, sourceLog, failed, answered)
    .catch(err => sourceLog.warn({ err }, `${source.name}: reading its pages failed`))
    .finally(() => pageReads.delete(source.id))
}

/**
 * The headline reader (Dec 5, 2026; page-headlines.ts): the sitemap read in its website's turn, then the newest
 * PAGES_PER_READ addresses not read yet (an old one is remembered unread, as an old feed item), each page in its
 * website's turn, PAGES_PER_DAY at most a day. A page's headline, summary and time make the item processItem reads;
 * a page without a headline (a video or picture page) is remembered unread. The waits for a turn don't count as the
 * feed's read time.
 */
export async function readFromPages(
  db: Knex, redis: Redis, producer: Producer | null | undefined, source: NewsSource, sourceLog: typeof log,
  failed: (reason: string) => Promise<void>, answered: () => Promise<void>,
): Promise<{ created: number; stale: number; pages: number }> {
  const done = { created: 0, stale: 0, pages: 0 }
  const budget = Math.min(PAGES_PER_READ, pagesLeftToday(source.id))
  if (budget <= 0) {
    sourceLog.debug(`${source.name}: today's pages read`)
    return done
  }
  let xml: string
  await hostTurn(source.feedUrl)
  const tFetch = Date.now()
  try {
    xml = await fetchUrl(source.feedUrl)
  } catch (err) {
    await failed(feedErrorText(err))
    return done
  }
  let fetchMs = Date.now() - tFetch
  // A sitemap's addresses, or (listPage) the articles a latest-news page links to
  const links = source.listPage ? parseListPage(xml, source.feedUrl, source.listLinks, Date.now(), { undated: source.undatedLinks === true, printed: source.printedDates === true, dayFirst: source.dayFirst === true }) : parsePlainSitemap(xml)
  if (links.length === 0) {
    await failed(xml && xml.length >= 50 ? 'no items in the response' : 'empty response')
    return done
  }
  await answered()

  const picked: typeof links = []
  for (const link of newestFirst(links)) {
    if (picked.length >= budget) break
    if (skippedLink(source, link.link)) continue
    const key = newsRedisKey(source.id, link.link)
    if (await redis.get(key)) continue
    if (isStaleItem(link.pubDate)) {
      await redis.setex(key, DEDUP_TTL_S, '1')
      done.stale++
      continue
    }
    if (await redis.get(pageTriedKey(source.id, link.link))) continue
    picked.push(link)
  }

  let processMs = 0
  for (const link of picked) {
    await hostTurn(link.link)
    notePageRead(source.id)
    const t0 = Date.now()
    let html: string
    try {
      html = await fetchUrl(link.link)
    } catch (err) {
      fetchMs += Date.now() - t0
      const gone = /^HTTP 4\d\d /.test(err instanceof Error ? err.message : String(err))
      if (gone) await redis.setex(newsRedisKey(source.id, link.link), DEDUP_TTL_S, '1')
      else await redis.setex(pageTriedKey(source.id, link.link), PAGE_RETRY_S, '1')
      sourceLog.debug({ link: link.link, why: feedErrorText(err) }, `${source.name}: an article page didn't answer`)
      continue
    }
    fetchMs += Date.now() - t0
    done.pages++
    const t1 = Date.now()
    // The article's day: a latest-news page's own (its address or its line in the list), else the address's
    const page = pageHeadline(html, { day: link.day || pageLinkDate(link.link), timeZone: feedTimeZone(source) })
    // An undated front-page link (undatedLinks): its time is its page's own, or it is passed over
    const undated = !link.pubDate
    const own = undated ? articleTime(html) : ''
    if (undated && !own) {
      await redis.setex(newsRedisKey(source.id, link.link), DEDUP_TTL_S, '1')
      done.stale++
    } else if (undated && isStaleItem(own)) {
      await redis.setex(newsRedisKey(source.id, link.link), DEDUP_TTL_S, '1')
      done.stale++
    } else if (!page.title) {
      await redis.setex(newsRedisKey(source.id, link.link), DEDUP_TTL_S, '1')
    } else {
      const result = await processItem(db, redis, producer, source,
        { title: page.title, link: link.link, pubDate: own || page.published || link.pubDate, description: page.description, point: null })
      if (result === 'created') done.created++
      else if (result === 'stale') done.stale++
    }
    processMs += Date.now() - t1
  }

  noteFeedRead(source.id, fetchMs, processMs, links.length, done.created)
  if (done.created > 0) {
    await redis.hset(NEW_KEY, source.id, new Date().toISOString()).catch(() => {})
    sourceLog.info({ created: done.created, pages: done.pages, total: links.length }, `${source.name}: ${done.created} new signals`)
  } else {
    sourceLog.debug({ pages: done.pages, total: links.length }, `${source.name}: pages read (no new items)`)
  }
  return done
}

/** An item from a section of its feed the reader skips (NewsSource.skipLinks) */
export function skippedLink(source: Pick<NewsSource, 'skipLinks'>, link: string | null | undefined): boolean {
  return Boolean(source.skipLinks && link && source.skipLinks.test(link))
}

/**
 * A lottery draw's result ("Resultado da Mega-Sena", "Powerball winning
 * numbers"): a number list, not news. Brazilian outlets publish one per draw,
 * two outlets each, and the pair read as a verified story (Nov 19: 3 of the
 * newest 10 signals, H-0064). Needs the game's name together with a result
 * word, so a story about a winner, a scandal or a court case is still read.
 */
const LOTTERY_GAME = /\b(?:mega[\s-]?sena|lotof[áa]cil|timemania|lotomania|dupla[\s-]?sena|dia de sorte|super sete|quina|powerball|mega millions)\b/i
const LOTTERY_RESULT = /\b(?:resultado|sorteio|concurso|n[úu]meros sorteados|dezenas|winning numbers|results?|numbers drawn)\b/i
export function isLotteryResult(title: string | null | undefined): boolean {
  return Boolean(title && LOTTERY_GAME.test(title) && LOTTERY_RESULT.test(title))
}

// ─── MAIN POLLER ─────────────────────────────────────────────────────────────

/**
 * Start the global news RSS poller.
 *
 * Polls all registered news outlets every 30 minutes, READ_AT_ONCE at a
 * time, with a pause between rounds paced so a whole pass ends within
 * CYCLE_BUDGET (cyclePause). Returns a cleanup function.
 */
export function startNewsRssPoller(
  db:       Knex,
  redis:    Redis,
  producer?: Producer | null,
): () => void {
  let stopped = false
  let timer: ReturnType<typeof setInterval> | null = null
  /** The feeds the cycle is reading right now (an out-of-turn read of one waits) */
  const cycleReading = new Set<string>()
  /** Out-of-turn finds per feed the cycle hasn't read again since (owedMinutes); lost on a restart */
  const owed = new Map<string, OwedRead[]>()
  /** The fast lane (Dec 13, 2026; fast-lane.ts): when it last read each feed, the feeds it is reading, its finds */
  const fastAt = new Map<string, number>()
  const fastReading = new Set<string>()
  const fastOwed = new Map<string, OwedRead[]>()

  // The feed file over the built-in list, before anything below counts the feeds (feed-file.ts)
  if (FEED_FILE.refresh().changed) log.info(FEED_FILE.summary(), '📰 News RSS: the feed file laid over the feed list')
  void redis.set(FEED_FILE_KEY, JSON.stringify(FEED_FILE.summary()), 'EX', 7 * 86_400).catch(() => {})

  let delay = sourceDelay(NEWS_SOURCE_REGISTRY.length)

  /**
   * Run a full poll cycle across all sources, READ_AT_ONCE at a time, paced to
   * end within CYCLE_BUDGET of the cycle's start (cyclePause).
   */
  async function pollAll(): Promise<void> {
    if (stopped) return
    const started = Date.now()

    // The feed file again: a feed added, changed or taken out there is in this cycle, with no restart
    const fileChange = FEED_FILE.refresh()
    if (fileChange.changed) {
      delay = sourceDelay(NEWS_SOURCE_REGISTRY.length)
      log.info(
        {
          ...FEED_FILE.summary(), nowAdded: fileChange.added.map(s => s.id).slice(0, 20),
          nowRemoved: fileChange.removed.slice(0, 20), nowEdited: fileChange.edited.slice(0, 20),
        },
        '📰 News RSS: the feed file changed the feed list',
      )
      // A feed fixed there (its address, say) is tried again in this cycle even if it was paused for failing
      if (fileChange.edited.length > 0) void retryPausedFeeds(redis, fileChange.edited)
      void noteCoverage(redis, NEWS_SOURCE_REGISTRY)
      void noteParkedFeeds(redis, NEWS_SOURCE_REGISTRY)
      setThinPlaces(thinPlaces())
      if (fileChange.removed.length > 0) {
        const ids = NEWS_SOURCE_REGISTRY.map(s => s.id)
        void forgetRemovedFeeds(redis, ids)
        void noteRemovedFeeds(redis, ids)
      }
    }
    void redis.set(FEED_FILE_KEY, JSON.stringify(FEED_FILE.summary()), 'EX', 7 * 86_400).catch(() => {})

    // Carry on with a cycle a restart interrupted (cycleStart)
    let saved: CyclePlace | null = null
    try {
      const raw = await redis.get(CYCLE_KEY)
      saved = raw ? JSON.parse(raw) as CyclePlace : null
    } catch { saved = null }
    const { index: startAt, startedAt } = cycleStart(saved, NEWS_SOURCE_REGISTRY.map(s => s.id), Date.now())
    // A cycle carried on after a restart keeps its own start, so it still ends on time
    const budgetEnd = startedAt + CYCLE_BUDGET

    log.info(
      { sources: NEWS_SOURCE_REGISTRY.length, maxPauseMs: delay, budgetMin: CYCLE_BUDGET / 60_000, ...(startAt > 0 ? { resumeAt: startAt } : {}) },
      startAt > 0 ? '📰 News RSS: carrying on with the poll cycle a restart interrupted' : '📰 News RSS: starting poll cycle',
    )

    // A feed read, and noted for neverRead (best effort)
    const readOne = async (source: NewsSource): Promise<void> => {
      cycleReading.add(source.id)
      await pollSource(db, redis, producer, source).catch(err => log.warn({ err, sourceId: source.id }, 'News feed poll error'))
      cycleReading.delete(source.id)
      const at = Date.now()
      await redis.hset(READ_KEY, source.id, new Date(at).toISOString()).catch(() => {})
      // Out-of-turn finds of this feed would have come in only now: the minutes between are what they saved
      const due = owed.get(source.id)
      if (due) {
        owed.delete(source.id)
        for (const [hour, minutes] of owedMinutes(due, at)) {
          if (minutes > 0) await redis.hincrby(readNextStatsKey(hour), 'saved_min', minutes).catch(() => {})
        }
      }
      // ...and the fast lane's, the same way
      const fastDue = fastOwed.get(source.id)
      if (fastDue) {
        fastOwed.delete(source.id)
        for (const [hour, minutes] of owedMinutes(fastDue, at)) {
          if (minutes > 0) await redis.hincrby(fastLaneStatsKey(hour), 'saved_min', minutes).catch(() => {})
        }
      }
    }
    // The feeds never read yet first, READ_AT_ONCE at a time, so a new outlet's stories come in within minutes of its
    // deploy (neverRead); the rounds below leave them out
    let readAt: Record<string, string> | null = null
    try { readAt = await redis.hgetall(READ_KEY) } catch { readAt = null }
    const first = neverRead(NEWS_SOURCE_REGISTRY.map(s => s.id), readAt, NEWEST_FIRST)
    if (first.length > 0) log.info({ feeds: first.length }, '📰 News RSS: reading the feeds never read yet first')
    for (let k = 0; k < first.length && !stopped; k += READ_AT_ONCE) {
      await Promise.all(first.slice(k, k + READ_AT_ONCE).map(i => readOne(NEWS_SOURCE_REGISTRY[i]!)))
    }
    const readFirst = new Set(first)

    // Continuous reading (Dec 24, 2026; claude/collector-speed-tests-dec24.md): READ_AT_ONCE feeds at a time as
    // before, but each reader takes the next feed as soon as its own is done. In rounds, each round waited for its
    // slowest feed (one took 152 s), and the six slots were about 57% used. Feeds that post under
    // SLOW_FEED_PER_DAY are read every SLOW_FEED_GAP_MS (slowFeedDue)
    let pace: Record<string, string> = {}
    try { pace = await redis.hgetall(PACE_KEY) } catch { pace = {} }
    const now0 = Date.now()
    const queue: Array<{ source: NewsSource; idx: number }> = []
    let slowSkipped = 0
    for (let idx = Math.max(0, startAt); idx < NEWS_SOURCE_REGISTRY.length; idx++) {
      if (readFirst.has(idx)) continue
      const source = NEWS_SOURCE_REGISTRY[idx]!
      const p = pace[source.id] !== undefined ? Number(pace[source.id]) : null
      if (slowFeedDue(p, readAt?.[source.id], now0)) queue.push({ source, idx })
      else slowSkipped++
    }
    let next = 0, read = 0, readMs = 0, maxPos = 0
    const inFlight = new Set<number>()
    let savedAt = -1
    // Where the cycle is: the first feed not yet read, so a restart reads the unfinished ones again
    const savePlace = async (): Promise<void> => {
      const firstLeft = Math.min(...inFlight, next < queue.length ? queue[next]!.idx : Infinity)
      if (!Number.isFinite(firstLeft) || firstLeft === savedAt) return
      savedAt = firstLeft
      await redis.set(CYCLE_KEY, JSON.stringify({ startedAt, nextId: NEWS_SOURCE_REGISTRY[firstLeft]!.id }), 'EX', CYCLE_RESUME_MS / 1000).catch(() => {})
    }
    const reader = async ({ source, idx }: { source: NewsSource; idx: number }, k: number): Promise<void> => {
      next = k + 1
      inFlight.add(idx)
      await savePlace()
      const t0 = Date.now()
      await readOne(source)
      readMs += Date.now() - t0; read++
      inFlight.delete(idx)
      maxPos = Math.max(maxPos, idx + 1); readerTiming.position = maxPos
      readerTiming.of = NEWS_SOURCE_REGISTRY.length
      if (read % 30 === 0) void noteReaderTiming(redis)
      // A pause before this reader's next feed, shorter when the cycle runs behind (each feed is on its own host)
      if (!stopped && next < queue.length) {
        const left = Math.ceil((queue.length - next) / READ_AT_ONCE)
        const pause = Math.min(delay, cyclePause(left, budgetEnd - Date.now(), readMs / read))
        await new Promise<void>(resolve => setTimeout(resolve, pause))
      }
    }
    readerTiming.slowSkipped = slowSkipped
    const readersStarted = Date.now()
    await readContinuously(queue, READ_AT_ONCE, reader, () => stopped)

    if (!stopped) {
      await redis.del(CYCLE_KEY).catch(() => {})
      const wall = Date.now() - readersStarted
      const done = { at: new Date().toISOString(), minutes: Math.round((Date.now() - started) / 6_000) / 10, feeds: read,
        slow_skipped: slowSkipped, avg_read_ms: read ? Math.round(readMs / read) : null,
        slot_use: wall > 0 ? Math.round((readMs / (READ_AT_ONCE * wall)) * 100) / 100 : null }
      readerTiming.lastCycle = done
      void noteReaderTiming(redis)
      log.info({ ...done, atOnce: READ_AT_ONCE }, '📰 News RSS: poll cycle complete')
    }
  }

  const runCycle = oneCycleAtATime(pollAll, () =>
    log.warn('📰 News RSS: the last poll cycle is still running; this start is skipped'),
  )

  // Feeds taken out of the registry stop counting as failing
  void forgetRemovedFeeds(redis, NEWS_SOURCE_REGISTRY.map(s => s.id)).then(n => {
    if (n > 0) log.info({ feeds: n }, 'News RSS: forgot the failure counts of feeds no longer listed')
  })
  // ...and stop counting as sources read (the site's count), once PRUNE_REMOVED_FEEDS is on
  void noteRemovedFeeds(redis, NEWS_SOURCE_REGISTRY.map(s => s.id)).then(r => {
    if (r.counted > 0 || r.pruned > 0) log.info(r, 'News RSS: feeds no longer listed that the source count holds')
  })
  // Paused feeds that a fix in the reader should help are tried again at once
  void retryPausedFeeds(redis, RETRY_ON_START).then(n => {
    if (n > 0) log.info({ feeds: n }, 'News RSS: paused feeds tried again at once after a reader fix')
  })
  // Feeds parked behind a bot check leave the failing list; they're tried once a day
  void noteParkedFeeds(redis, NEWS_SOURCE_REGISTRY).then(n => {
    if (n > 0) log.info({ feeds: n }, 'News RSS: feeds parked behind a bot check are tried once a day')
  })
  // Places with few feeds of their own get the same-story second look across two days (correlate.ts)
  setThinPlaces(thinPlaces())
  // The Dev Room's coverage map: each place's feeds, for /ops-status.json (coverage.ts); again with every
  // cycle, so the numbers are back within one cycle if Redis loses them
  void noteCoverage(redis, NEWS_SOURCE_REGISTRY)

  // Kick off immediately
  void runCycle()

  // Feeds asked to be read out of turn (READ_NEXT_KEY, pickReadNext), checked every READ_NEXT_EVERY_MS beside the
  // cycle. An article the cycle reaches as well is stored once (dedup's article claim).
  const outOfTurnAt = new Map<string, number>()
  /** Each feed's last out-of-turn results (new reports found), newest last; a few per feed */
  const outOfTurnFound = new Map<string, number[]>()
  let outOfTurnBusy = false
  const readNextTimer = setInterval(async () => {
    if (stopped || outOfTurnBusy) return
    outOfTurnBusy = true
    try {
      const now = Date.now()
      const raw = await redis.zrange(READ_NEXT_KEY, 0, 199, 'WITHSCORES')
      if (!raw.length) return
      // none while the server is busy (Dec 14, 2026): the asks wait, and lapse as they always have
      if (serverBusy(READ_NEXT_LOAD_LIMIT).busy) {
        const H = readNextStatsKey(new Date(now).toISOString().slice(0, 13).replace(/[-T]/g, ''))
        await redis.multi().hincrby(H, 'paused_busy', 1).expire(H, READ_NEXT_KEEP_S).exec().catch(() => {})
        return
      }
      const asked: Array<{ id: string; at: number }> = []
      for (let i = 0; i + 1 < raw.length; i += 2) asked.push({ id: raw[i]!, at: Number(raw[i + 1]) })
      const ids = [...new Set(asked.map(a => a.id))]
      const cycleReadAt = new Map<string, number>()
      try {
        const v = await redis.hmget(READ_KEY, ...ids)
        ids.forEach((id, i) => { const t = v[i] ? Date.parse(v[i]!) : NaN; if (Number.isFinite(t)) cycleReadAt.set(id, t) })
      } catch { /* without it the cycle's reads just don't count */ }
      const quiet = new Set([...outOfTurnFound].filter(([, r]) => r.length >= READ_NEXT_QUIET_AFTER
        && r.slice(-READ_NEXT_QUIET_AFTER).every(n => n === 0)).map(([id]) => id))
      // the feed list can change under the reader (the feed file): looked up each time
      const readable = new Map(NEWS_SOURCE_REGISTRY.filter(src => !src.parked && !src.headlinesFromPages).map(src => [src.id, src]))
      // a fast-lane read counts as this reader's own (it answers an ask too), and one under way waits
      const ownReadAt = new Map(outOfTurnAt)
      for (const [id, t] of fastAt) if (!(ownReadAt.get(id)! >= t)) ownReadAt.set(id, t)
      const pick = pickReadNext(asked, now, {
        canRead: id => readable.has(id), cycleReadAt, ownReadAt, quiet, busy: new Set([...cycleReading, ...fastReading]),
      })
      const done = [...pick.drop, ...pick.read]
      if (done.length) await redis.zrem(READ_NEXT_KEY, ...done)
      const hour = new Date(now).toISOString().slice(0, 13).replace(/[-T]/g, '')
      // saved_min comes later, when the cycle reads each feed again (owedMinutes)
      const stats: Record<string, number> = { read: 0, found: 0, feeds_found: 0, covered: pick.covered, stale: pick.stale }
      await Promise.all(pick.read.map(async id => {
        const t = Date.now()
        outOfTurnAt.set(id, t)
        const found = await pollSource(db, redis, producer, readable.get(id)!, 'next')
          .catch(err => { log.warn({ err, sourceId: id }, 'News feed out-of-turn read error'); return 0 })
        const recent = [...(outOfTurnFound.get(id) ?? []), found].slice(-8)
        outOfTurnFound.set(id, recent)
        stats.read!++
        if (found > 0) {
          stats.found! += found
          stats.feeds_found!++
          owed.set(id, [...(owed.get(id) ?? []), { at: t, found, hour }])
        }
      }))
      const H = readNextStatsKey(hour)
      const m = redis.multi()
      for (const [k, v] of Object.entries(stats)) if (v) m.hincrby(H, k, v)
      m.expire(H, READ_NEXT_KEEP_S)
      await m.exec().catch(() => {})
      if (stats.found) log.info({ feeds: pick.read, found: stats.found }, '📰 News RSS: new articles from feeds read out of turn')
      for (const [id, t] of outOfTurnAt) if (now - t > READ_NEXT_QUIET_GAP_MS) outOfTurnAt.delete(id)
      if (outOfTurnFound.size > 5_000) outOfTurnFound.clear()
      for (const [id, list] of owed) {
        const keep = list.filter(o => now - o.at <= OWED_KEEP_MS)
        if (keep.length) owed.set(id, keep); else owed.delete(id)
      }
    } catch (err) {
      log.warn({ err }, 'News RSS: out-of-turn reads failed this time')
    } finally {
      outOfTurnBusy = false
    }
  }, READ_NEXT_EVERY_MS)
  readNextTimer.unref?.()

  // The fast lane (Dec 13, 2026; fast-lane.ts): the feeds most often first on a story, read every FAST_LANE_GAP_MS
  let hot: HotFeeds | null = null
  let choosing = false
  /** When a choice last failed: the next try waits FAST_LANE_RETRY_MS (a failed one isn't tried again at once) */
  let chooseFailedAt = 0
  /** No choice from the database before this (the start's own work first); until then, only one kept in Redis */
  const chooseAfter = Date.now() + 10 * 60_000
  /** The feeds to read fast: the day's choice from Redis, or chosen again from the database once it is a day old */
  const chooseHot = async (): Promise<void> => {
    if (choosing || Date.now() - chooseFailedAt < FAST_LANE_RETRY_MS) return
    choosing = true
    const hourNow = new Date().toISOString().slice(0, 13).replace(/[-T]/g, '')
    try {
      const readable = new Set(NEWS_SOURCE_REGISTRY.filter(src => !src.parked && !src.headlinesFromPages).map(src => src.id))
      if (!hot) {
        try {
          const raw = await redis.get(FAST_LANE_KEY)
          const kept = raw ? JSON.parse(raw) as HotFeeds : null
          if (kept && kept.v === FAST_LANE_CHOICE_VERSION && Array.isArray(kept.ids) && Date.now() - Date.parse(kept.at) < FAST_LANE_REFRESH_MS) {
            hot = { ...kept, ids: kept.ids.slice(0, FAST_LANE_CHOICE_SIZE) }
          }
        } catch { /* chosen again below */ }
      }
      if (!hot || Date.now() - Date.parse(hot.at) >= FAST_LANE_REFRESH_MS) {
        const t = Date.now()
        const rows = await loadFirstReports(db)
        hot = pickHotFeeds(rows, readable, FAST_LANE_CHOICE_SIZE)
        await redis.set(FAST_LANE_KEY, JSON.stringify(hot), 'EX', 3 * 86_400).catch(() => {})
        await redis.multi().hset(fastLaneStatsKey(hourNow), 'chosen', hot.ids.length, 'choose_ms', Date.now() - t)
          .expire(fastLaneStatsKey(hourNow), FAST_LANE_STATS_KEEP_S).exec().catch(() => {})
        log.info(
          { feeds: hot.ids.length, stories: hot.stories, covered: hot.covered, ms: Date.now() - t, top: hot.ids.slice(0, 10) },
          '📰 News RSS: fast lane chosen (the feeds most often first on a story)',
        )
      }
      readerTiming.fastLane = { feeds: hot.ids.length, at: hot.at, stories: hot.stories, covered: hot.covered }
    } catch (err) {
      chooseFailedAt = Date.now()
      log.warn({ err }, 'News RSS: the fast lane could not be chosen this time; tried again in 6 hours')
      await redis.multi().hincrby(fastLaneStatsKey(hourNow), 'choose_failed', 1)
        .hset(fastLaneStatsKey(hourNow), 'choose_error', String((err as Error)?.message ?? err).replace(/\s+/g, ' ').slice(0, 160))
        .expire(fastLaneStatsKey(hourNow), FAST_LANE_STATS_KEEP_S).exec().catch(() => {})
    } finally {
      choosing = false
    }
  }
  let fastBusy = false
  let fastLastNote = 0
  const fastTimer = !FAST_LANE_ON ? null : setInterval(async () => {
    if (stopped || fastBusy) return
    fastBusy = true
    try {
      if (await redis.get(FAST_LANE_OFF_KEY).catch(() => null)) return
      // no fast read while the server is busy (Dec 14, 2026; fast-lane.ts serverBusy)
      if (serverBusy(FAST_LANE_LOAD_LIMIT).busy) {
        const H = fastLaneStatsKey(new Date().toISOString().slice(0, 13).replace(/[-T]/g, ''))
        await redis.multi().hincrby(H, 'paused_busy', 1).expire(H, FAST_LANE_STATS_KEEP_S).exec().catch(() => {})
        return
      }
      if (!hot || Date.now() - Date.parse(hot.at) >= FAST_LANE_REFRESH_MS) {
        if (Date.now() >= chooseAfter) void chooseHot()  // in the background: the lane waits for its first choice
        else if (!hot) {
          // before then, only a choice already kept in Redis
          try {
            const raw = await redis.get(FAST_LANE_KEY)
            const kept = raw ? JSON.parse(raw) as HotFeeds : null
            if (kept && kept.v === FAST_LANE_CHOICE_VERSION && Array.isArray(kept.ids) && Date.now() - Date.parse(kept.at) < FAST_LANE_REFRESH_MS) {
            hot = { ...kept, ids: kept.ids.slice(0, FAST_LANE_CHOICE_SIZE) }
          }
          } catch { /* the choice comes later */ }
        }
        if (!hot) return
      }
      const now = Date.now()
      // the pace (fast-lane.ts fastLanePace): 100 feeds every 3 minutes, kept after the Dec 23 test
      const pace = fastLanePace()
      const readable = new Map(NEWS_SOURCE_REGISTRY.filter(src => !src.parked && !src.headlinesFromPages).map(src => [src.id, src]))
      // and the feed file's "fastLane" feeds on top (Dec 25, 2026; fast-lane.ts withPins): new sources, not chosen yet
      const lane = withPins(hot.ids.slice(0, pace.size), FEED_FILE.fastLanePins(), id => readable.has(id))
      const ids = lane.ids
      const pinned = new Set(lane.pinned)
      if (readerTiming.fastLane) readerTiming.fastLane.pinned = pinned.size
      if (!ids.length) return
      const cycleReadAt = new Map<string, number>()
      try {
        const v = await redis.hmget(READ_KEY, ...ids)
        ids.forEach((id, i) => { const t = v[i] ? Date.parse(v[i]!) : NaN; if (Number.isFinite(t)) cycleReadAt.set(id, t) })
      } catch { /* without it only the lane's own reads count */ }
      const pick = pickFastReads(ids, now, {
        canRead: id => readable.has(id),
        lastRead: id => Math.max(cycleReadAt.get(id) ?? 0, fastAt.get(id) ?? 0, outOfTurnAt.get(id) ?? 0) || undefined,
        busy: new Set([...cycleReading, ...fastReading]),
        gap: pace.gap,
        max: fastLaneMax(ids.length, pace.gap, FAST_LANE_TICK_MS, pace.max),
      })
      if (!pick.length) return
      const hour = new Date(now).toISOString().slice(0, 13).replace(/[-T]/g, '')
      const stats: Record<string, number> = { read: 0, found: 0, feeds_found: 0, not_modified: 0, pin_read: 0, pin_found: 0 }
      const before = readerTiming.lanes.fast.not_modified
      await Promise.all(pick.map(async id => {
        const t = Date.now()
        fastAt.set(id, t)
        fastReading.add(id)
        const found = await pollSource(db, redis, producer, readable.get(id)!, 'fast')
          .catch(err => { log.warn({ err, sourceId: id }, 'News feed fast-lane read error'); return 0 })
        fastReading.delete(id)
        stats.read!++
        if (pinned.has(id)) { stats.pin_read!++; stats.pin_found! += Math.max(0, found) }
        if (found > 0) {
          stats.found! += found
          stats.feeds_found!++
          fastOwed.set(id, [...(fastOwed.get(id) ?? []), { at: t, found, hour }])
        }
      }))
      stats.not_modified = readerTiming.lanes.fast.not_modified - before
      const H = fastLaneStatsKey(hour)
      const m = redis.multi()
      for (const [k, v] of Object.entries(stats)) if (v) m.hincrby(H, k, v)
      m.expire(H, FAST_LANE_STATS_KEEP_S)
      await m.exec().catch(() => {})
      if (stats.found) log.info({ feeds: pick.length, found: stats.found }, '📰 News RSS: new articles from the fast lane')
      for (const [id, list] of fastOwed) {
        const keep = list.filter(o => now - o.at <= OWED_KEEP_MS)
        if (keep.length) fastOwed.set(id, keep); else fastOwed.delete(id)
      }
      // the timing note follows the lane between cycles too
      if (now - fastLastNote > 5 * 60_000) { fastLastNote = now; void noteReaderTiming(redis) }
    } catch (err) {
      log.warn({ err }, 'News RSS: fast-lane reads failed this time')
    } finally {
      fastBusy = false
    }
  }, FAST_LANE_TICK_MS)
  fastTimer?.unref?.()
  // its first choice ten minutes after the start, once the start's own work has settled (chooseAfter)
  if (FAST_LANE_ON) setTimeout(() => { void chooseHot() }, 10 * 60_000).unref?.()

  // Then on a fixed interval
  timer = setInterval(() => {
    void runCycle()
    void noteCoverage(redis, NEWS_SOURCE_REGISTRY)
  }, POLL_INTERVAL)

  log.info(
    {
      sourceCount:     NEWS_SOURCE_REGISTRY.length,
      pollIntervalMin: POLL_INTERVAL / 60_000,
      staggerSec:      delay / 1000,
    },
    `📰 News RSS poller started — ${NEWS_SOURCE_REGISTRY.length} international outlets`,
  )

  return () => {
    stopped = true
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
    clearInterval(readNextTimer)
    if (fastTimer) clearInterval(fastTimer)
    log.info('News RSS poller stopped')
  }
}
