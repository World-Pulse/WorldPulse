/**
 * The editor: Claude re-reads the newest stories, 25 headlines at a time, and
 * files each under its category (Oct 11, 2026, Devon's in-house plan).
 *
 * Since Nov 28, 2026 it reads the stories as they turn verified (verified_at),
 * every one of them, and no longer the single-outlet ones: those were three in
 * four of the day's 46,600 reports, and with them the day's share of the cap
 * ran out by 5:26 AM ET, after which nothing re-filed the stories in the
 * languages the word rules can't read. A verified story is what readers see
 * confirmed and what the weekly accuracy read grades; about 11,700 a day turn
 * verified. The same call says where each story happened (PLACES_ON_MAP).
 *
 * The word rules (categories.ts) file every story at intake, instantly and
 * for free. Every 15 minutes the editor fixes what they miss: headlines in
 * other languages, stories without the rules' words, a news feed's own
 * category used as a fallback. Severity then follows the new category the way
 * classify.ts caps it. Sensor feeds (weather, quakes, fires, flights …) and
 * GDELT's event-label titles keep their category.
 *
 * Calls stay within the Claude spending cap (lib/claude.ts); when it's
 * reached, the rules' categories stand and the next pass tries again.
 */

import type { SignalSeverity } from '@worldpulse/types'
import { db } from '../lib/postgres'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'
import { askClaude, claudeConfigured, whyNoAnswer } from '../lib/claude'
import { EVENT_TEMPLATE_SQL } from './event-titles'
import { rateSeverity } from './severity'
import { maxSeverityForSourceCount } from './reliability-score'
import { heldBySecondRead, readLoweredSql } from './severity-lift'
import { repeatsTitle } from './text'
import { placeFromText, mentionedCountries } from './geo'
import { countryNameOf } from './world-countries'
import { reindexLater } from './reindex'
import { checkEditorAnswer } from './wikidata-towns'

export const EDITOR_INTERVAL_MS = 15 * 60_000
/**
 * Stories a call. 25: of the 57 calls of 50 in the first catch-up (Oct 11,
 * 2026), few changed any story, while passes of about 30 changed half of theirs
 */
const BATCH = 25
const MAX_PER_PASS = 300
/** How far back a pass looks without a mark, or with an old one */
const LOOKBACK_MS = 60 * 60_000
/** Stories younger than this wait for the next pass (intake may still be adding outlets) */
const SETTLE_MS = 60_000
/** How far the passes have read, by verified_at (Nov 28, 2026; created_at before, under ai:editor:since) */
const MARK_KEY  = 'ai:editor:verified-since'
const LOCK_KEY  = 'ai:editor:lock'
const STATS_KEY = 'ai:editor:last'

/** The categories the editor gives, and what each covers (its instructions say so) */
export const EDITOR_CATEGORIES: Record<string, string> = {
  conflict:    'armed fighting, attacks, air and drone strikes, shootings, militant violence, military operations',
  geopolitics: 'diplomacy, relations between countries, governments and domestic politics, protests',
  elections:   'votes, election campaigns and candidates, results, referendums',
  economy:     'markets, trade, companies, jobs, prices, budgets, the economic effects of sanctions',
  health:      'disease and outbreaks, hospitals and health care, medicines, public health',
  disaster:    'earthquakes, storms, floods, wildfires, shipwrecks, crashes and other accidents with victims',
  climate:     'climate change, emissions, the energy transition, environmental policy',
  security:    'crime and policing, terrorist plots, espionage, cyber attacks, criminal trials',
  technology:  'technology companies and products, AI, the internet, telecoms',
  science:     'research findings, discoveries, archaeology',
  space:       'space missions, rockets, satellites, astronomy',
  sports:      'sport and athletes',
  culture:     'arts, film, TV, music, books, celebrities, religion, lifestyle',
  other:       'local human-interest stories, travel, shopping and adverts, anything that isn\'t news of wider interest',
}

