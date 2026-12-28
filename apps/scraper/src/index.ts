/**
 * WorldPulse Signal Scraper
 * 
 * The intelligence pipeline: fetches from all configured sources,
 * normalizes, deduplicates, and publishes to Kafka for verification.
 */

import Parser from 'rss-parser'
import { Kafka, Producer, Consumer } from 'kafkajs'
import { redis } from './lib/redis'
import { db } from './lib/postgres'
import { repinNewsHomePins, fetchUrl } from './sources/news-rss'
import { cleanEntityGraph } from './pipeline/entity-cleanup'
import { ensureEntityLinksTable, backfillEntityLinks, retireEntityLists, BACKFILL_KEY, BACKFILL_DONE_KEY, RETIRE_KEY } from './pipeline/entity-links'
import { backfillMorePlaces } from './pipeline/entity-places-backfill'
import { logger } from './lib/logger'
import { withRetry, RetryExhaustedError } from './lib/retry'
import { isCircuitOpen, getCircuitState, acquireProbeSlot, cbSuccess, cbFailure, CircuitStatus } from './lib/circuit-breaker'
import { acquireRateLimit } from './lib/rate-limiter'
import { pushDLQ, drainDLQ } from './lib/dlq'
import { verifySignal } from './pipeline/verify'
import { classifyContent } from './pipeline/classify'
import { extractGeo, geocodePlace, placeFromText } from './pipeline/geo'
import { isStaleItem } from './pipeline/freshness'
import { decodeEntities, cleanUrl, withoutOutletName, articleSummary, storyPostText } from './pipeline/text'
import { dedup } from './pipeline/dedup'
import { recordRealJoins, JOIN_SHADOW_UNTIL } from './pipeline/join-shadow'
import { runLightJoin, lightDue } from './pipeline/join-light'
import { correlateSignal, confirmMergedArticle, RELIABILITY_CEILING, ensureTitleSearchIndex, warmRecentWords, warmRecentTitles, joinStoriesAcrossLanguages, JOIN_RECORD_KEY } from './pipeline/correlate'
import { joinStoriesByMeaning, undoMeaningJoins, MEANING_RECORD_KEY } from './pipeline/join-meaning'
import { splitDriftedStories, splitPriceStories, cleanSplitLinks } from './pipeline/story-split'
import type { CorrelationCandidate } from './pipeline/correlate'
import { computeTrending } from './pipeline/trending'
import { backfillUnprocessed } from './backfill'
import { claimArticleGroup, type ArticleClaims } from './pipeline/article-claims'
import { recordSuccess, recordFailure, recordCycleThroughput, logHealthSummary, detectDeadSources } from './health'
import { createSemaphore } from './lib/concurrency'
import { startSpan, startRootSpan } from './lib/tracer'
import { startOsintPollers } from './sources/index'
import type { OsintCleanupFn } from './sources/index'
import type { Source } from '@worldpulse/types'
import { enrichSignalWithGemini, geminiEnabled } from './lib/gemini'
import { extractMediaFromContent } from './pipeline/media-extractor'
import { startHeartbeat, stopHeartbeat, registerCrashHandlers } from './lib/process-health.js'
import { watchDbPool, type WatchedPool } from './lib/db-pool-watch.js'
import { runStabilityCheck, recordUnhandledException } from './lib/stability-tracker'
import { runDelayedRescore } from './pipeline/rescore'
import { signalsHavePublishedAt, publishedAtFor, backfillRecentPublishedAt, sourceKey, hostOf } from './pipeline/signal-columns'
import { independentReports, isCopyOf } from './pipeline/independence'
import { ensureStoryIdColumn } from './pipeline/stories'
import { startEditor, catchUpEditor } from './pipeline/editor'
import { startOutletsCountry, siteCountry } from './pipeline/outlets-country'
import { startHomeOutletPins } from './pipeline/home-outlet-pins'
import { startMapCatchUp } from './pipeline/map-catchup'
import { checkCountryPin, startTownLists } from './pipeline/wikidata-towns'
import { startSecondReads } from './pipeline/second-read'
import { startSecondOutlets, setSiteCountry } from './pipeline/second-outlet'
import { verifyArchive } from './pipeline/archive-outlets'
import { relinkNames } from './pipeline/names-relink'
import { relinkEntities } from './pipeline/entities-relink'
import { backfillPulse } from './pipeline/gkg-pulse'
import { fixLocalhostUploadUrls, undoTemplateCorroboration, undoCopyVerifications, retractStaleFeedItems, recheckGeocodedPlaces, decodeStoredEntities, liftCappedSeverities, stripFeedFooters, tidyGdeltPlaceNames, fixGdeltFipsCountries, stripOutletNotes, stripOutletNames, repairHeadlineSummaries, recategorizeRecentArticles, retractShoppingItems, recalibrateFlatReliability, switchOffRetiredSources, splitDniproFromSpainTrainStory, splitHelicopterCrashStories, refileAccidents, moveChinakuriReports, CHINAKURI_REPORTS_DEC17, repinBlueNileNames, repinSudanGurung, repinCommonWordPins, splitSudanPolioFromSyria, repinLookalikeCountryWords, repinLookalikeCountryWordsDec27, repinNationalTeamCricketDec28, POLIO_STORIES, dropOtherMarketPriceLinks } from './pipeline/repairs'
import { batchValidateGeo } from './pipeline/geo-validator'
import { recomputeSourceReputation } from './pipeline/source-reputation'
import { startKafkaLagMonitor } from './lib/kafka-lag-monitor'
import { checkGlobalCircuitHealth } from './lib/global-circuit-guard'
import { backfillFingerprints, ensureFingerprintTable } from './pipeline/fingerprints'
import { loadEngine } from './engine-loader'
import { startKeptCounts } from './lib/kept-counts'
import { keepReaderCounts } from './sources/fast-lane'
import { buildCoOccurrenceEdges, coOccurrenceRanWithin, CO_OCCURRENCE_EVERY_MS } from './pipeline/entity-graph'
import { COLLECTOR_SLOTS, everyAtClock, nextSlotTime } from './lib/clock-slots'
import { runDaily, codeVersion } from './lib/daily-repairs'

// DB row has extra columns not present in the shared Source interface
type ScraperSource = Source & {
  rss_feeds:       string[]
  api_endpoint:    string | null
  last_scraped:    Date | null
  scrape_interval: number | null   // seconds; used for adaptive polling offset
}

const SCRAPE_INTERVAL_MS    = Number(process.env.SCRAPE_INTERVAL_MS    ?? 30_000)
const SCRAPER_CONCURRENCY   = Math.max(1, Number(process.env.SCRAPER_CONCURRENCY ?? 10))
const DLQ_RETRY_INTERVAL_MS = Number(process.env.DLQ_RETRY_INTERVAL_MS ?? 5 * 60_000)
const DLQ_RETRY_BATCH_SIZE  = Number(process.env.DLQ_RETRY_BATCH_SIZE  ?? 10)
/** Discard DLQ items that have been retried this many times in total. */
const DLQ_MAX_ATTEMPTS      = 20
/**
 * What this poller asks feeds for. rss-parser's own Accept is only
 * application/rss+xml, and a server may refuse anything narrower than what it
 * serves (GDACS answered 406 from Apr 20, 2026 until its copy here was switched
 * off on Oct 14). The same kinds news-rss.ts asks for.
 */
const FEED_HEADERS = {
  'User-Agent': 'WorldPulse/0.1 (open-source; https://world-pulse.io)',
  'Accept':     'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.8',
}

// Tier priority: lower index = higher priority (processed first)
const TIER_PRIORITY: Record<string, number> = {
  wire:        0,
  breaking:    1,
  institutional: 2,
  regional:    3,
  community:   4,
}

// High-activity threshold: sources producing this many articles per cycle get
// their next poll accelerated (last_scraped backdated by half the interval).
const HIGH_VELOCITY_THRESHOLD = 5
const ADAPTIVE_ACCELERATION_FACTOR = 0.5  // poll at 50% of configured interval

