/**
 * Shared Signal Insertion Helper
 *
 * Provides a unified function for OSINT source pollers to insert signals
 * and automatically run cross-source event correlation. This ensures every
 * signal — whether from RSS-based scrapers or OSINT API pollers — flows
 * through the correlation engine.
 *
 * Usage:
 *   import { insertAndCorrelate } from '../pipeline/insert-signal'
 *
 *   const signal = await insertAndCorrelate({
 *     title, summary, category, severity, reliability_score,
 *     source_count: 1, source_ids: [sourceId],
 *     location: db.raw(`ST_MakePoint(?, ?)`, [lng, lat]),
 *     location_name, country_code, region, tags,
 *     language: 'en', event_time: new Date(pubDate),
 *   }, { lat, lng, sourceId })
 *
 * @module pipeline/insert-signal
 */

import { db } from '../lib/postgres'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'
import { correlateSignal, corroborateWithDuplicate, storyWords } from './correlate'
import { countryNameOf } from './world-countries'
import { placesInText } from './geo'
import { indicPlaces } from './indic-places'
import { cyrillicPlaces } from './cyrillic-places'
import { cjkPlaces } from './cjk-places'
import { namesInTitle } from './world-names'
import { checkCountryPin } from './wikidata-towns'
import type { CorrelationCandidate } from './correlate'
import { recordSuccess } from '../health'
import { computeReliabilityScore, maxSeverityForSourceCount } from './reliability-score'
import { dedup } from './dedup'
import { processSignalForKnowledgeGraph, extractEntitiesRuleBased, upsertEntityNode } from './entity-graph'
import { fingerprintSignal } from './fingerprints'
import { signalsHavePublishedAt, publishedAtFor, sourceKey } from './signal-columns'
import { decodeEntities, cleanUrl, cleanTitle, summaryWithoutNotes, feedText, HTML_TAG_RE, withoutOutletName } from './text'

/**
 * The countries a headline names in any script, as the story matcher reads them (Nov 20, 2026), named as the
 * gazetteer names them ("United States"), at most two. The rules read English names in Latin letters: of 30,323
 * reports of 13 hours, they found a place in the headlines of under 1% of those in Arabic, Russian or Chinese; with
 * the countries the matcher reads in Arabic, Cyrillic, Greek, Chinese, Japanese, Korean and Thai letters, 40%, 41%
 * and 17%. Used when the rules found no place.
 */
export function matcherCountries(title: string): string[] {
  const out: string[] = []
  for (const word of storyWords(title)) {
    if (!word.startsWith('@') || out.length >= 2) continue
    const name = countryNameOf(word.slice(1))
    // as the gazetteer names it, or not at all: a name it doesn't know would be dropped by the start-up repair
    const [place] = name ? placesInText(name) : []
    if (place && !out.includes(place)) out.push(place)
  }
  return out
}

/**
 * The places a headline names in another script, for a report the rules found no place in, at most two: its
 * countries as the matcher reads them, then the places of India, Nepal and Bangladesh in their scripts
 * (indic-places.ts), of Ukrainian and the Ukrainian cities in Russian (cyrillic-places.ts) and the cities and
 * provinces in Chinese, Japanese and Korean (cjk-places.ts, Nov 20, 2026)
 */
export function scriptPlaces(title: string): string[] {
  const out: string[] = []
  for (const name of [...matcherCountries(title), ...indicPlaces(title), ...cyrillicPlaces(title), ...cjkPlaces(title)]) {
    if (!out.includes(name)) out.push(name)
    if (out.length >= 2) break
  }
  return out
}

/**
 * The people, places and organisations a headline in another language names in that language (world-names.ts, Nov 21,
 * 2026), those the rules didn't find already: the rules read English names in Latin letters, so on Nov 20-21 they
 * linked 28% of the headlines in other languages to a name, three quarters of the reports, against 55% of the English
 */