export const EDITOR_SYSTEM = `You are the news desk editor of WorldPulse, a global news service. File each numbered story under exactly one category, by what the story is about, and for each story marked [where?] say where it happened. Headlines may be in any language.

Categories:
${Object.entries(EDITOR_CATEGORIES).map(([name, covers]) => `${name}: ${covers}`).join('\n')}

Where: the town, city or region and its country, in English, as exactly as the story says ("Kharkiv, Ukraine", "Taoyuan, Taiwan", "Tamil Nadu, India"); only the country when the story says no more; "world" when it has no place of its own (online, worldwide, several countries at once); "?" when you can't tell.

Answer with exactly one line per story, in the order given: the story's number, a space and the category name in lower case, for example "3 sports"; for a story marked [where?], then " | " and where, for example "7 conflict | Kharkiv, Ukraine". Don't repeat the headlines, don't explain, and don't use markdown.`

/**
 * Where the editor says a story happened is recorded with each pass (its stats' "places", which ops-status.json shows)
 * and, for a story without a pin, put on the map. The answers were read by hand against the bar Devon set for new pins
 * (at least half of the stories without a pin placed, at least 9 in 10 of them right): on Nov 28, 2026, 145 answers
 * placed 68% and 89.8% of those were right, one story short, half the misses towns the gazetteer doesn't know pinned
 * at their country's capital; with no pin for those (editorPlace), 59% placed and 95% right (81 of 85)
 */
export const PLACES_ON_MAP = true
/** Answers a pass keeps for that reading */
const PLACE_SAMPLES = 100
/** The stories the editor pinned, newest last ({id, at}): to score its pins apart from the rest, or take them back */
const PINS_KEY = 'ai:editor:pins'
const PINS_KEPT = 20_000

/** Two names alike, ignoring case and accents ("Pilón", "pilon") */
function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()
  return !!a && !!b && plain(a) === plain(b)
}