const kafka = new Kafka({
  clientId: 'wp-scraper',
  brokers:  (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(','),
  retry: { retries: 3, initialRetryTime: 300 },
})

let producer: Producer | null = null
let verifyConsumer: Consumer | null = null
let kafkaReady = false
let stopOsintPollers: OsintCleanupFn | null = null
let heartbeatTimer: ReturnType<typeof setInterval> | null = null

/**
 * The version of these modules' compiled code (lib/daily-repairs.ts codeVersion), for the start-up repairs that
 * run at most once a day: a change to any of them runs the repair at the next start. "unknown" (it runs at every
 * start, as before) if a module can't be found or read.
 */
function codeOf(...modules: string[]): string {
  try {
    return codeVersion(modules.map(m => require.resolve(m)))
  } catch {
    return 'unknown'
  }
}

/**
 * A repair that must run only once, across restarts: the time of its first
 * attempt is kept as its cutoff (a retry after a failed run covers the same
 * signals), and a done mark stops later starts. Null when already done.
 */
async function runOnce<T>(key: string, job: (cutoff: Date) => Promise<T>): Promise<T | null> {
  if (await redis.get(`${key}:done`)) return null
  await redis.set(`${key}:cutoff`, new Date().toISOString(), 'EX', 30 * 86_400, 'NX')
  const stamp = await redis.get(`${key}:cutoff`)
  const result = await job(stamp ? new Date(stamp) : new Date())
  await redis.set(`${key}:done`, new Date().toISOString(), 'EX', 30 * 86_400)
  return result
}

async function connectKafka(): Promise<boolean> {
  try {
    const p = kafka.producer({ allowAutoTopicCreation: true })
    const c = kafka.consumer({ groupId: 'scraper-verify' })
    await p.connect()
    await c.connect()

    const admin = kafka.admin()
    await admin.connect()
    await admin.createTopics({
      topics: [
        { topic: 'signals.raw',      numPartitions: 4, replicationFactor: 1 },
        { topic: 'signals.verified', numPartitions: 4, replicationFactor: 1 },
        { topic: 'signals.trending', numPartitions: 1, replicationFactor: 1 },
        { topic: 'articles.raw',     numPartitions: 8, replicationFactor: 1 },
      ],
    })
    await admin.disconnect()

    producer = p
    verifyConsumer = c
    kafkaReady = true
    logger.info('✅ Kafka connected')
    return true
  } catch (err) {
    logger.warn({ err }, 'Kafka unavailable — running in direct mode (no Kafka required)')
    return false
  }
}

// ─── BOOTSTRAP ────────────────────────────────────────────────────────────
async function bootstrap() {
  // Register crash handlers before any connections so crashes are always recorded
  registerCrashHandlers()
  // A busy pool no longer restarts the scraper; a stuck one still does (lib/db-pool-watch.ts, Dec 4, 2026)
  watchDbPool((db as unknown as { client?: { pool?: WatchedPool } }).client?.pool)

  logger.info('🛰️  WorldPulse Scraper starting...')

  // Try Kafka — non-fatal if unavailable
  await connectKafka()

  // If Kafka connected, start async verification consumer
  if (kafkaReady && verifyConsumer) {
    await startVerificationConsumer()
  }

  // Backfill any articles that were scraped but never turned into signals
  backfillUnprocessed(processArticleGroup).catch(err =>
    logger.warn({ err }, 'Backfill failed (non-fatal)')
  )

  // Signals saved since April 2026 have no published_at, which hides them from
  // re-scoring, geo validation and source reputation. Fill the last few days;
  // new rows get it on insert (see pipeline/signal-columns.ts). At most once a
  // day, like the repairs below (lib/daily-repairs.ts)
  runDaily('published-at', codeOf('./pipeline/signal-columns'), () => backfillRecentPublishedAt(3))
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Filled published_at for recent signals') })
    .catch(err => logger.warn({ err }, 'published_at backfill failed (non-fatal)'))

  // The same-story search's title index (pipeline/correlate.ts, Nov 19, 2026): built in the background
  ensureTitleSearchIndex()
    .then(r => { if (r !== 'failed') logger.info({ result: r }, 'Title search index ready') })
    .catch(() => {})

  // Which outlets used each headline word in the last 12 hours, for story matching's rare-words look
  // (pipeline/correlate.ts, Nov 20, 2026): filled from the database in the background, the look off until then
  warmRecentWords()
    .then(rows => logger.info({ rows }, 'Story matching word counts ready'))
    .catch(err => logger.warn({ err }, 'Story matching word counts not filled (the rare-words look stays off)'))
    // ...then the day's headlines, for the headline-word search in memory (pipeline/correlate.ts RecentTitles,
    // Nov 20, 2026); the database search until they're in, and if they can't be read
    .then(() => warmRecentTitles())
    .then(rows => logger.info({ rows }, 'Story matching headlines ready (searched in memory)'))
    .catch(err => logger.warn({ err }, 'Story matching headlines not filled (the database search goes on)'))

  // signals.story_id groups same-story signals for the feed (pipeline/stories.ts)
  ensureStoryIdColumn()
    .then(ok => { if (ok) logger.info('signals.story_id ready') })
    .catch(() => {})

  // Stories told in two languages and grouped as two (pipeline/correlate.ts joinStoriesAcrossLanguages, Dec 5, 2026):
  // joined 10 minutes after start, once the reader has warmed up, and every 3 hours at set times. Then by meaning, in any
  // language (pipeline/join-meaning.ts, Dec 6, 2026: the model runs in a process of its own for the pass; it joins
  // with MEANING_JOIN_LIVE, on since its runs were read, and records each run either way). Then the stories of the
  // last 72 hours are kept to what their first reports tell (pipeline/story-split.ts, Dec 13, 2026)
  let joining = false
  const joinAcrossLanguages = () => {
    if (joining) return
    joining = true
    joinStoriesAcrossLanguages()
      .then(rows => { if (rows > 0) logger.info({ rows }, 'Stories told in two languages joined into one') })
      .catch(err => logger.warn({ err }, 'Joining stories across languages failed (non-fatal)'))
      .then(() => joinStoriesByMeaning())
      .then(r => { if (r.joined > 0) logger.info(r, 'Stories in two languages joined by meaning') })
      .catch(err => logger.warn({ err }, 'Joining stories by meaning failed (non-fatal)'))
      // ...and, while the join-frequency shadow test runs, what this real run joined (pipeline/join-shadow.ts)
      .then(() => keepRealJoinsForShadow())
      .catch(() => undefined)
      // ...then a story's reports of another event get their own story (pipeline/story-split.ts, Dec 13, 2026)
      .then(() => splitDriftedStories())
      .then(r => { if (r.moved > 0) logger.info({ split: r.split, moved: r.moved }, 'Reports of other events given their own story') })
      .catch(err => logger.warn({ err }, 'Splitting drifted stories failed (non-fatal)'))
      // ...and once, the stories of routine price posts of the last 21 days, of any size (story-split.ts splitPriceStories,
      // Dec 25, 2026: Dot's check found the split chains of Dec 24 still mixing goods and days); again while a run is capped
      .then(() => runOnce('repair:price-stories:2026-12-25', async () => {
        let r = await splitPriceStories(21)
        for (let i = 0; r.capped && i < 2; i++) r = await splitPriceStories(21)
        return r
      }))
      .then(r => { if (r && r.moved > 0) logger.info({ split: r.split, moved: r.moved, capped: r.capped }, 'Price stories given their own days, goods and markets') })
      .catch(err => logger.warn({ err }, 'Splitting price stories failed (non-fatal)'))
      .finally(() => { joining = false })
  }
  setTimeout(joinAcrossLanguages, 10 * 60_000).unref?.()
  // ...and every 3 hours at set times (lib/clock-slots.ts, Dec 15, 2026), no longer counted from this start
  everyAtClock(COLLECTOR_SLOTS.joinAcrossLanguages, joinAcrossLanguages,
    { onError: err => logger.warn({ err }, 'Joining stories across languages failed (non-fatal)') })

  // The hourly light joining pass (Dec 25, 2026; pipeline/join-light.ts, option 1 of the join-frequency test that
  // ran Dec 23-25): every hour at :25 UTC between the full runs, both joining passes over the last 12 hours, the
  // meaning pass at a stricter bar. Skipped while a full run is going
  let lightJoining = false
  everyAtClock({ everyHours: 1, atHourUtc: 0, atMinute: COLLECTOR_SLOTS.joinAcrossLanguages.atMinute }, () => {
    const slot = COLLECTOR_SLOTS.joinAcrossLanguages
    if (joining || lightJoining || !lightDue(new Date(), slot.everyHours, slot.atHourUtc)) return
    lightJoining = true
    runLightJoin()
      .catch(err => logger.warn({ err }, 'Light join failed (non-fatal)'))
      .finally(() => { lightJoining = false })
  }, { onError: err => logger.warn({ err }, 'Light join failed (non-fatal)') })

  // One-off data repairs (bounded and idempotent, see pipeline/repairs.ts). Each at most once a day (Dec 8, 2026,
  // lib/daily-repairs.ts runDaily: the scraper started 17 times on Dec 7 and each start ran them all): skipped at a
  // start when its last run was within a day, with the same code, and changed nothing. Its code: the compiled files
  // of its module and of the modules whose rules decide what it changes, so a change to them runs it at the next start
  const REPAIRS = codeOf('./pipeline/repairs')
  const TEXT_RULES = codeOf('./pipeline/repairs', './pipeline/text')
  // Where a report is pinned: the place rules every pin repair reads (geo.ts and the lists it and news-rss.ts's
  // inferGeo read), so a change to the place names (local-names.ts, the sweeps' usual change) re-pins at the next start
  const PLACE_RULES = ['./pipeline/geo', './pipeline/place-words', './pipeline/world-countries', './pipeline/world-gazetteer',
    './pipeline/country-names-intl', './pipeline/local-names', './pipeline/world-names', './pipeline/world-names-data',
    './pipeline/cjk-places', './pipeline/hindi-places']
  runDaily('upload-urls', REPAIRS, fixLocalhostUploadUrls)
    .then(posts => { if (posts && posts > 0) logger.info({ posts }, 'Repair: pointed old upload URLs at the public site') })
    .catch(err => logger.warn({ err }, 'Upload URL repair failed (non-fatal)'))
  runDaily('dnipro-train-split', REPAIRS, splitDniproFromSpainTrainStory)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, "Repair: the Dnipro station strike's reports out of Spain's train crash story") })
    .catch(err => logger.warn({ err }, 'Train story split failed (non-fatal)'))
  runDaily('helicopter-split', REPAIRS, splitHelicopterCrashStories)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, "Repair: Oregon's and Uttarakhand's helicopter crashes out of Bosnia's story") })
    .catch(err => logger.warn({ err }, 'Helicopter story split failed (non-fatal)'))
  // Dec 16, 2026: the Chinakuri mine blast's 24 reports read as China, to Asansol, once
  runOnce('repair:chinakuri-asansol:2026-12-16', () => moveChinakuriReports())
    .then(rows => { if (rows) logger.info({ rows }, 'Repair: the Chinakuri mine blast reports moved from Beijing to Asansol') })
    .catch(err => logger.warn({ err }, 'Chinakuri report move failed (non-fatal)'))
  // Dec 17, 2026: two more found by the morning check, once
  runOnce('repair:chinakuri-asansol:2026-12-17', () => moveChinakuriReports(CHINAKURI_REPORTS_DEC17))
    .then(rows => { if (rows) logger.info({ rows }, 'Repair: two more Chinakuri mine blast reports moved from Beijing to Asansol') })
    .catch(err => logger.warn({ err }, 'Chinakuri report move (Dec 17) failed (non-fatal)'))
  // Dec 24, 2026: the band The Blue Nile's and Maersk's Blue Nile service's reports read as Sudan's Blue Nile state, once
  // (Dot's AI-answer checks; Devon, 10:11 AM ET: "Yes")
  runOnce('repair:blue-nile-names:2026-12-24', () => repinBlueNileNames())
    .then(t => { if (t && t.ids.length) logger.info(t, "Repair: reports on the band The Blue Nile and Maersk's Blue Nile service moved off Sudan") })
    .catch(err => logger.warn({ err }, 'Blue Nile repin failed (non-fatal)'))
  // ...again, now with the feed file's outlets (the run above, 12:43 PM ET, moved only Container News' report)
  runOnce('repair:blue-nile-names:2026-12-24b', () => repinBlueNileNames())
    .then(t => { if (t && t.ids.length) logger.info(t, "Repair: reports on the band The Blue Nile moved off Sudan (second run)") })
    .catch(err => logger.warn({ err }, 'Blue Nile repin (second run) failed (non-fatal)'))
  // Dec 24, 2026: Nepal's Home Minister Sudan Gurung read as the country, once (Dot's check of Sudan's page; Devon, 3:07 PM ET: "Yes")
  runOnce('repair:sudan-gurung:2026-12-24', () => repinSudanGurung())
    .then(t => { if (t && t.ids.length) logger.info(t, "Repair: reports naming Nepal's Home Minister Sudan Gurung moved off Sudan") })
    .catch(err => logger.warn({ err }, 'Sudan Gurung repin failed (non-fatal)'))
  // Dec 25, 2026: the map pins the old geocoder made from a word that only joins a sentence ("Under-fire Nepal minister
  // quits..." of Apr 22 at "under", Norway; Dot's check; Devon, 12:06 PM ET: "Yes"), read again once, two weeks at a time
  runOnce('repair:common-word-pins:2026-12-25', cutoff => repinCommonWordPins(placeFromText, cutoff))
    .then(t => { if (t && t.ids.length) logger.info({ repinned: t.repinned, cleared: t.cleared, windows: t.windows }, 'Repair: map pins from words like "under" read again') })
    .catch(err => logger.warn({ err }, 'Common-word pin repair failed (non-fatal)'))
  // Dec 25, 2026: Syria's and Sudan's polio campaigns, one story by the counts read from "3.5" (Dot's check; Devon, 12:06 PM ET: "Yes")
  runOnce('repair:polio-split:2026-12-25', () => splitSudanPolioFromSyria())
    .then(n => { if (n) logger.info({ moved: n }, "Repair: Sudan's polio campaign reports given their own story, apart from Syria's") })
    .catch(err => logger.warn({ err }, 'Polio story split failed (non-fatal)'))
  // Dec 25, 2026 (Devon, 6:40 PM ET: "Yes"): words that look like a country's name ("cuba", try, in Malay; "mališani",
  // little kids, in Croatian...) read again once; and the split stories' reports without the other parts' article links
  runOnce('repair:lookalike-countries:2026-12-25', () => repinLookalikeCountryWords())
    .then(t => { if (t && t.ids.length) logger.info({ moved: t.moved, cleared: t.cleared, byCountry: t.byCountry }, 'Repair: look-alike country words read again') })
    .catch(err => logger.warn({ err }, 'Look-alike country words repair failed (non-fatal)'))
  // Dec 27, 2026 (Devon, 12:14 AM ET, passing on the stats chat's mis-pin sweep): asmara, lima, George Town, Niger State,
  // Brazil's Porto towns and Braga/Lisboa/Portugal surnames, Turkish and Slovak "mali", Guatemala's Antigua, Romania's Moldova
  runOnce('repair:lookalike-countries:2026-12-27', () => repinLookalikeCountryWordsDec27())
    .then(t => { if (t && t.ids.length) logger.info({ moved: t.moved, cleared: t.cleared, byCountry: t.byCountry }, 'Repair: Dec 27 look-alike place words read again') })
    .catch(err => logger.warn({ err }, 'Dec 27 look-alike repair failed (non-fatal)'))
  runOnce('repair:national-team-cricket:2026-12-28', () => repinNationalTeamCricketDec28())
    .then(t => { if (t && t.ids.length) logger.info({ moved: t.moved, cleared: t.cleared, byCountry: t.byCountry }, "Repair: Dec 28 national teams' cricket read again") })
    .catch(err => logger.warn({ err }, 'Dec 28 national-team repair failed (non-fatal)'))
  runOnce('repair:split-links:2026-12-25', () => cleanSplitLinks([POLIO_STORIES]))
    .then(t => { if (t && t.reports) logger.info(t, "Repair: split stories' reports without the other parts' links") })
    .catch(err => logger.warn({ err }, 'Split links repair failed (non-fatal)'))
  // Dec 6, 2026: the first live run of the joining by meaning (7:17 AM ET) joined whole stories under their oldest
  // report, strays included (the Turkish story holding Russia's nuclear accident and three Turkish fires became the id
  // of China's tunnel fire story). Its joins are undone once; the pass joins again, report by report, 10 minutes on.
  runOnce('repair:meaning-joins-redo:2026-12-06', () => undoMeaningJoins(new Date('2026-12-06T12:15:00Z')))
    .then(rows => { if (rows) logger.info({ rows }, 'Repair: the first joins by meaning undone, to be made again report by report') })
    .catch(err => logger.warn({ err }, 'Undoing the first joins by meaning failed (non-fatal)'))
  // ...and the second run (8:16 AM ET) moved a story's reports from before the hours it reads along with it, so
  // the Turkish story's Russian nuclear accident (Dec 4) went into the tunnel fire story again: undone once more
  runOnce('repair:meaning-joins-redo:2026-12-06b', () => undoMeaningJoins(new Date('2026-12-06T13:10:00Z')))
    .then(rows => { if (rows) logger.info({ rows }, 'Repair: the joins by meaning of 8:16 AM ET undone, to be made again') })
    .catch(err => logger.warn({ err }, 'Undoing the joins by meaning of 8:16 AM failed (non-fatal)'))
  runDaily('gdelt-templates', codeOf('./pipeline/repairs', './pipeline/event-titles'), undoTemplateCorroboration)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: GDELT event-label signals back to pending') })
    .catch(err => logger.warn({ err }, 'GDELT template repair failed (non-fatal)'))
  runDaily('copy-verifications', codeOf('./pipeline/repairs', './pipeline/independence', './pipeline/signal-columns'), undoCopyVerifications)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: stories verified only by copies of one article back to pending') })
    .catch(err => logger.warn({ err }, 'Copy-verification repair failed (non-fatal)'))
  runDaily('stale-feed-items', REPAIRS, retractStaleFeedItems)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: old stories from feed backlogs taken out of the feed') })
    .catch(err => logger.warn({ err }, 'Stale feed item repair failed (non-fatal)'))
  runDaily('shopping-items', codeOf('./pipeline/repairs', './sources/news-rss'), retractShoppingItems)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: shopping pages (coupon codes, gift guides) taken out of the feed') })
    .catch(err => logger.warn({ err }, 'Shopping page repair failed (non-fatal)'))
  const decoding = runDaily('html-codes', TEXT_RULES, decodeStoredEntities)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: HTML codes in recent headlines and links decoded') })
    .catch(err => logger.warn({ err }, 'HTML code repair failed (non-fatal)'))
  // Headlines, one repair after another: they rewrite the same ones
  decoding
    .then(() => runDaily('outlet-names', TEXT_RULES, stripOutletNames))
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: outlet names off the end of recent headlines ("… - The Korea Times")') })
    .catch(err => logger.warn({ err }, 'Outlet name repair failed (non-fatal)'))
    // This one rewrites GDACS headlines too
    .then(() => runDaily('news-pins', codeOf('./sources/news-rss', ...PLACE_RULES), () => repinNewsHomePins(db), t => t.moved + t.cleared + t.retitled))
    .then(t => { if (t && t.moved + t.cleared + t.retitled > 0) logger.info(t, "Repair: news pins at an outlet's office moved to the story's place") })
    .catch(err => logger.warn({ err }, 'News pin repair failed (non-fatal)'))
  runDaily('gdelt-place-names', codeOf('./pipeline/repairs', './sources/gdelt'), tidyGdeltPlaceNames)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: GDELT place names without "?" and repeats') })
    .catch(err => logger.warn({ err }, 'GDELT place name repair failed (non-fatal)'))
  runDaily('gdelt-fips', codeOf('./pipeline/repairs', './pipeline/fips-countries', './pipeline/world-countries'), fixGdeltFipsCountries)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, "Repair: GDELT stories' FIPS country codes made ISO (Nigeria NI → NG, Ireland EI → IE)") })
    .catch(err => logger.warn({ err }, 'GDELT country code repair failed (non-fatal)'))
  // Price posts' links from another market's websites (Dec 26, 2026: Nepal's gold of Dec 20 counted two Pakistani sites)
  runDaily('price-market-links', codeOf('./pipeline/repairs', './pipeline/correlate', './pipeline/outlets-country'),
    () => dropOtherMarketPriceLinks(), t => t.reports)
    .then(t => { if (t && t.reports > 0) logger.info({ read: t.read, reports: t.reports, links: t.links }, "Repair: price posts without other markets' links") })
    .catch(err => logger.warn({ err }, 'Price post link repair failed (non-fatal)'))
  // After the decoding, which rewrites the same summaries
  const footers = decoding
    .then(() => runDaily('feed-footers', TEXT_RULES, stripFeedFooters))
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: feed footers, pitches and HTML ("&lt;p&gt;") taken out of summaries') })
    .catch(err => logger.warn({ err }, 'Feed footer repair failed (non-fatal)'))
  // Summaries again, after the two repairs above that rewrite them too
  Promise.all([decoding, footers])
    .then(() => runDaily('outlet-notes', TEXT_RULES, stripOutletNotes))
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: outlet notes ("Source: X (reliability: N%, bias: Y).") taken out of summaries') })
    .catch(err => logger.warn({ err }, 'Outlet note repair failed (non-fatal)'))
    // Summaries that only repeat the headline, and story posts that show it twice (H-0024)
    .then(() => runDaily('headline-summaries', TEXT_RULES, repairHeadlineSummaries, t => t.summaries + t.posts))
    .then(t => { if (t && t.summaries + t.posts > 0) logger.info(t, "Repair: summaries that only repeated the headline, and story posts that showed it twice") })
    .catch(err => logger.warn({ err }, 'Headline summary repair failed (non-fatal)'))
    // (The RSS category repair, recategorizeRecentNews, no longer runs at every
    // start: it re-applied the word rules to 3 days of news and so undid what the
    // editor had re-filed, pipeline/editor.ts.) Once, the article and GDELT
    // signals filed by classify.ts's old rules
    .then(() => runOnce('repair:article-categories:2026-10-11', recategorizeRecentArticles))
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: article and GDELT categories by the current rules ("who" is no longer the WHO)') })
    .catch(err => logger.warn({ err }, 'Article category repair failed (non-fatal)'))
    // Once: deadly accidents filed under conflict (the Cairo fuel tanker fire, Nov 27, 2026; "b": with the fuel
    // trucks and the vehicle, highway and deadly fires its other reports were filed under)
    .then(() => runOnce('repair:accident-categories:2026-11-27b', refileAccidents))
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: deadly accidents filed under conflict refiled as disasters (the Cairo fuel tanker fire)') })
    .catch(err => logger.warn({ err }, 'Accident category repair failed (non-fatal)'))
  runDaily('flat-reliability', codeOf('./pipeline/repairs', './pipeline/correlate'), recalibrateFlatReliability)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: corroborated stories at a flat 100% reliability rescored by their outlets') })
    .catch(err => logger.warn({ err }, 'Reliability repair failed (non-fatal)'))
  runDaily('capped-severities', codeOf('./pipeline/repairs', './pipeline/severity-lift'), liftCappedSeverities)
    .then(rows => { if (rows && rows > 0) logger.info({ rows }, 'Repair: corroborated stories got the severity their words earn (single-source cap lifted)') })
    .catch(err => logger.warn({ err }, 'Severity lift repair failed (non-fatal)'))
  // The links table first (pipeline/entity-links.ts, Dec 1, 2026), so the clean-up moves the rows of the entities it
  // folds together, and new mentions are written to it from here on (the table at every start; the clean-up at
  // most once a day)
  ensureEntityLinksTable()
    .then(() => runDaily('entity-graph', codeOf('./pipeline/entity-cleanup', './pipeline/entity-rules', './pipeline/entity-graph', ...PLACE_RULES),
      cleanEntityGraph, t => t.merged + t.removed + t.retyped + t.renamed))
    .then(t => { if (t && t.merged + t.removed + t.retyped + t.renamed > 0) logger.info(t, 'Repair: Knowledge Graph entities cleaned (titles dropped, duplicates merged, junk removed)') })
    .catch(err => logger.warn({ err }, 'Knowledge Graph clean-up failed (non-fatal)'))
    // then, once: the last 8 days of reports get the places the new list finds in their words
    .finally(() => {
      backfillMorePlaces()
        .then(t => { if (t) logger.info(t, 'Repair: the last 8 days of reports linked to the cities and states they name') })
        .catch(err => logger.warn({ err }, 'Place links backfill failed (non-fatal)'))
    })
  // Runs in the background for several minutes (one geocoder lookup per old pin name); stopped early (the geocoder
  // didn't answer) counts as a change, so the next start carries on
  runDaily('geocoded-pins', codeOf('./pipeline/repairs', ...PLACE_RULES), () => recheckGeocodedPlaces(geocodePlace, placeFromText),
    t => t.renamed + t.repinned + t.cleared + (t.stopped ? 1 : 0))
    .then(t => { if (t && (t.renamed + t.repinned + t.cleared > 0 || t.stopped)) logger.info(t, 'Repair: map pins from capitalised words re-checked') })
    .catch(err => logger.warn({ err }, 'Pin re-check repair failed (non-fatal)'))

  // The editor: every 15 minutes Claude re-files the newest stories' categories
  // (pipeline/editor.ts). Started before the first scrape, which can take many
  // minutes after a restart
  startEditor()
  // A verified story with no pin whose outlets are all one country's own: that country (pipeline/outlets-country.ts,
  // Dec 16, 2026)
  startOutletsCountry()
  // A pending story with no pin that one country's own outlets told, each writing mostly about home: that country
  // (pipeline/home-outlet-pins.ts, Dec 24, 2026; Devon, 2:29 PM ET: "Yes take 3 here and fix #3 here")
  startHomeOutletPins()
  // The map catch-up: the outlets' country back to Oct 12 and the Russian and Bengali reports the reader places now, a
  // UTC day every 10 minutes while the feeds gate isn't closed (pipeline/map-catchup.ts; Devon, Dec 16, 11:33 PM ET:
  // "Yes and yes"). It stops by itself when done
  startMapCatchUp()
  // A second read of the high and critical reports few outlets carry (plan 11)
  startSecondReads()
  // Other outlets' reports of medium-and-above stories only one outlet carries,
  // found in GDELT's news index (plan 0s3)
  // a price post's other outlets post the same market's price: the websites' countries from the feed list (Dec 26, 2026)
  setSiteCountry(siteCountry)
  startSecondOutlets()
  // The bigger town list (pipeline/wikidata-towns.ts, Dec 7, 2026): the towns of each country Wikidata knows, asked for
  // two countries every 10 minutes from 20 minutes after the start, and the stories pinned at their country checked
  // against them once a minute. Recording only: it notes the town it would pin, and changes no pin
  startTownLists()
  // Once: the April–May archive's one-outlet reports matched with the other
  // outlets' reports of the same days (Devon, Oct 22: "verify April–May now by
  // running the outlet matching over those weeks … PROCEED"). A few minutes
  // after start, so a deploy settles first; a restart carries on from the last
  // day done (pipeline/archive-outlets.ts)
  setTimeout(() => {
    runOnce('repair:archive-outlets:2026-10-22', () => verifyArchive())
      .then(t => { if (t) logger.info(t, 'Repair: April–May reports verified by their other outlets') })
      .catch(err => logger.warn({ err }, 'April–May outlet repair failed (non-fatal)'))
  }, 3 * 60_000)
  // Once: the world's coverage by country and kind of event, counted for the
  // week before from GDELT's kept files, so the hours since can be compared
  // with the same hours on earlier days at once (pipeline/gkg-pulse.ts; "b":
  // version 2's keys, Oct 22, 5:30 PM, with the tighter kinds of event)
  setTimeout(() => {
    runOnce('repair:gkg-pulse-week:2026-10-22b', () => backfillPulse())
      .then(t => { if (t) logger.info(t, "Pulse: the week before counted from GDELT's files") })
      .catch(err => logger.warn({ err }, 'Pulse week count failed (non-fatal)'))
  }, 4 * 60_000)
  // Once, the last 12 hours again: most of the editor's calls so far came back
  // empty (Claude's thinking used up the reply's token limit, lib/claude.ts
  // thinkingOff), and the RSS repair above put back what it had re-filed. (The
  // catch-ups "editor:catch-up:2026-10-11" and "…-11b" ran before that fix.)
  runOnce('editor:catch-up:2026-10-11c', () => catchUpEditor(12))
    .then(t => { if (t) logger.info(t, 'Editor: the last 12 hours re-read by Claude') })
    .catch(err => logger.warn({ err }, 'Editor catch-up failed (non-fatal)'))

  // Before the first scrape: the database feeds that no longer answer stay off
  await switchOffRetiredSources()
    .then(rows => { if (rows > 0) logger.info({ rows }, 'Repair: database feeds that no longer answer switched off') })
    .catch(err => logger.warn({ err }, 'Switching off dead database feeds failed (non-fatal)'))

  // The process heartbeat, before the first collection pass (Dec 5, 2026): it
  // started after that pass, about 7 minutes after each start, so for that
  // long the status file showed no scraper at all (scraper_process null)
  heartbeatTimer = startHeartbeat()

  // Start main scrape loop (works with or without Kafka)
  await scrapeAll()
  setInterval(scrapeAll, SCRAPE_INTERVAL_MS)

  // Start OSINT pollers — GDELT, ADS-B, AIS (each handles its own interval)
  stopOsintPollers = startOsintPollers(db, redis, producer)

  // Trending recalculation every 5 min
  setInterval(updateTrending, 5 * 60_000)

  // Delayed corroboration re-scorer — every 30 min, check single-source
  // signals from 30-120 min ago for newly arrived corroboration
  setInterval(async () => {
    try {
      const result = await runDelayedRescore()
      if (result.corroborated > 0) {
        logger.info({
          checked: result.checked,
          corroborated: result.corroborated,
          upgraded: result.upgraded,
        }, '[RESCORE] Delayed corroboration pass found multi-source signals')
      }
    } catch (err) {
      logger.error({ err }, '[RESCORE] Delayed rescore failed')
    }
  }, 30 * 60_000) // 30 minutes

  // Geographic validation — batch check recent signals every 30 min
  setInterval(async () => {
    try {
      const result = await batchValidateGeo()
      if (result.issues > 0) {
        logger.info({ ...result }, '[GEO] Validation batch found issues')
      }
    } catch (err) {
      logger.error({ err }, '[GEO] Batch validation failed')
    }
  }, 30 * 60_000) // 30 minutes

  // Source reputation recomputation — every 6 hours, at set times (lib/clock-slots.ts, Dec 15, 2026)
  everyAtClock(COLLECTOR_SLOTS.sourceReputation, async () => {
    try {
      const result = await recomputeSourceReputation()
      logger.info({ ...result }, '[REPUTATION] Source reputation recomputed')
    } catch (err) {
      logger.error({ err }, '[REPUTATION] Recomputation failed')
    }
  })

  // Health summary log + dead-source detection every 5 min
  setInterval(() => { logHealthSummary().catch(err => logger.error({ err }, 'Health summary failed')) }, 5 * 60_000)
  setInterval(() => { detectDeadSources().catch(err => logger.error({ err }, 'Dead source detection failed')) }, 5 * 60_000)
  setInterval(() => { checkGlobalCircuitHealth().catch(err => logger.error({ err }, 'Global circuit guard failed')) }, 5 * 60_000)

  // DLQ retry worker — re-attempt failed feeds on a configurable interval
  setInterval(() => { retryDlqBatch().catch(err => logger.error({ err }, 'DLQ retry worker failed')) }, DLQ_RETRY_INTERVAL_MS)

  // Gate 1 stability clock — evaluate clean-hour criteria every 60 minutes
  // Target: 336 consecutive clean hours (14 days) before launch gate clears
  setInterval(() => {
    runStabilityCheck().catch(err => logger.error({ err }, '[STABILITY] Check failed'))
  }, 60 * 60_000)

  // ── The hosted build's engine: its own jobs (event threads, pattern
  //    detection; src/engine-loader.ts, none in the open-source edition) ──
  // Once: the 7 days of reports before names in every language went live (12:45 PM ET, Nov 21) linked to the names
  // their headlines carry in their own language (Devon, Nov 21, 3:31 PM: "Proceed with the rerun"); a day at a time,
  // a restart carrying on after the last day done (pipeline/names-relink.ts)
  setTimeout(() => {
    runOnce('repair:names-relink:2026-11-21', () => relinkNames())
      .then(t => { if (t) logger.info(t, 'Names re-link: the 7 days before linked') })
      .catch(err => logger.warn({ err }, 'Names re-link failed (non-fatal)'))
  }, 5 * 60_000)
  // Once: the week's older reports read again for the people, places and organisations they name, with the live path's
  // rules and no model (Devon, Nov 22, 1:48 PM: "1 ok"); from 8 days before the first start up to the names going live,
  // a day at a time, a restart carrying on after the last day done (pipeline/entities-relink.ts)
  setTimeout(() => {
    runOnce('repair:entities-relink:2026-11-22', cutoff => relinkEntities(cutoff))
      .then(t => { if (t) logger.info(t, 'Entities re-link: the week before linked') })
      .catch(err => logger.warn({ err }, 'Entities re-link failed (non-fatal)'))
  }, 10 * 60_000)
  // Once: every entity's list of reports copied into the links table (pipeline/entity-links.ts; Devon, Dec 1, 2026:
  // "Yes go ahead"), slowed on purpose for the busy server, a restart carrying on after the last page of entities done.
  // 15 minutes after start, when the start-up repairs and warm-ups are over. Progress: /ops-status.json →
  // scraper_process.entity_links_copy, and the table's size under pipeline.db_load.entity_links
  // Then, once the copy is done (step B, Dec 2, 2026): mentions stop rewriting the lists (pipeline/entity-graph.ts reads
  // the copy's "done" mark), and 5 minutes later, when no mention still writes a list the old way, the lists' index is
  // dropped, once
  setTimeout(() => {
    runOnce(BACKFILL_KEY, () => backfillEntityLinks())
      .then(t => { if (t) logger.info(t, 'Entity links: every list copied into the links table') })
      .then(() => redis.get(BACKFILL_DONE_KEY))
      .then(done => {
        if (!done) return
        setTimeout(() => {
          runOnce(RETIRE_KEY, () => retireEntityLists())
            .then(r => { if (r) logger.info(r, "Entity links: the lists' index dropped (the API reads the links table)") })
            .catch(err => logger.warn({ err }, "Dropping the lists' index failed (non-fatal; tried again at the next start)"))
        }, 5 * 60_000)
      })
      .catch(err => logger.warn({ err }, 'Entity links copy failed (non-fatal; carries on at the next start)'))
  }, 15 * 60_000)
  void loadEngine().then(engine => engine?.startJobs())

  // Counts kept for good (Dec 24, 2026; Devon: "record everything you need to in the background ... server work"):
  // the reader's counts per hour, copied from Redis into Postgres every 10 minutes (lib/kept-counts.ts; other jobs
  // can register sets of their own)
  keepReaderCounts()
  startKeptCounts(db, redis)

  // In-house fingerprints: the table at start, then every 10 min the reports
  // that missed theirs and 2,000 older ones (pipeline/fingerprints.ts; it logs
  // its own results and never throws)
  void ensureFingerprintTable()
  setTimeout(() => { void backfillFingerprints() }, 2 * 60_000)
  setInterval(() => { void backfillFingerprints() }, 10 * 60_000)

  // Co-occurrence edge builder — connect entities sharing signals every 4 hours, at set times (lib/clock-slots.ts,
  // Dec 15, 2026: until then they counted from the collector's start, so a deploy moved them)
  everyAtClock(COLLECTOR_SLOTS.coOccurrence, async () => {
    try {
      const result = await buildCoOccurrenceEdges()
      if (result.pairsProcessed > 0) {
        logger.info({
          pairs: result.pairsProcessed,
          edges: result.edgesCreated,
          durationMs: result.durationMs,
        }, '[CO-OCCURRENCE] Edge build cycle complete')
      }
    } catch (err) {
      logger.error({ err }, '[CO-OCCURRENCE] Edge build failed')
    }
  })
  {
    const at = new Date()
    logger.info(Object.fromEntries(Object.entries(COLLECTOR_SLOTS).map(([job, slot]) => [job, nextSlotTime(slot, at).toISOString()])),
      'Repeating jobs at set times: their next runs')
  }

  // An initial co-occurrence build 2 minutes after boot, unless one ran within the last 4 hours (Dec 1, 2026: it ran
  // after every deploy, each run reading every entity's whole list of reports)
  setTimeout(() => {
    coOccurrenceRanWithin(CO_OCCURRENCE_EVERY_MS)
      .then(recent => {
        if (recent) { logger.info('[CO-OCCURRENCE] Initial edge build skipped: one ran within the last 4 hours'); return }
        return buildCoOccurrenceEdges().then(() => undefined)
      })
      .catch(err => logger.error({ err }, '[CO-OCCURRENCE] Initial edge build failed'))
  }, 2 * 60_000) // 2 minutes after boot

  // Kafka consumer group lag monitor — checks every 5 minutes, logs summary + warns on critical lag
  startKafkaLagMonitor()


  // Record process-level exceptions for the stability tracker's unhandled-exception check.
  // These listeners run alongside any existing crash handlers and are non-fatal.
  process.on('uncaughtException', (err) => {
    recordUnhandledException(err.message ?? String(err)).catch(() => {})
  })
  process.on('unhandledRejection', (reason) => {
    recordUnhandledException(String(reason)).catch(() => {})
  })

  // Retry Kafka connection every 60s if not connected
  if (!kafkaReady) {
    const kafkaRetry = setInterval(async () => {
      const ok = await connectKafka()
      if (ok && verifyConsumer) {
        await startVerificationConsumer()
        clearInterval(kafkaRetry)
      }
    }, 60_000)
  }

  logger.info(`✅ Scraper running — interval: ${SCRAPE_INTERVAL_MS / 1000}s — kafka: ${kafkaReady}`)

  // Graceful shutdown
  const shutdown = () => {
    logger.info('Graceful shutdown initiated')
    if (heartbeatTimer) stopHeartbeat(heartbeatTimer)
    if (stopOsintPollers) stopOsintPollers()
    void producer?.disconnect()
    void verifyConsumer?.disconnect()
    process.exit(0)
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT',  shutdown)
}