export function ownLanguageNames(title: string, lang: string, found: ReadonlyArray<{ name: string; type: string }>): Array<{ name: string; type: 'location' | 'person' | 'organisation'; salience: number }> {
  const have = new Set(found.map(e => `${e.type}:${e.name.toLowerCase()}`))
  return namesInTitle(title, lang)
    .filter(e => !have.has(`${e.type}:${e.name.toLowerCase()}`))
    .map(e => ({ name: e.name, type: e.type, salience: 0.5 }))
}

/** Signal ids are UUIDs; the dedup store can also hold '1' or 'pending' */
const SIGNAL_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ─── Alert Tier Classification (inlined — canonical in apps/api/src/lib/alert-tier.ts) ──
const FLASH_RELIABILITY_THRESHOLD = 0.65
const ELEVATED_CATEGORIES = new Set(['breaking', 'conflict', 'disaster'])

function computeAlertTier(
  severity: string,
  reliabilityScore: number,
  category: string,
  zScoreBoost: boolean = false,
): 'FLASH' | 'PRIORITY' | 'ROUTINE' {
  let tier: 'FLASH' | 'PRIORITY' | 'ROUTINE' = 'ROUTINE'

  if (severity === 'critical') {
    tier = (reliabilityScore >= FLASH_RELIABILITY_THRESHOLD || category === 'breaking')
      ? 'FLASH' : 'PRIORITY'
  } else if (severity === 'high' || ELEVATED_CATEGORIES.has(category)) {
    tier = 'PRIORITY'
  }

  // Z-score escalation: if this category is experiencing anomalous volume (≥2σ),
  // boost the tier by one level — surfaces signals in unusual surges faster
  if (zScoreBoost && tier !== 'FLASH') {
    tier = tier === 'ROUTINE' ? 'PRIORITY' : 'FLASH'
  }

  return tier
}

/**
 * Check if the signal's category is currently experiencing anomalous volume
 * by reading the cached z-score of its 30-day baseline (Redis; kept by the
 * hosted build's engine, so never set in the open-source edition).
 */
async function checkZScoreBoost(category: string): Promise<boolean> {
  try {
    const cached = await redis.get(`engine:baseline:${category}:global:all`)
    if (!cached) return false
    const stats = JSON.parse(cached)
    // Boost if 7-day z-score ≥ 2.0 (anomalous surge)
    return (stats.z_score_7d ?? 0) >= 2.0
  } catch {
    return false
  }
}

/** Extra metadata not in the DB row but needed for correlation */
export interface CorrelationMeta {
  lat?: number | null
  lng?: number | null
  sourceId: string
  /** Human-readable source name for health tracking (defaults to sourceId) */
  sourceName?: string
  /** URL-safe source slug for health tracking (defaults to sourceId) */
  sourceSlug?: string
  /**
   * The news article this signal is, for news readers only: one stored
   * report per article address, whichever reader gets to it first (H-0014;
   * dedup.claimArticle). Not for sensor or alert sources, whose many events
   * can share one page.
   */
  articleUrl?: string | null
}

/**
 * Insert a signal into the database and run correlation.
 *
 * @param signalData - Columns for the `signals` table insert
 * @param meta - Lat/lng and sourceId for correlation scoring
 * @returns The inserted signal row (with id)
 */

/**
 * A signal's title and summary without HTML codes (and the summary without
 * feed footers or the outlet note), and its links with "&" for "&amp;". Changes the row in place (insertAndCorrelate has always
 * updated the caller's row, e.g. its reliability score) and returns it.
 */