/** The editor's answer as {story number → where it happened}, from "7 conflict | Kharkiv, Ukraine" */
export function parseEditorPlaces(text: string, count: number): Map<number, string> {
  const places = new Map<number, string>()
  for (const raw of text.split('\n')) {
    const m = /^\s*(?:story\s*)?(\d{1,3})\b[^|\n]*\|\s*([^|\n]*?)\s*\|?\s*$/i.exec(raw.replace(/[*_`#>•]/g, ' '))
    if (!m || !m[2]) continue
    const n = Number(m[1])
    if (n >= 1 && n <= count && !places.has(n)) places.set(n, m[2])
  }
  return places
}

/**
 * The point an answer stands for: a place the gazetteer knows, in the country the answer names (a "Salem, India"
 * that the gazetteer reads as Salem, Oregon is no answer); none for "world", "?" or a place it doesn't know. A town
 * it doesn't know is no answer either, though its country is: "Tismana, Romania" would pin in Bucharest and "Gimje,
 * South Korea" in Seoul, hundreds of km off (Nov 28, 2026). The country alone ("Romania") is pinned as the country.
 */
export function editorPlace(answer: string): { lat: number; lng: number; name: string | null; countryCode: string | null } | null {
  const said = answer.trim()
  if (!said || said === '?' || /^(?:world|worldwide|global|none|n\/a)$/i.test(said)) return null
  const place = placeFromText(said)
  if (!place.point || place.lat === undefined || place.lng === undefined) return null
  const named = mentionedCountries(said)
  if (named.length > 0 && place.countryCode && !named.includes(place.countryCode)) return null
  const first = said.split(',')[0]!
  if (said.includes(',') && place.countryCode && sameName(place.name, countryNameOf(place.countryCode)) && !sameName(first, place.name)) return null
  return { lat: place.lat, lng: place.lng, name: place.name ?? null, countryCode: place.countryCode ?? null }
}

export interface EditorRow {
  id:           string
  title:        string
  summary:      string | null
  category:     string
  severity:     string
  source_count: number | null
  created_at:   Date | string
  /** When it turned verified: the passes read in that order */
  verified_at?: Date | string | null
  /** The second read lowered it (severity-lift.ts readLoweredSql, plan 11a) */
  read_lowered?: boolean | null
  /** Where the story is pinned now (null: no pin) */
  location_name?: string | null
  pinned?: boolean | null
}

/**
 * The numbered list the editor reads: each headline, and the start of its summary when it says more; "[where?]" after a
 * story that has no pin (the answer's place costs output only for those: about $0.18 a day for every verified story)
 */
export function editorPrompt(rows: Array<Pick<EditorRow, 'title' | 'summary' | 'pinned'>>): string {
  return rows.map((row, i) => {
    const title = row.title.replace(/\s+/g, ' ').trim()
    const summary = row.summary && !repeatsTitle(row.summary, row.title)
      ? ` | ${row.summary.replace(/\s+/g, ' ').trim().slice(0, 160)}`
      : ''
    return `${i + 1}. ${title}${summary}${row.pinned === false ? ' [where?]' : ''}`
  }).join('\n')
}

const isCategory = (word: string | undefined): word is string => !!word && Object.hasOwn(EDITOR_CATEGORIES, word)

/**
 * The editor's answer as {story number → category}, keeping only known
 * categories. Reads "7 conflict" as asked, and the forms a reply drifts to:
 * "7. **conflict**", "| 7 | conflict |", "Story 7: conflict", "(7) conflict",
 * JSON ("7": "conflict"), several on one line ("1 conflict, 2 sports"), the
 * headline repeated before the category ("7. Strike hits port → conflict"),
 * or bare categories in order without numbers.
 */
export function parseEditorReply(text: string, count: number): Map<number, string> {
  const filed = new Map<number, string>()
  const file = (n: number, category: string | undefined) => {
    if (n >= 1 && n <= count && !filed.has(n) && isCategory(category)) filed.set(n, category)
  }
  const lines = text.split('\n').map(line => line.replace(/[*_`#|>•]/g, ' ').trim()).filter(Boolean)
  // A line per story: the category right after the number, or else the last one on the line
  for (const line of lines) {
    const m = /^(?:story\s*)?(\d{1,3})\b\s*[.):\-–—]?\s*(.*)$/i.exec(line)
    if (!m) continue
    const words = m[2]!.toLowerCase().match(/[a-z]+/g) ?? []
    file(Number(m[1]), isCategory(words[0]) ? words[0] : [...words].reverse().find(isCategory))
  }
  // Number and category pairs anywhere: JSON, brackets, several on a line
  for (const m of text.matchAll(/(\d{1,3})[^a-z0-9\n]{0,6}?([a-z]+)/gi)) file(Number(m[1]), m[2]!.toLowerCase())
  // Bare categories in order
  if (filed.size === 0) {
    const words = text.toLowerCase().split(/[\n,;]+/).map(w => w.replace(/[^a-z]/g, '')).filter(Boolean)
    if (words.length === count && words.every(isCategory)) words.forEach((w, i) => file(i + 1, w))
  }
  return filed
}

const RANK: Record<string, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 }
const BY_RANK: SignalSeverity[] = ['info', 'low', 'medium', 'high', 'critical']
const CAPPED_AT_MEDIUM = new Set(['culture', 'sports', 'science', 'space'])

/**
 * Severity under a new category: what the words earn, up to what the outlet
 * count allows, never below what the story had; then classify.ts's caps
 * ("other" at most low; culture, sports, science and space at most medium).
 */
export function severityUnder(row: Pick<EditorRow, 'title' | 'summary' | 'severity' | 'source_count' | 'read_lowered'>, category: string): SignalSeverity {
  const current = RANK[row.severity] ?? RANK.low!
  const earned  = RANK[rateSeverity(row.title, row.summary, category)] ?? 0
  const allowed = RANK[maxSeverityForSourceCount(Number(row.source_count) || 1, category)] ?? RANK.medium!
  // a report the second read lowered isn't lifted back while few outlets carry it (severity-lift.ts, plan 11a)
  let rank = heldBySecondRead(row, Number(row.source_count) || 1) ? current : Math.max(current, Math.min(earned, allowed))
  if (category === 'other') rank = Math.min(rank, RANK.low!)
  else if (CAPPED_AT_MEDIUM.has(category)) rank = Math.min(rank, RANK.medium!)
  return BY_RANK[rank]!
}

/** Whether a new category is a change (a feed's "finance" is the editor's "economy") */
function differs(current: string, filed: string): boolean {
  return current !== filed && !(current === 'finance' && filed === 'economy')
}

export interface EditorPassStats {
  read:       number
  /** Stories filed under a new category */
  changed:    number
  /** Rows Postgres says the updates wrote (should equal changed) */
  written:    number
  batches:    number
  costMicros: number
  /** Stories the reply gave no known category for, and the start of the first such reply */
  unparsed:   number
  replySample?: string
  stopped:    boolean
  /** Why the pass stopped early, when it did */
  error?:     string
  /** Of the last pass's re-filed stories: how many still carry the editor's category, and how many were changed back since */
  held:       number
  undone:     number
  /** A few of this pass's changes, and of the last pass's undone ones, to read in ops-status */
  examples:   Array<{ title: string; from: string; to: string }>
  undoneExamples: Array<{ title: string; filed: string; now: string }>
  /** Where the editor says stories happened (PLACES_ON_MAP): the pin they have, the answer and the point it stands for */
  places?:    Array<{ id: string; title: string; pinned: string | null; said: string; point: string | null }>
  /** Stories without a pin given one from the answer (PLACES_ON_MAP) */
  pinned?:    number
}

const FILED_KEY = 'ai:editor:filed'

/**
 * Whether the stories the last pass re-filed still carry its categories. A
 * story changed back since shows that something else re-files stories after
 * the editor (on Oct 11, 2026 a start-up repair re-applied the word rules to
 * three days of news, undoing the editor's work at every restart).
 */
async function checkLastPass(stats: EditorPassStats): Promise<void> {
  const raw = await redis.get(FILED_KEY)
  if (!raw) return
  let filed: Array<[string, string]>
  try { filed = JSON.parse(raw) as Array<[string, string]> } catch { return }
  if (!Array.isArray(filed) || filed.length === 0) return
  const found = await db.raw(
    'SELECT id, title, category::text AS category FROM signals WHERE id = ANY(?::uuid[])',
    [filed.map(([id]) => id)],
  )
  const now = new Map(((found as { rows?: Array<{ id: string; title: string; category: string }> })?.rows ?? []).map(r => [r.id, r]))
  for (const [id, category] of filed) {
    const row = now.get(id)
    if (!row) continue
    if (row.category === category) { stats.held++; continue }
    stats.undone++
    if (stats.undoneExamples.length < 3) stats.undoneExamples.push({ title: row.title.slice(0, 90), filed: category, now: row.category })
  }
}

/**
 * One pass over the stories verified since the last one (at most 300), looking
 * back at most an hour (or lookbackMs, for a catch-up)
 */
export async function runEditorPass(now = new Date(), lookbackMs = LOOKBACK_MS, placesOnMap = PLACES_ON_MAP): Promise<EditorPassStats> {
  const stats: EditorPassStats = {
    read: 0, changed: 0, written: 0, batches: 0, costMicros: 0, unparsed: 0, stopped: false,
    held: 0, undone: 0, examples: [], undoneExamples: [],
  }
  if (!claudeConfigured()) return stats
  if (await redis.set(LOCK_KEY, '1', 'EX', 600, 'NX') !== 'OK') return stats
  try {
    await checkLastPass(stats).catch(err => logger.warn({ err }, 'Editor: check of the last pass failed'))
    const mark = Number(await redis.get(MARK_KEY)) || 0
    const since = new Date(Math.max(mark, now.getTime() - lookbackMs))
    const until = new Date(now.getTime() - SETTLE_MS)
    const found = await db.raw(
      `SELECT id, title, summary, category::text AS category, severity::text AS severity, source_count, created_at,
              verified_at, ${readLoweredSql()} AS read_lowered, location_name, (location IS NOT NULL) AS pinned
         FROM signals
        WHERE verified_at > ? AND verified_at <= ?
          AND status = 'verified'
          AND created_at > ?
          AND (NOT (tags @> ARRAY['osint']::text[]) OR tags @> ARRAY['gdelt']::text[])
          AND title !~ ?
        ORDER BY verified_at ASC
        LIMIT ${MAX_PER_PASS}`,
      // (created within the last three days, which the status and created_at index finds: a story turns verified
      // within two days of its first report, when the second look reaches back that far)
      [since.toISOString(), until.toISOString(), new Date(since.getTime() - 3 * 86_400_000).toISOString(), EVENT_TEMPLATE_SQL],
    )
    const rows = ((found as { rows?: EditorRow[] })?.rows ?? []).filter(r => typeof r.title === 'string' && r.title.trim())
    let doneUntil = rows.length < MAX_PER_PASS ? until.getTime() : since.getTime()
    const refiled: Array<[string, string]> = []

    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH)
      // (the stories of a batch that couldn't be filed are retried next pass)
      const retryFrom = new Date(batch[0]!.verified_at ?? batch[0]!.created_at).getTime() - 1
      const ask = () => askClaude({
        purpose:   'editor',
        system:    EDITOR_SYSTEM,
        prompt:    editorPrompt(batch),
        maxTokens: 30 * batch.length + 50,
      })
      let reply = await ask()
      if (!reply) { stats.stopped = true; stats.error = `no answer from Claude (${whyNoAnswer() ?? 'the cap, or an error'})`; doneUntil = Math.min(doneUntil, retryFrom); break }
      stats.costMicros += reply.costMicros
      let filed = parseEditorReply(reply.text, batch.length)
      if (filed.size === 0) {
        // A reply with nothing to read (empty, cut short): once more, then move on
        const again = await ask()
        if (again) { stats.costMicros += again.costMicros; reply = again; filed = parseEditorReply(again.text, batch.length) }
      }
      stats.batches++
      stats.read += batch.length

      if (filed.size < batch.length) {
        stats.unparsed += batch.length - filed.size
        stats.replySample ??= `${reply.stopReason && reply.stopReason !== 'end_turn' ? `[${reply.stopReason}] ` : ''}${reply.text.slice(0, 200)}`
      }
      // Where each story happened, recorded for reading by hand (PLACES_ON_MAP)
      const places = parseEditorPlaces(reply.text, batch.length)
      batch.forEach((row, k) => {
        const said = places.get(k + 1)
        if (said === undefined || (stats.places ??= []).length >= PLACE_SAMPLES) return
        const point = editorPlace(said)
        stats.places.push({ id: row.id, title: row.title.slice(0, 120), pinned: row.pinned ? row.location_name ?? '(pinned)' : null,
          said: said.slice(0, 80), point: point ? `${point.name ?? '?'} (${point.countryCode ?? '?'})` : null })
      })
      // A place the gazetteer can't pin, for the bigger town list ("Tismana, Romania"; wikidata-towns.ts, Dec 7, 2026:
      // recording only, checked once a minute against the country's list)
      batch.forEach((row, k) => {
        const said = row.pinned === false ? places.get(k + 1) : undefined
        if (said !== undefined && !editorPlace(said)) checkEditorAnswer({ id: row.id, title: row.title, category: filed.get(k + 1) ?? row.category }, said)
      })
      // ...and, once PLACES_ON_MAP, a pin for each story without one where the answer is a place the gazetteer knows
      if (placesOnMap) {
        const pins = batch.flatMap((row, k) => {
          const said = row.pinned === false ? places.get(k + 1) : undefined
          const point = said === undefined ? null : editorPlace(said)
          return point ? [{ id: row.id, ...point }] : []
        })
        // only the ones still without a pin when written (another pass may have pinned one since)
        const written: typeof pins = []
        try {
          for (const p of pins) {
            const result = await db.raw('UPDATE signals SET location = ST_MakePoint(?, ?), location_name = ?, country_code = ? WHERE id = ?::uuid AND location IS NULL',
              [p.lng, p.lat, p.name, p.countryCode, p.id])
            if (Number((result as { rowCount?: number } | undefined)?.rowCount ?? 0) > 0) written.push(p)
          }
        } catch (err) {
          logger.warn({ err }, 'Editor: pins not written')
        }
        stats.pinned = (stats.pinned ?? 0) + written.length
        if (written.length > 0) {
          reindexLater(written.map(p => p.id))
          try {
            const at = now.toISOString()
            await redis.rpush(PINS_KEY, ...written.map(p => JSON.stringify({ id: p.id, name: p.name, cc: p.countryCode, at })))
            await redis.ltrim(PINS_KEY, -PINS_KEPT, -1)
            await redis.expire(PINS_KEY, 30 * 86_400)
          } catch (err) {
            logger.warn({ err }, 'Editor: pins not recorded')
          }
        }
      }
      const changes: Array<{ id: string; category: string; severity: string }> = []
      batch.forEach((row, k) => {
        const category = filed.get(k + 1)
        if (!category || !differs(row.category, category)) return
        changes.push({ id: row.id, category, severity: severityUnder(row, category) })
        if (stats.examples.length < 6) stats.examples.push({ title: row.title.slice(0, 90), from: row.category, to: category })
      })
      if (changes.length > 0) {
        try {
          // A row another write holds locked fails the batch after 10 s, rather than stalling every pass after it
          const written = await db.transaction(async trx => {
            await trx.raw(`SET LOCAL lock_timeout = '10s'`)
            const result: unknown = await trx.raw(
              `UPDATE signals AS s SET category = v.category::category, severity = v.severity::signal_severity
                 FROM (VALUES ${changes.map(() => '(?::uuid, ?::text, ?::text)').join(', ')}) AS v(id, category, severity)
                WHERE s.id = v.id
                RETURNING s.id`,
              changes.flatMap(c => [c.id, c.category, c.severity]),
            )
            return Number((result as { rowCount?: number } | undefined)?.rowCount ?? 0)
          })
          stats.written += written
        } catch (err) {
          stats.stopped = true
          stats.error = `update failed: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200)
          doneUntil = Math.min(doneUntil, retryFrom)
          break
        }
        stats.changed += changes.length
        for (const c of changes) refiled.push([c.id, c.category])
      }
      if (rows.length >= MAX_PER_PASS) doneUntil = new Date(batch[batch.length - 1]!.verified_at ?? batch[batch.length - 1]!.created_at).getTime()
    }

    await redis.set(MARK_KEY, String(doneUntil), 'EX', 7 * 86_400)
    if (refiled.length > 0) await redis.set(FILED_KEY, JSON.stringify(refiled), 'EX', 2 * 86_400)
    // The last 12 passes in brief (a catch-up runs several in a row), newest first
    const window = { at: now.toISOString(), since: since.toISOString(), until: new Date(doneUntil).toISOString() }
    let history: unknown[] = []
    try { history = (JSON.parse(await redis.get(STATS_KEY) ?? '{}') as { history?: unknown[] }).history ?? [] } catch { history = [] }
    const brief = {
      ...window, read: stats.read, changed: stats.changed, written: stats.written, unparsed: stats.unparsed,
      held: stats.held, undone: stats.undone, ...(stats.error ? { error: stats.error } : {}),
    }
    await redis.set(STATS_KEY, JSON.stringify({ ...window, ...stats, history: [brief, ...history].slice(0, 12) }), 'EX', 2 * 86_400)
    return stats
  } finally {
    await redis.del(LOCK_KEY).catch(() => {})
  }
}

/** A pass in the scraper's log: what it did, and anything that went wrong */
function reportPass(s: EditorPassStats): void {
  if (s.read > 0 || s.stopped) logger.info(s, 'Editor pass: stories re-filed by Claude')
  if (s.undone > 0) logger.warn({ undone: s.undone, held: s.held, examples: s.undoneExamples }, 'Editor: stories it re-filed were changed back')
  if (s.written < s.changed) logger.warn({ changed: s.changed, written: s.written }, 'Editor: some changes were not written')
  if (s.unparsed > 0) logger.warn({ unparsed: s.unparsed, read: s.read, sample: s.replySample }, "Editor: Claude's reply missed some stories")
}

/**
 * Once, at a start (index.ts): the last hours read again, pass after pass,
 * for the stories the editor's first passes couldn't read and those a
 * start-up repair filed back by the word rules (Oct 11, 2026). About 250
 * stories an hour, so 12 hours cost a few cents. A lock left by a stopped
 * process is cleared first: at a start no pass of this one is running yet.
 */
export async function catchUpEditor(hours: number, now = new Date()): Promise<{ passes: number; read: number; changed: number; stopped: boolean }> {
  const total = { passes: 0, read: 0, changed: 0, stopped: false }
  if (!claudeConfigured()) return total
  const lookbackMs = hours * 3_600_000
  await redis.del(LOCK_KEY)
  await redis.set(MARK_KEY, String(now.getTime() - lookbackMs), 'EX', 7 * 86_400)
  for (let i = 0; i < 25; i++) {
    const pass = await runEditorPass(new Date(), lookbackMs)
    reportPass(pass)
    total.passes++
    total.read += pass.read
    total.changed += pass.changed
    if (pass.stopped) { total.stopped = true; break }
    // Caught up once a pass has read up to the minute before it ran
    if (Number(await redis.get(MARK_KEY)) >= Date.now() - SETTLE_MS - 60_000) break
  }
  return total
}

/** Every 15 minutes while a Claude key is set (the first pass two minutes after start) */
export function startEditor(): void {
  if (!claudeConfigured()) {
    logger.info('Editor off: no Claude key (the word rules file every story)')
    return
  }
  const run = () => {
    runEditorPass()
      .then(reportPass)
      .catch(err => logger.warn({ err }, 'Editor pass failed (non-fatal)'))
  }
  setTimeout(run, 2 * 60_000)
  setInterval(run, EDITOR_INTERVAL_MS)
}