// ─── DLQ RETRY WORKER ─────────────────────────────────────────────────────
/**
 * Periodically drains a batch of DLQ items and re-fetches each feed URL.
 *
 * On recovery: resets the source circuit breaker (so the source is eligible
 * for the next normal scrape cycle).
 * On continued failure: pushes the item back to the DLQ with an incremented
 * attempt count; items exceeding DLQ_MAX_ATTEMPTS are discarded.
 */
async function retryDlqBatch(): Promise<void> {
  const items = await drainDLQ(DLQ_RETRY_BATCH_SIZE)
  if (items.length === 0) return

  logger.info({ count: items.length }, 'DLQ retry worker: processing batch')

  const parser = new Parser({
    timeout: 15_000,
    headers: FEED_HEADERS,
  })

  for (const item of items) {
    if (item.attempts >= DLQ_MAX_ATTEMPTS) {
      logger.warn(
        { feedUrl: item.feedUrl, sourceId: item.sourceId, attempts: item.attempts },
        'DLQ item exceeded max attempts — discarding',
      )
      continue
    }

    try {
      // Rate-limit and retry with a shorter schedule (2 retries: 2 s, 10 s)
      await acquireRateLimit(item.feedUrl)
      await withRetry(async () => parser.parseString(await fetchUrl(item.feedUrl)), { delays: [2_000, 10_000] })

      // Feed is responsive again — reset the circuit breaker so the normal
      // scrape cycle will re-include this source on its next pass.
      await cbSuccess(item.sourceId)
      logger.info(
        { feedUrl: item.feedUrl, sourceId: item.sourceId, attempts: item.attempts },
        'DLQ item recovered — circuit reset',
      )
    } catch (err) {
      // Still failing — re-queue with incremented count and updated error
      const dlqError = err instanceof RetryExhaustedError && err.cause instanceof Error
        ? err.cause.message
        : err instanceof Error ? err.message : String(err)
      await pushDLQ({
        ...item,
        error:    dlqError,
        attempts: item.attempts + (err instanceof RetryExhaustedError ? err.attempts : 1),
        failedAt: new Date().toISOString(),
      })
      logger.debug(
        { feedUrl: item.feedUrl, newAttempts: item.attempts + 1 },
        'DLQ item re-queued after retry failure',
      )
    }
  }
}