export function cleanSignalText(row: Record<string, unknown>): Record<string, unknown> {
  // (and without the outlet's name its page title ends with, "… - The Korea Times")
  const firstUrl = Array.isArray(row.original_urls) && typeof row.original_urls[0] === 'string' ? cleanUrl(row.original_urls[0]) : null
  if (typeof row.title === 'string') row.title = withoutOutletName(cleanTitle(row.title), firstUrl)
  // Feed footers ("The post … appeared first on …", "Read More: <link>"), the
  // outlet note RSS used to add, and a summary that only repeats the headline
  // aren't the story (a summary with nothing else left is stored as null)
  if (typeof row.summary === 'string') {
    // HTML a source sent, written out or encoded ("&lt;p&gt;"), as plain text
    const text = HTML_TAG_RE.test(row.summary) ? feedText(row.summary) : decodeEntities(row.summary)
    row.summary = summaryWithoutNotes(text, typeof row.title === 'string' ? row.title : '')
  }
  if (Array.isArray(row.original_urls)) {
    row.original_urls = row.original_urls.map(u => (typeof u === 'string' ? cleanUrl(u) : u))
  }
  return row
}

/**
 * How long storing and story-matching take (Nov 19, 2026): the news reader covered about two feeds a minute with
 * two or six read at once, so a step after the fetch works one item at a time. Totals since the scraper started;
 * the news reader publishes them with its own (readerTiming in news-rss.ts).
 */
export const insertTimings = { inserts: 0, insertMs: 0, correlations: 0, correlateMs: 0, dedupMs: 0 }