// ─── MAIN SCRAPE LOOP ─────────────────────────────────────────────────────
async function scrapeAll() {
  await startRootSpan('scraper.cycle', async (cycleSpan) => {
    const rawSources = await db<ScraperSource>('sources')
      .where('active', true)
      .whereRaw("last_scraped IS NULL OR last_scraped < NOW() - (scrape_interval || ' seconds')::INTERVAL")

    // Sort by tier priority — wire/breaking sources processed first
    const sources = [...rawSources].sort((a, b) => {
      const pa = TIER_PRIORITY[a.tier] ?? 5
      const pb = TIER_PRIORITY[b.tier] ?? 5
      return pa - pb
    })

    cycleSpan.attributes['sources.count'] = sources.length
    cycleSpan.attributes['concurrency']   = SCRAPER_CONCURRENCY

    logger.info({ count: sources.length, concurrency: SCRAPER_CONCURRENCY }, 'Starting scrape cycle')

    const cycleStart = Date.now()
    let cycleTotalArticles = 0

    const limit = createSemaphore(SCRAPER_CONCURRENCY)

    const results = await Promise.allSettled(
      sources.map(source =>
        limit(async () => {
          const count = await scrapeSource(source)
          cycleTotalArticles += count
          return count
        })
      )
    )

    const cycleDurationMs = Date.now() - cycleStart
    const succeeded = results.filter(r => r.status === 'fulfilled').length
    const failed    = results.filter(r => r.status === 'rejected').length

    cycleSpan.attributes['articles.total']  = cycleTotalArticles
    cycleSpan.attributes['sources.success'] = succeeded
    cycleSpan.attributes['sources.failed']  = failed

    await recordCycleThroughput(cycleTotalArticles, cycleDurationMs).catch(() => {})

    logger.info(
      { succeeded, failed, total: sources.length, articles: cycleTotalArticles, durationMs: cycleDurationMs },
      'Scrape cycle complete',
    )
  })
}

// ─── SCRAPE SINGLE SOURCE ─────────────────────────────────────────────────
async function scrapeSource(source: ScraperSource): Promise<number> {
  if (!source.rss_feeds?.length && !source.api_endpoint) return 0

  // ── Circuit breaker check ─────────────────────────────────────────────
  if (await isCircuitOpen(source.id)) {
    logger.info({ sourceId: source.id, source: source.slug }, 'Circuit open — skipping source')
    return 0
  }

  // ── HALF_OPEN: allow exactly one probe request ─────────────────────────
  // isCircuitOpen returns false once openUntil has passed (HALF_OPEN state),
  // so multiple concurrent scrapers would all attempt the probe without this gate.
  const circuitState = await getCircuitState(source.id)
  if (circuitState.status === CircuitStatus.HALF_OPEN) {
    const probeAcquired = await acquireProbeSlot(source.id)
    if (!probeAcquired) {
      logger.debug({ sourceId: source.id, source: source.slug }, 'Circuit HALF_OPEN — probe slot taken, skipping cycle')
      return 0
    }
    logger.info({ sourceId: source.id, source: source.slug }, 'Circuit HALF_OPEN — probe request allowed')
  }

  const parser = new Parser({
    timeout:   15_000,
    headers:   FEED_HEADERS,
    customFields: { item: ['media:content', 'content:encoded', 'dc:creator'] },
  })

  let newCount = 0
  let staleCount = 0
  let feedSuccesses = 0
  let feedErrors = 0
  let totalLatencyMs = 0

  for (const feedUrl of (source.rss_feeds ?? [])) {
    try {
      // ── Rate limit per domain ───────────────────────────────────────────
      await acquireRateLimit(feedUrl)

      // ── Fetch with exponential backoff (1 s, 5 s, 30 s) ────────────────
      const fetchStart = Date.now()
      // Read with the news reader's fetch, which decodes gzip, deflate and brotli: rss-parser's own
      // parseURL doesn't, and some servers compress whatever the client asks (Oct 30, 2026: UN News's
      // feed answered gzip to a request that asked for none, "Non-whitespace before first tag", 6 fails)
      const feed = await withRetry(async () => parser.parseString(await fetchUrl(feedUrl)))
      totalLatencyMs += Date.now() - fetchStart
      feedSuccesses++

      for (const item of feed.items ?? []) {
        const url = item.link ?? item.guid
        if (!url) continue

        // Published more than 3 days ago: saved (so it's known) but never
        // turned into a signal, so a feed's backlog doesn't come in as news
        const stale = isStaleItem(item.pubDate)

        // Save raw article
        // Dedup is handled by the DB UNIQUE constraint on url + .onConflict('url').ignore()
        // Redis TTL-based pre-check was too aggressive (7-day TTL blocked all re-crawled RSS items)
        const [article] = await db('raw_articles')
          .insert({
            source_id:    source.id,
            url,
            title:        item.title?.trim(),
            body:         item.contentSnippet ?? item.content ?? item['content:encoded'],
            author:       item.creator ?? item['dc:creator'],
            published_at: item.pubDate ? new Date(item.pubDate) : null,
            hash:         dedup.hash(url + (item.title ?? '')),
            ...(stale ? { processed: true } : {}),
          })
          .onConflict('url')
          .ignore()
          .returning('id')

        if (!article) continue
        if (stale) { staleCount++; continue }

        const articlePayload = {
          articleId:   article.id,
          sourceId:    source.id,
          url,
          title:       item.title ?? '',
          body:        item.contentSnippet ?? item.content ?? '',
          publishedAt: item.pubDate ?? new Date().toISOString(),
          sourceTier:  source.tier,
          sourceTrust: Number(source.trustScore) || 0.5,
        }

        if (kafkaReady && producer) {
          // Publish to Kafka for async processing
          await producer.send({
            topic: 'articles.raw',
            messages: [{ key: source.id, value: JSON.stringify(articlePayload) }],
          })
        } else {
          // Direct mode — process inline without Kafka
          const topicHash = computeTopicHash(articlePayload.title)
          const group = [articlePayload]
          processArticleGroup(topicHash, group).catch(err =>
            logger.warn({ err, url }, 'Direct article processing failed')
          )
        }

        newCount++
      }
    } catch (err) {
      feedErrors++
      logger.warn({ feedUrl, sourceId: source.id, err }, 'Feed parse error after retries')

      // ── Record circuit breaker failure ─────────────────────────────────
      await cbFailure(source.id, source.name)

      // ── Push to dead-letter queue ──────────────────────────────────────
      // Unwrap RetryExhaustedError to surface the root cause message and
      // record the actual attempt count rather than a hardcoded constant.
      const dlqError = err instanceof RetryExhaustedError && err.cause instanceof Error
        ? err.cause.message
        : err instanceof Error ? err.message : String(err)
      const dlqAttempts = err instanceof RetryExhaustedError ? err.attempts : 1
      await pushDLQ({
        feedUrl,
        sourceId:   source.id,
        sourceName: source.name,
        error:      dlqError,
        attempts:   dlqAttempts,
        failedAt:   new Date().toISOString(),
      })

      continue
    }
  }

  // Reset circuit breaker on any success
  if (feedSuccesses > 0) {
    await cbSuccess(source.id)
  }

  // ── Adaptive polling — high-activity sources are backdated so they are
  //    eligible sooner in the next scrape cycle (no DB schema change needed).
  const adaptiveOffsetSec = newCount >= HIGH_VELOCITY_THRESHOLD
    ? Math.round((source.scrape_interval ?? 30) * ADAPTIVE_ACCELERATION_FACTOR)
    : 0

  if (adaptiveOffsetSec > 0) {
    await db('sources').where('id', source.id).update({
      last_scraped: db.raw(`NOW() - INTERVAL '${adaptiveOffsetSec} seconds'`),
    })
    logger.debug({ source: source.slug, newCount, adaptiveOffsetSec }, 'Adaptive polling: accelerated next cycle')
  } else {
    await db('sources').where('id', source.id).update({ last_scraped: new Date() })
  }

  // Record source health with throughput
  if (feedSuccesses === 0 && feedErrors > 0) {
    await recordFailure(source.id, source.name, source.slug, `All ${feedErrors} feed(s) failed to parse`)
  } else {
    const avgLatencyMs = feedSuccesses > 0 ? Math.round(totalLatencyMs / feedSuccesses) : undefined
    await recordSuccess(source.id, source.name, source.slug, avgLatencyMs, newCount)
  }

  if (newCount > 0) {
    logger.debug({ source: source.slug, newCount }, 'Articles scraped')
  }
  if (staleCount > 0) {
    logger.info({ source: source.slug, stale: staleCount }, 'Feed items skipped as old')
  }

  return newCount
}