export async function insertAndCorrelate(
  incoming: Record<string, unknown>,
  meta: CorrelationMeta,
): Promise<Record<string, unknown>> {
  // Every source's signal comes through here: HTML codes in the title and
  // summary become characters, and "&amp;" in links becomes "&"
  const signalData = cleanSignalText(incoming)

  // 0. Extract raw fields used throughout
  const rawSeverity  = String(signalData.severity ?? 'low')
  const rawCategory  = String(signalData.category ?? 'other')
  const sourceCount  = Number(signalData.source_count ?? 1)
  const rawSummary   = String(signalData.summary ?? '')
  const rawTitle     = String(signalData.title ?? '')
  const rawTags      = Array.isArray(signalData.tags) ? signalData.tags as string[] : []

  // 0. One report per news article (H-0014): the other news reader
  //    (processArticleGroup in index.ts) may be storing this same article, or
  //    hold it already. Then nothing is stored: it's the same article from
  //    the same website, not another outlet.
  let articleClaim: { key: string; seen: string | null } | null = null
  if (meta.articleUrl) {
    articleClaim = await dedup.claimArticle(meta.articleUrl).catch(() => null)
    if (articleClaim && articleClaim.seen !== null) {
      logger.debug({ title: rawTitle.slice(0, 80), heldBy: articleClaim.seen }, 'Article already stored by the other news reader — skipping insert')
      recordSuccess(meta.sourceId, meta.sourceName ?? meta.sourceId, meta.sourceSlug ?? meta.sourceId, undefined, 1).catch(() => {})
      return { id: null, title: rawTitle, _skipped: true } as any
    }
  }
  /** Who holds the claimed article in the end: a report's id, or nobody (the claim is let go) */
  const settleArticle = async (heldBy: string | null): Promise<void> => {
    if (!articleClaim) return
    const claim = articleClaim
    articleClaim = null
    await (heldBy ? dedup.rememberArticle(claim.key, heldBy) : dedup.releaseArticle(claim.key)).catch(() => {})
  }

  // 0a. Cross-source event dedup — skip if a very similar signal was already
  //     inserted within the last 6 hours. This prevents the same earthquake,
  //     fire, or conflict report from appearing multiple times in the feed
  //     when covered by different sources. A duplicate from another outlet
  //     still counts as corroboration for the signal that holds the event.
  let crossSourceKey: string | null = null
  try {
    const tDedup = Date.now()
    const { key, seen } = await dedup.claimCrossSource(rawTitle, rawCategory)
    insertTimings.dedupMs += Date.now() - tDedup
    crossSourceKey = key
    if (seen !== null) {
      // The held signal takes this article's link when the article corroborates it
      let corroborated = false
      if (SIGNAL_ID_RE.test(seen)) {
        const urls = Array.isArray(signalData.original_urls) ? signalData.original_urls : []
        corroborated = await corroborateWithDuplicate(seen, {
          title:        rawTitle,
          category:     rawCategory,
          severity:     rawSeverity,
          source_id:    sourceKey(signalData.source_ids, urls, meta.sourceId),
          url:          typeof urls[0] === 'string' ? urls[0] : null,
          lat:          meta.lat ?? null,
          lng:          meta.lng ?? null,
          published_at: publishedAtFor(signalData.event_time),
        }).catch(err => { logger.warn({ err, signalId: seen }, 'Duplicate corroboration failed (non-fatal)'); return false })
      }
      // so that signal holds the article; otherwise the other reader may still store it
      await settleArticle(corroborated ? seen : null)
      logger.debug({ title: rawTitle.slice(0, 80), category: rawCategory }, 'Cross-source duplicate — skipping insert')
      // Still record source health so the source appears active
      recordSuccess(
        meta.sourceId,
        meta.sourceName ?? meta.sourceId,
        meta.sourceSlug ?? meta.sourceId,
        undefined,
        1,
      ).catch(() => {})
      return { id: null, title: rawTitle, _skipped: true } as any
    }
  } catch {
    // Non-fatal — proceed with insert if dedup check fails
  }

  // 0b. Dynamic reliability scoring — adds per-signal variance

  const dynamicScore = computeReliabilityScore({
    baseReliability: Number(signalData.reliability_score ?? 0.5),
    severity:        rawSeverity,
    category:        rawCategory,
    hasSummary:      rawSummary.length > 0 && rawSummary !== rawTitle,
    hasLocation:     !!(meta.lat != null && meta.lng != null),
    tagCount:        rawTags.length,
    isStateMedia:    rawTags.includes('state-media'),
    sourceCount,
    language:        String(signalData.language ?? 'en'),
  })
  signalData.reliability_score = dynamicScore

  // 0c. Corroboration threshold — cap severity for single-source signals
  const maxSev = maxSeverityForSourceCount(sourceCount, rawCategory)
  const SEVERITY_RANK: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 }
  const MAX_RANK = SEVERITY_RANK[maxSev] ?? 4
  const currentRank = SEVERITY_RANK[rawSeverity] ?? 1
  if (currentRank > MAX_RANK) {
    signalData.severity = maxSev
    logger.info({
      title:      rawTitle.slice(0, 80),
      original:   rawSeverity,
      capped:     maxSev,
      sourceCount,
      category:   rawCategory,
    }, 'Severity capped by corroboration threshold')
  }

  // 1. Compute alert tier before insert (FLASH/PRIORITY/ROUTINE urgency classification)
  // Check if this category is in an anomalous surge (z-score ≥ 2σ) — boosts tier
  const zScoreBoost = await checkZScoreBoost(rawCategory)
  const alertTierComputed = computeAlertTier(
    String(signalData.severity ?? 'low'),
    dynamicScore,
    rawCategory,
    zScoreBoost,
  )
  const signalWithTier: Record<string, unknown> = { ...signalData, alert_tier: alertTierComputed }
  // Rows without published_at are invisible to re-scoring, geo validation and
  // source reputation, which all filter on it (see signal-columns.ts)
  if (signalWithTier.published_at == null && await signalsHavePublishedAt()) {
    signalWithTier.published_at = publishedAtFor(signalData.event_time)
  }

  // 1. Insert the signal
  let signal: Record<string, any>
  try {
    const tInsert = Date.now()
    ;[signal] = await db('signals').insert(signalWithTier).returning('*')
    insertTimings.inserts++; insertTimings.insertMs += Date.now() - tInsert
  } catch (err) {
    await settleArticle(null)
    // ...and the event's claim, so the next read can store it (dedup.releaseCrossSource, Nov 10, 2026)
    if (crossSourceKey) await dedup.releaseCrossSource(crossSourceKey).catch(() => {})
    throw err
  }

  // Remember which signal holds this event, so later reports of it from other
  // outlets can corroborate it (see 0a), and this article (see 0)
  if (crossSourceKey && signal?.id) {
    dedup.rememberCrossSource(crossSourceKey, String(signal.id)).catch(() => {})
  }
  await settleArticle(signal?.id ? String(signal.id) : null)

  // A story pinned at its country: the bigger town list looks for its town in its headline and summary
  // (wikidata-towns.ts; recording only, in memory, checked once a minute). Until Dec 7 evening only the other news
  // reader's stories were looked at (index.ts): 23 from noon to 7 PM ET, of the thousands pinned at their country.
  if (signal?.id) {
    checkCountryPin({
      id: String(signal.id), title: String(signal.title ?? rawTitle), body: String(signal.summary ?? rawSummary),
      countryCode: typeof signal.country_code === 'string' ? signal.country_code : null,
      name: typeof signal.location_name === 'string' ? signal.location_name : null,
      category: typeof signal.category === 'string' ? signal.category : rawCategory,
    })
  }

  // 1a. Record source health so the stability tracker can see this source as active.
  //     Non-blocking — a health tracking failure must never fail signal insertion.
  recordSuccess(
    meta.sourceId,
    meta.sourceName ?? meta.sourceId,
    meta.sourceSlug ?? meta.sourceId,
    undefined,
    1,
  ).catch(err => logger.debug({ err, sourceId: meta.sourceId }, 'Health recordSuccess failed (non-fatal)'))

  // 2. Run cross-source correlation (non-blocking — errors are non-fatal)
  try {
    const candidate: CorrelationCandidate = {
      id:               String(signal.id),
      title:            String(signal.title ?? ''),
      category:         String(signal.category ?? ''),
      severity:         String(signal.severity ?? 'low'),
      // Same key the correlation engine derives for stored signals, so two
      // signals only count as independent when they come from different outlets
      source_id:        sourceKey(signal.source_ids, signal.original_urls, meta.sourceId),
      url:              Array.isArray(signal.original_urls) && typeof signal.original_urls[0] === 'string' ? signal.original_urls[0] : null,
      location_name:    signal.location_name ?? null,
      lat:              meta.lat ?? null,
      lng:              meta.lng ?? null,
      published_at:     signal.event_time ?? signal.created_at ?? new Date(),
      reliability_score: Number(signal.reliability_score ?? 0.5),
      tags:             Array.isArray(signal.tags) ? signal.tags : [],
      // (the translated look, Dec 5, 2026: cross-language.ts)
      language:         typeof signal.language === 'string' ? signal.language.trim() : null,
    }

    const tCorrelate = Date.now()
    const cluster = await correlateSignal(candidate)
    insertTimings.correlations++; insertTimings.correlateMs += Date.now() - tCorrelate

    if (cluster) {
      logger.info({
        signalId:    signal.id,
        clusterId:   cluster.cluster_id,
        clusterSize: cluster.signal_ids.length,
        corrType:    cluster.correlation_type,
        corrScore:   cluster.correlation_score.toFixed(2),
      }, 'OSINT signal correlated into event cluster')
    }
  } catch (err) {
    logger.warn({ err, signalId: signal.id }, 'OSINT signal correlation failed (non-fatal)')
  }

  // 3. Publish every signal to Redis so the live map WebSocket feed shows all new
  //    signals in real time — not just breaking/critical ones. The API-side ws/handler
  //    calls checkAndEmitBreakingAlert() for all signal.new events; that function
  //    performs its own severity/reliability gate, so it's safe to publish everything.
  try {
    const alertTier       = String(signal.alert_tier ?? alertTierComputed)
    const reliabilityScore = Number(signal.reliability_score ?? 0)

    // Include lat/lng so the live map WebSocket handler can render real-time pins.
    // extractLatLng() in the frontend requires these fields; without them the signal
    // is silently dropped from the map even when location data exists in the DB.
    const geoFields: Record<string, number> = {}
    if (meta.lat != null && meta.lng != null && isFinite(meta.lat) && isFinite(meta.lng)) {
      geoFields.lat = meta.lat
      geoFields.lng = meta.lng
    }

    await redis.publish('wp:signal.new', JSON.stringify({
      event: 'signal.new',
      payload: {
        id:               String(signal.id),
        title:            String(signal.title ?? ''),
        category:         String(signal.category ?? ''),
        severity:         String(signal.severity ?? 'low'),
        alert_tier:       alertTier,
        reliability_score: reliabilityScore,
        location_name:    signal.location_name ?? undefined,
        country_code:     signal.country_code ?? undefined,
        source_url:       signal.source_url ?? undefined,
        created_at:       signal.created_at instanceof Date
          ? signal.created_at.toISOString()
          : String(signal.created_at ?? new Date().toISOString()),
        ...geoFields,
      },
    }))

    if (alertTier === 'FLASH') {
      logger.warn({
        signalId:  signal.id,
        title:     signal.title,
        alertTier,
        severity:  String(signal.severity ?? 'low'),
        reliabilityScore,
      }, '[ALERT] FLASH tier signal — immediate dispatch triggered')
    }
  } catch (err) {
    logger.warn({ err, signalId: signal.id }, 'Breaking alert publish failed (non-fatal)')
  }

  // 4. Knowledge Graph — extract entities and build relationship graph.
  //    Cost control: rule-based extraction for ALL signals (free, decent quality).
  //    LLM extraction reserved for high/critical severity only (precision matters).
  try {
    const signalSeverity = String(signal.severity ?? 'low')
    const signalTitle    = String(signal.title ?? '')
    const signalSummary  = String(signal.summary ?? '')
    const signalId       = String(signal.id)
    const signalTime     = signal.created_at instanceof Date
      ? signal.created_at.toISOString()
      : String(signal.created_at ?? new Date().toISOString())
    const signalLanguage = String(signalData.language ?? signal.language ?? 'en')

    if (signalSeverity === 'high' || signalSeverity === 'critical') {
      // Full LLM extraction for high-value signals (with rule-based fallback)
      const graph = await processSignalForKnowledgeGraph(signalId, signalTitle, signalSummary, signalTime)
      const found = graph.entities.map(e => ({ name: e.canonical_name, type: e.type }))
      if (!graph.entities.some(e => e.type === 'location')) {
        for (const name of scriptPlaces(signalTitle)) {
          await upsertEntityNode({ name, type: 'location', salience: 0.5 }, signalId, signalTime)
          found.push({ name, type: 'location' })
        }
      }
      for (const entity of ownLanguageNames(signalTitle, signalLanguage, found)) await upsertEntityNode(entity, signalId, signalTime)
    } else {
      // Rule-based extraction only — zero API cost
      const extraction = extractEntitiesRuleBased(signalTitle, signalSummary)
      if (!extraction.entities.some(e => e.type === 'location')) {
        for (const name of scriptPlaces(signalTitle)) extraction.entities.push({ name, type: 'location', salience: 0.5 })
      }
      extraction.entities.push(...ownLanguageNames(signalTitle, signalLanguage, extraction.entities))
      for (const entity of extraction.entities) {
        await upsertEntityNode(entity, signalId, signalTime)
      }
      if (extraction.entities.length > 0) {
        logger.debug({ signalId, entities: extraction.entities.length }, 'Rule-based entity extraction complete')
      }
    }
  } catch (err) {
    logger.debug({ err, signalId: signal.id }, 'Knowledge graph processing failed (non-fatal)')
  }

  // 5. Fingerprint (in-house, for similar reports and search by meaning) —
  //    non-blocking; never fails the insert
  void fingerprintSignal(
    String(signal.id), String(signal.title ?? ''), signal.summary == null ? null : String(signal.summary),
    signal.created_at instanceof Date ? signal.created_at : String(signal.created_at ?? new Date().toISOString()),
  )

  return signal
}