// ─── VERIFICATION PIPELINE ───────────────────────────────────────────────
async function startVerificationConsumer() {
  if (!verifyConsumer) return

  await verifyConsumer.subscribe({ topic: 'articles.raw', fromBeginning: false })

  await verifyConsumer.run({
    eachBatch: async ({ batch }) => {
      const articles = batch.messages.map(m => JSON.parse(m.value!.toString()))
      
      // Group by topic to find cross-source corroboration
      const grouped = groupByTopic(articles)
      
      for (const [topicHash, group] of grouped) {
        if (group.length === 0) continue

        try {
          await processArticleGroup(topicHash, group)
        } catch (err) {
          logger.error({ topicHash, err }, 'Article group processing failed')
        }
      }
    },
  })
}

interface RawArticle {
  articleId: string
  sourceId:  string
  url:       string
  title:     string
  body:      string
  publishedAt: string
  sourceTier:  string
  sourceTrust: number
}

async function processArticleGroup(topicHash: string, group: RawArticle[]) {
  // One report per article address, whichever news reader gets to it first
  // (H-0014): the newer reader, sources/news-rss.ts, reads some of the same
  // feeds. An article it is storing right now is left out (and stays
  // unprocessed, so the next start's backfill joins it to that report); one
  // it holds already brings the group to its report.
  const { articles, claims, heldBy } = await claimArticleGroup(group)
  if (articles.length === 0) return
  try {
    await storeArticleGroup(topicHash, articles, heldBy, claims)
  } finally {
    await claims.release().catch(() => {})   // nothing stored: the other reader may store them
  }
}

async function storeArticleGroup(topicHash: string, articles: RawArticle[], heldBy: string | null, claims: ArticleClaims) {
  // Check if we already have a signal for this topic, or one that holds one of these articles
  const topicHeld = await redis.get(`signal:topic:${topicHash}`)
  const existing = heldBy ? JSON.stringify({ id: heldBy }) : topicHeld

  if (existing) {
    // Update existing signal with the outlets it doesn't have yet. An article
    // from an outlet already on the signal (or a sibling feed of it, same
    // website) is not another source.
    const signalId = JSON.parse(existing).id
    await claims.keep(String(signalId)).catch(() => {})
    // Later articles on this topic join that report too
    if (heldBy && !topicHeld) await redis.set(`signal:topic:${topicHash}`, existing, 'EX', 86400, 'NX').catch(() => {})
    const held = await db('signals').where('id', signalId).first('title', 'source_ids', 'original_urls') as
      { title?: unknown; source_ids?: unknown; original_urls?: unknown } | undefined
    const heldUrls = (Array.isArray(held?.original_urls) ? held!.original_urls as unknown[] : []).map(String)
    const heldTitle = typeof held?.title === 'string' ? held.title : null
    const counted = new Set([
      ...(Array.isArray(held?.source_ids) ? held!.source_ids as unknown[] : []).map(String),
      ...heldUrls.map(hostOf),
    ].filter(Boolean))
    for (const article of articles) {
      const outlet = hostOf(article.url) || article.sourceId
      if (!outlet || counted.has(outlet)) continue
      counted.add(outlet)
      // A copy (same article slug, or the same headline word for word) is listed
      // with the story but isn't another independent source
      const copy = isCopyOf({ url: article.url, title: article.title }, { urls: heldUrls, title: heldTitle })
      heldUrls.push(article.url)
      await db('signals')
        .where('id', signalId)
        .update({
          ...(copy ? {} : { source_count: db.raw('source_count + 1') }),
          // array_append, not `|| ARRAY[?]::uuid[]`: source_ids is text[] in
          // production, and text[] || uuid[] made every update fail, so a signal
          // never gained its later sources
          source_ids:    db.raw('array_append(source_ids, ?)', [article.sourceId]),
          original_urls: db.raw('array_append(original_urls, ?)', [cleanUrl(article.url)]),
          last_updated:  new Date(),
        })
      if (copy) continue
      // A new outlet with the same story can verify it (it never did before,
      // so multi-outlet news stories stayed pending)
      await confirmMergedArticle(signalId, {
        title:        article.title,
        source_id:    outlet,
        published_at: article.publishedAt ? new Date(article.publishedAt) : new Date(),
      }).catch(err => logger.warn({ err, signalId }, 'Merged-article check failed (non-fatal)'))
    }

    await db('raw_articles')
      .whereIn('id', articles.map(a => a.articleId))
      .update({ processed: true, signal_id: signalId })

    return
  }

  // Representative article (highest trust source)
  const primary = articles.sort((a, b) => b.sourceTrust - a.sourceTrust)[0]

  // AI classification — traced
  const classification = await startSpan('pipeline.classify', async (span) => {
    span.attributes['article.url'] = primary.url
    return classifyContent(primary.title, primary.body)
  })

  // Geo extraction — traced
  const geo = await startSpan('pipeline.geo', async (span) => {
    span.attributes['title'] = primary.title.slice(0, 80)
    // (the headline first, then its article: M57, Oct 30, 2026)
    return extractGeo(primary.title, primary.body ?? '')
  })

  // One article per independent outlet: sibling feeds of one website are one
  // source, and so are copies of one article on other sites (same slug, or a
  // wire headline reprinted word for word; see pipeline/independence.ts)
  const outlets = independentReports(
    [...new Map(articles.map(a => [hostOf(a.url) || a.sourceId, a])).values()],
    a => ({ source_id: hostOf(a.url) || a.sourceId, url: a.url, title: a.title }),
  )
  const reliability = computeReliability(outlets)

  // Create signal
  const title = withoutOutletName(decodeEntities(primary.title), primary.url)
  const row: Record<string, unknown> = {
    title,
    // The classifier's summary when it says more than the headline, else the
    // article's opening from its feed, else none (H-0024: the word rules'
    // summary is the headline again)
    summary:          articleSummary(classification.summary, primary.body, title),
    category:         classification.category,
    severity:         classification.severity,
    status:           reliability > 0.85 ? 'verified' : 'pending',
    verified_at:      reliability > 0.85 ? new Date() : null,
    reliability_score: reliability,
    source_count:     outlets.length,
    source_ids:       articles.map(a => a.sourceId),
    original_urls:    articles.map(a => cleanUrl(a.url)),
    location:         geo.point ? db.raw(`ST_MakePoint(?, ?)`, [geo.lng, geo.lat]) : null,
    location_name:    geo.name,
    country_code:     geo.countryCode,
    region:           geo.region,
    tags:             classification.tags,
    language:         classification.language ?? 'en',
    event_time:       primary.publishedAt ? new Date(primary.publishedAt) : null,
  }
  if (await signalsHavePublishedAt()) row.published_at = publishedAtFor(primary.publishedAt)
  const [signal] = await db('signals')
    .insert(row)
    .returning('*')
  // This report holds these articles now: the other reader won't store them again
  await claims.keep(String(signal.id)).catch(() => {})
  // A story pinned at its country: the bigger town list looks for its town (pipeline/wikidata-towns.ts; recording only,
  // in memory here, checked once a minute)
  checkCountryPin({ id: String(signal.id), title, body: primary.body, countryCode: geo.countryCode, name: geo.name, category: classification.category })

  // ── Gemini intelligence enrichment (async, non-blocking) ──
  if (geminiEnabled) {
    enrichSignalWithGemini(signal.title, primary.body ?? primary.title, signal.location_name)
      .then(async enrichment => {
        if (!enrichment) return
        await db('signals').where('id', signal.id).update({
          summary:           enrichment.enhancedSummary || signal.summary,
          tags:              enrichment.keyEntities.slice(0, 8),
          gemini_enriched:   true,
          gemini_context:    enrichment.geopoliticalContext,
          gemini_confidence: enrichment.confidence,
          // Upgrade severity if Gemini flags as critical/high and current is lower
          ...(enrichment.threatLevel === 'critical' && signal.severity !== 'critical' ? { severity: 'critical' } : {}),
          ...(enrichment.threatLevel === 'high' && signal.severity === 'medium' ? { severity: 'high' } : {}),
        }).catch(() => {}) // non-fatal
      })
      .catch(() => {})
  }

  // ── Multimedia media extraction (async, non-blocking) ──
  // Extract YouTube / podcast URLs from the article and store in signal_media.
  // Failures here must never fail signal ingestion.
  ;(async () => {
    try {
      const mediaItems = extractMediaFromContent(primary.url, primary.body, primary.url)
      if (mediaItems.length > 0) {
        await db('signal_media').insert(
          mediaItems.map(item => ({
            signal_id:   signal.id,
            media_type:  item.type,
            url:         item.url,
            embed_id:    item.embedId   ?? null,
            title:       item.title     ?? null,
            source_name: item.sourceName ?? null,
          })),
        )
        logger.info({ signalId: signal.id, count: mediaItems.length }, '[MEDIA] signal %s: %d media items extracted', signal.id, mediaItems.length)
      }
    } catch (err) {
      logger.warn({ err, signalId: signal.id }, '[MEDIA] media extraction failed (non-fatal)')
    }
  })()

  // Cache topic → signal mapping
  await redis.setex(`signal:topic:${topicHash}`, 86400, JSON.stringify({ id: signal.id }))

  // Mark articles processed
  await db('raw_articles')
    .whereIn('id', articles.map(a => a.articleId))
    .update({ processed: true, signal_id: signal.id })

  // Run verification — traced
  const verificationResult = await startSpan('pipeline.verify', async (span) => {
    span.attributes['signal.id']       = String(signal.id)
    span.attributes['articles.count']  = articles.length
    return verifySignal(signal, outlets)
  })
  if (verificationResult.status !== signal.status) {
    // (a score from every check passing is 1.0: no story shows 100%)
    const score = Math.min(verificationResult.score, RELIABILITY_CEILING)
    await db('signals').where('id', signal.id).update({
      status:            verificationResult.status,
      reliability_score: score,
      verified_at:       verificationResult.status === 'verified' ? new Date() : null,
    })
    signal.status = verificationResult.status
    signal.reliability_score = score
  }

  // ── Cross-source event correlation (async, non-blocking) ──
  // Detect when multiple OSINT feeds report on the same underlying event
  try {
    const candidate: CorrelationCandidate = {
      id:               String(signal.id),
      title:            signal.title,
      category:         signal.category,
      severity:         signal.severity,
      // Same key the correlation engine derives for stored signals (website first)
      source_id:        sourceKey([primary.sourceId], [primary.url], primary.sourceId),
      url:              primary.url ?? null,
      location_name:    signal.location_name ?? null,
      lat:              geo.lat ?? null,
      lng:              geo.lng ?? null,
      published_at:     primary.publishedAt ? new Date(primary.publishedAt) : new Date(),
      reliability_score: signal.reliability_score,
      tags:             signal.tags ?? [],
    }

    const cluster = await correlateSignal(candidate)

    if (cluster) {
      logger.info({
        signalId:     signal.id,
        clusterId:    cluster.cluster_id,
        clusterSize:  cluster.signal_ids.length,
        corrType:     cluster.correlation_type,
        corrScore:    cluster.correlation_score.toFixed(2),
      }, 'Signal correlated into event cluster')
    }
  } catch (err) {
    // Correlation is non-fatal — signal was already persisted
    logger.warn({ err, signalId: signal.id }, 'Correlation failed (non-fatal)')
  }

  // Auto-create a post so the global feed shows real content
  try {
    const botUser = await db('users')
      .where('account_type', 'official')
      .orWhere('account_type', 'ai')
      .first('id')

    if (botUser) {
      // The headline, and the summary only when it says more (H-0024)
      const content = storyPostText(String(signal.title ?? ''), signal.summary)

      const sourceName = await db('sources').where('id', primary.sourceId).first('name')

      // Only create if no post already exists for this signal
      const existingPost = await db('posts').where('signal_id', signal.id).first('id')
      if (!existingPost) {
        const [autoPost] = await db('posts').insert({
          author_id:        botUser.id,
          post_type:        'signal',
          content,
          signal_id:        signal.id,
          source_url:       primary.url,
          source_name:      sourceName?.name ?? null,
          tags:             signal.tags ?? [],
          location_name:    signal.location_name ?? null,
          reliability_score: signal.reliability_score,
          language:         signal.language ?? 'en',
        }).returning('id')

        // Notify the API search consumer so the auto-post is indexed
        if (kafkaReady && producer && autoPost) {
          await producer.send({
            topic: 'posts.created',
            messages: [{ value: JSON.stringify({ id: autoPost.id }) }],
          }).catch(() => {})
        }
      }
    }
  } catch (err) {
    logger.warn({ err, signalId: signal.id }, 'Auto-post creation failed (non-fatal)')
  }

  // Publish to Kafka → WebSocket broadcast (optional)
  if (kafkaReady && producer) {
    await producer.send({
      topic: 'signals.verified',
      messages: [{
        key:   signal.category,
        value: JSON.stringify({
          event:   'signal.new',
          payload: signal,
          filter:  { category: signal.category, severity: signal.severity },
        }),
      }],
    })
  }

  logger.info({
    signalId: signal.id,
    title:    signal.title.slice(0, 60),
    category: signal.category,
    severity: signal.severity,
    sources:  articles.length,
    reliability: reliability.toFixed(2),
  }, 'Signal created')
}

// ─── TRENDING ────────────────────────────────────────────────────────────
async function updateTrending() {
  for (const window of ['1h', '6h', '24h'] as const) {
    try {
      const topics = await computeTrending(window)

      await db.transaction(async trx => {
        // Ensure 'window' column exists (may be missing on older DB schemas)
        const hasWindowCol = await trx.raw(`
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'trending_topics' AND column_name = 'window' LIMIT 1
        `)
        if (!hasWindowCol.rows?.length) {
          await trx.raw(`ALTER TABLE trending_topics ADD COLUMN IF NOT EXISTS window VARCHAR(20) NOT NULL DEFAULT '1h'`)
          await trx.raw(`ALTER TABLE trending_topics DROP CONSTRAINT IF EXISTS trending_topics_tag_window_snapshot_at_key`)
          await trx.raw(`ALTER TABLE trending_topics ADD CONSTRAINT trending_topics_tag_window_snapshot_at_key UNIQUE(tag, window, snapshot_at)`)
          logger.info('Added missing "window" column to trending_topics')
        }

        // Clear old snapshot for this window
        await trx('trending_topics')
          .where('window', window)
          .where('snapshot_at', '<', db.raw("NOW() - INTERVAL '3 hours'"))
          .delete()

        if (topics.length > 0) {
          await trx('trending_topics').insert(topics.map(t => ({ ...t, window, snapshot_at: new Date() })))
        }
      })

      // Publish to Redis for WS broadcast
      await redis.publish('wp:trending.update', JSON.stringify({
        event:   'trending.update',
        payload: { topics, window },
      }))
    } catch (err) {
      logger.error({ window, err }, 'Trending update failed')
    }
  }
}

// ─── HELPERS ─────────────────────────────────────────────────────────────
function groupByTopic(articles: Array<{ title: string; sourceId: string; articleId: string; sourceTrust: number; url: string; body: string; publishedAt: string; sourceTier: string }>) {
  // Simple grouping by title similarity (real impl would use semantic embeddings)
  const groups = new Map<string, typeof articles>()
  
  for (const article of articles) {
    const key = computeTopicHash(article.title)
    const group = groups.get(key) ?? []
    group.push(article)
    groups.set(key, group)
  }
  
  return groups
}

function computeTopicHash(title: string): string {
  // Normalize title to a topic fingerprint
  const normalized = title
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .split(/\s+/)
    .filter(w => w.length > 3)
    .slice(0, 5)
    .sort()
    .join('_')
  return normalized
}

/**
 * Compute initial reliability score for a signal from its source articles.
 *
 * Four weighted factors:
 *   1. Source count       (0.30) — more independent sources = higher confidence
 *   2. Trust-weighted avg (0.30) — weighted by tier: wire > institutional > regional > community
 *   3. Tier authority     (0.25) — bonus for wire/institutional presence
 *   4. Tier diversity     (0.15) — bonus when sources span multiple tiers
 */
function computeReliability(articles: Array<{ sourceTrust: number | string; sourceTier: string }>): number {
  if (articles.length === 0) return 0

  // Tier authority weights — wire and institutional sources count more heavily
  const TIER_WEIGHTS: Record<string, number> = {
    wire: 1.5, institutional: 1.3, breaking: 1.1, regional: 1.0, community: 0.7,
  }

  // 1. Source count score (diminishing returns: 1→0.33, 2→0.67, 3→1.0, 4+→1.0)
  const countScore = Math.min(articles.length / 3, 1) * 0.30

  // 2. Trust-weighted average — higher-tier sources get more weight
  let weightedTrustSum = 0
  let weightSum = 0
  for (const a of articles) {
    const trust  = Number(a.sourceTrust || 0)
    const tw     = TIER_WEIGHTS[a.sourceTier] ?? 1.0
    weightedTrustSum += trust * tw
    weightSum += tw
  }
  const avgTrust  = weightSum > 0 ? weightedTrustSum / weightSum : 0
  const trustScore = (isNaN(avgTrust) ? 0 : avgTrust) * 0.30

  // 3. Tier authority: does the article set include a wire or institutional source?
  const hasWire          = articles.some(a => a.sourceTier === 'wire')
  const hasInstitutional = articles.some(a => a.sourceTier === 'institutional')
  const tierAuthority = hasWire ? 0.25
    : hasInstitutional ? 0.20
    : articles.some(a => Number(a.sourceTrust || 0) >= 0.8) ? 0.12
    : 0.05

  // 4. Tier diversity: sources from multiple tiers strengthen the signal
  const uniqueTiers = new Set(articles.map(a => a.sourceTier)).size
  const tierDiversity = uniqueTiers >= 3 ? 0.15
    : uniqueTiers >= 2 ? 0.10
    : 0.03

  const result = countScore + trustScore + tierAuthority + tierDiversity
  return isNaN(result) ? 0.1 : Math.min(Math.max(result, 0), 1)
}

bootstrap().catch(err => {
  logger.error(err, 'Scraper fatal error')
  process.exit(1)
})

/** The last real joining run's story pairs (its two records in Redis), kept for the join shadow test */
async function keepRealJoinsForShadow(): Promise<void> {
  if (Date.now() >= JOIN_SHADOW_UNTIL + 6 * 3_600_000) return
  const [w, m] = await Promise.all([redis.get(JOIN_RECORD_KEY), redis.get(MEANING_RECORD_KEY)])
  const parse = (v: string | null) => { try { return v ? JSON.parse(v) as Record<string, unknown> : {} } catch { return {} } }
  const words = parse(w).found
  const joins = parse(m).joins
  await recordRealJoins(
    Array.isArray(words) ? words.filter((p): p is [string, string] => Array.isArray(p) && p.length === 2) : [],
    Array.isArray(joins) ? joins.filter((j): j is { a: string; b: string } => !!j && typeof j.a === 'string' && typeof j.b === 'string') : [],
  )
}
