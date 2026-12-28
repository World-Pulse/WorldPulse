/**
 * story-split.ts — a story's reports of another event, given back their own story (Dec 13, 2026)
 *
 * Devon, Dec 13, 1:51 PM ET: "I'd put the story grouping bug first after this fix. A bad headline can confuse
 * people; a count that combines two unrelated events gives people and AI the wrong number to quote. I'd use that
 * exact pair as a test: two separate pages, two separate counts, and two separate citations."
 *
 * Story f1be31aa began on Dec 4 with militants taking hostages at Barrick's Reko Diq mine in Pakistan. By Dec 12 it
 * held 1,024 reports, its latest all Colombian: the drone attack on President de la Espriella's helicopter, an army
 * strike that killed 20 FARC dissidents, a motorcycle bomb at a police station. Each report had joined because it read
 * like one report of the story (isSameStory, within the day), and a story that meets another becomes one with it
 * (joinStory), so over eight days the story drifted from its event. correlate.ts now keeps a story to what its first
 * reports tell (fitsStory, joinSameEvent); this pass gives the reports that already drifted in their own story.
 *
 * A story's first ten reports (STORY_FOUNDERS) say what it is about. A later report that names only countries they
 * don't, and shares no name or thing with them (fitsStory), tells another event; so does one that names no country and
 * shares nothing with them, when it is one story with such a report or names what they name (a report of the
 * Colombian drone attack that names only "De la Espriella"). They go, grouped as they came in: each with the first
 * group it is one story with (isSameStory with one of its reports, or a name or a thing of its first reports) and
 * whose first reports it fits, else a group of its own. A group of two reports or more is a story under its first
 * report's id (a story's id is its first report's, as joinStory files it); a report alone is in no story, as before
 * any join. The story keeps its id, its first reports and its page.
 *
 * Read on the 144 stories of Dec 13 the story pages showed (each one's first 10 and last 40 reports, 2,471 later
 * reports): 74 named only other countries. 69 told other events: f1be31aa's 37 Colombian reports, China's economic
 * work conference in the 317-outlet story of Israel's new government, Qatar's LNG tanker attack in the F-16 story,
 * Netflix's rights to the 2030 and 2034 World Cups in the 2027 Women's World Cup draw's, another boxing match, other
 * football matches. 5 were the story's own, their countries misread or their language unlike every first report's (a
 * Bengali report of the Serbian blasts naming only Dhaka; a Kazakh one of the world's oldest person, placed in France).
 *
 * Run after the joining passes (index.ts: 10 minutes after a start and every 3 hours) over the stories that had a
 * report in the last 72 hours. Bounded (MAX_STORIES stories, MAX_MOVED reports a run) and idempotent: a story split
 * holds only reports that fit its first reports, so a later run changes nothing. Each split is kept 14 days
 * (SPLIT_UNDO_KEY) for undoStorySplits; each run's numbers in scraper:story-split:last, for the status file.
 */

import { db } from '../lib/postgres'
import { redis } from '../lib/redis'
import { logger } from '../lib/logger'
import {
  STORY_FOUNDERS, anchorsOf, anchoredIn, fitsStory, founderGuard, isPriceHeadline, isSameStory, isRoutinePrice, samePricePost,
  toCandidate, type CorrelationCandidate, type StoryAnchors,
} from './correlate'
import { ensureStoryIdColumn } from './stories'

/** A story's report, as this pass reads it */
export interface SplitMember extends CorrelationCandidate {
  /** the country it is placed in (signals.country_code) */
  country?: string | null
  /** when it came in (ms): a story's first reports are its first by this */
  at: number
}

/** The reports of one story that go, and where: a story under `root` (its first report), or none when alone */
export interface SplitGroup { root: string | null; ids: string[] }
export interface SplitPlan { story: string; groups: SplitGroup[]; moved: number; stays: number }

export const SPLIT_HOURS = 72
const MAX_STORIES = 400
const MAX_MEMBERS_EACH = 3_000
const MAX_MOVED = 5_000
export const SPLIT_RECORD_KEY = 'scraper:story-split:last'
export const SPLIT_UNDO_KEY = 'scraper:story-split:undo'
const UNDO_KEEP = 1_000
const UNDO_TTL_S = 14 * 24 * 60 * 60

const byArrival = (a: SplitMember, b: SplitMember) => (a.at || 0) - (b.at || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const anchorOf = (m: SplitMember): StoryAnchors => anchorsOf([{ title: m.title, language: m.language, country: m.country }])
const shareAWord = (a: StoryAnchors, b: StoryAnchors) => { for (const w of a.words) if (b.words.has(w)) return true; return false }
const shareACountry = (a: StoryAnchors, b: StoryAnchors) => { for (const c of a.countries) if (b.countries.has(c)) return true; return false }

/**
 * Which of a story's reports tell another event, and the stories they make (see the top of this file); null when
 * none do, or when the report the story is filed under would go (a story filed under a report that isn't its first,
 * after a join by meaning: left as it is)
 */
export function planSplit(story: string, members: readonly SplitMember[]): SplitPlan | null {
  const sorted = [...members].sort(byArrival)
  if (sorted.length >= 2 && isRoutinePrice(sorted[0]!.title)) return planPriceSplit(story, sorted)
  if (sorted.length <= STORY_FOUNDERS) return null
  const founders = sorted.slice(0, STORY_FOUNDERS)
  const first = anchorsOf(founders.map(m => ({ title: m.title, language: m.language, country: m.country })))
  const own: SplitMember[] = [...founders]
  const out: SplitMember[] = []
  const unplaced: SplitMember[] = []
  const anchors = new Map<string, StoryAnchors>()
  // (a story whose first report is a routine price post: planPriceSplit)
  for (const m of sorted.slice(STORY_FOUNDERS)) {
    const a = anchorOf(m)
    anchors.set(m.id, a)
    if (!fitsStory(first, a)) out.push(m)
    else if (anchoredIn(first, a)) own.push(m)
    else unplaced.push(m)
  }
  if (out.length === 0) return null
  // a report that names no country and shares nothing with the first reports goes with the others when it names
  // what they name or is one story with one of them, and with none of the story's own...
  let outWords: StoryAnchors = { countries: new Set(), words: new Set(out.flatMap(m => [...anchors.get(m.id)!.words])) }
  const staying: SplitMember[] = []
  for (const m of unplaced) {
    const a = anchors.get(m.id)!
    const withOut = shareAWord(a, outWords) || out.some(o => isSameStory(m, o))
    if (withOut && !own.some(x => isSameStory(m, x))) {
      out.push(m)
      outWords = { countries: outWords.countries, words: new Set([...outWords.words, ...a.words]) }
    } else {
      staying.push(m)
    }
  }
  // ...or when it came in among them: the reports just before and after it, of those read, are theirs ("কলম্বিয়ার
  // প্রেসিডেন্টকে লক্ষ্য করে ড্রোন হামলা", the drone attack in Bengali, whose "Colombia's" the place list doesn't read,
  // came in between two Colombian reports, six days after the mine's last)
  const outIds = new Set(out.map(m => m.id))
  const read = [...own, ...out].sort(byArrival)
  const amongThem = new Set<string>()
  for (const m of staying) {
    let before: SplitMember | undefined
    let after: SplitMember | undefined
    for (const x of read) {
      if (byArrival(x, m) < 0) before = x
      else if (byArrival(x, m) > 0) { after = x; break }
    }
    if ((before || after) && (!before || outIds.has(before.id)) && (!after || outIds.has(after.id))) amongThem.add(m.id)
  }
  for (const m of staying) if (amongThem.has(m.id)) out.push(m)
  if (out.some(m => m.id === story)) return null
  out.sort(byArrival)
  // grouped as they came in: each with the first group whose first reports it fits and shares a country, a name or a
  // thing with, or that holds a report it is one story with; one that came in among them, with the report before it
  const groups: Array<{ first: StoryAnchors; members: SplitMember[] }> = []
  const groupOf = new Map<string, (typeof groups)[number]>()
  // ...a price post only with posts of its good, market and price day (one group a day, not the chain again)
  const priceFits = (g: (typeof groups)[number], m: SplitMember) =>
    !isRoutinePrice(m.title) || (isRoutinePrice(g.members[0]!.title) && samePricePost(g.members[0]!, m))
  for (const m of out) {
    const a = anchors.get(m.id)!
    let into = groups.find(g => priceFits(g, m) && fitsStory(g.first, a)
      && (shareACountry(a, g.first) || shareAWord(a, g.first) || g.members.some(x => isSameStory(m, x))))
    if (!into && amongThem.has(m.id)) {
      const before = out.filter(x => byArrival(x, m) < 0 && groupOf.has(x.id)).pop()
      into = before ? groupOf.get(before.id) : undefined
      if (into && !priceFits(into, m)) into = undefined
    }
    if (into) {
      into.members.push(m)
      if (into.members.length <= STORY_FOUNDERS) into.first = anchorsOf(into.members.map(x => ({ title: x.title, language: x.language, country: x.country })))
    } else {
      into = { first: a, members: [m] }
      groups.push(into)
    }
    groupOf.set(m.id, into)
  }
  return {
    story,
    groups: groups.map(g => ({ root: g.members.length >= 2 ? g.members[0]!.id : null, ids: g.members.map(x => x.id) })),
    moved: out.length,
    stays: sorted.length - out.length,
  }
}

/**
 * A story whose first report is a routine price post (correlate.ts isRoutinePrice) is that post's good, market and price
 * day, at any size, its first ten reports included (Dec 25, 2026, from Dot's check of the split chains of Dec 24; Devon,
 * 2:11 AM ET: "Yes" to building it for his review). Dec 24's rule moved only the later routine posts of another day: a
 * chain kept its first ten reports whatever they priced (f700f1d2: Egypt's gold of Dec 9 and 10 with Jordan's), every
 * price headline the routine rule missed ("أسعار الحديد والأسمنت اليوم", "انتعاش أسعار الذهب في الإمارات", "Gold,
 * silver prices decline") and reports of nothing priced ("مستجدات كهرباء عدن"), and a story of ten reports or fewer
 * was never read (a21e428f, the UAE's gold of Dec 23 and 24). Now every report but the first goes unless it is a price
 * headline (isPriceHeadline) of the same good, market and price day (samePricePost). Those that go are grouped as they
 * came in: a price headline with the first group of its good, market and day; any other report with the first group it
 * is one story with (isSameStory).
 */
function planPriceSplit(story: string, sorted: readonly SplitMember[]): SplitPlan | null {
  const head = sorted[0]!
  const out = sorted.slice(1).filter(m => !(isPriceHeadline(m.title) && samePricePost(head, m)))
  if (out.length === 0 || out.some(m => m.id === story)) return null
  const groups: SplitMember[][] = []
  for (const m of out) {
    const price = isPriceHeadline(m.title)
    const into = groups.find(g => price
      ? isPriceHeadline(g[0]!.title) && samePricePost(g[0]!, m)
      : !isPriceHeadline(g[0]!.title) && g.some(x => isSameStory(m, x)))
    if (into) into.push(m)
    else groups.push([m])
  }
  return {
    story,
    groups: groups.map(g => ({ root: g.length >= 2 ? g[0]!.id : null, ids: g.map(x => x.id) })),
    moved: out.length,
    stays: sorted.length - out.length,
  }
}

/** The reports (verified or pending) of the stories that had one in the last `hours`, the biggest stories first */
async function readStories(hours: number): Promise<Map<string, SplitMember[]>> {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000)
  const result = await db.raw(
    `WITH recent AS (
       SELECT story_id FROM signals
        WHERE created_at >= ? AND story_id IS NOT NULL AND status IN ('verified', 'pending')
        GROUP BY story_id ORDER BY count(*) DESC, story_id LIMIT ?
     )
     SELECT * FROM (
       SELECT ${MEMBER_COLUMNS}
         FROM signals s JOIN recent r ON r.story_id = s.story_id
        WHERE s.status IN ('verified', 'pending')
     ) m WHERE k <= ?`,
    [since, MAX_STORIES, MAX_MEMBERS_EACH],
  )
  return membersOf(result)
}

/** A story's reports as both readers select them, its first by arrival numbered 1 (k) */
const MEMBER_COLUMNS = `s.story_id::text AS story, s.id::text AS id, s.title, s.category, s.severity, s.source_ids[1]::text AS source_id,
              s.original_urls[1] AS first_url, s.location_name, s.reliability_score, s.tags,
              COALESCE(s.event_time, s.created_at) AS published_at, trim(s.language) AS language,
              ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lng, trim(s.country_code) AS country_code,
              s.created_at,
              row_number() OVER (PARTITION BY s.story_id ORDER BY s.created_at ASC, s.id ASC) AS k`

function membersOf(result: unknown): Map<string, SplitMember[]> {
  const rows = ((result as { rows?: Array<Record<string, unknown>> } | undefined)?.rows ?? [])
  const out = new Map<string, SplitMember[]>()
  for (const r of rows) {
    const story = String(r.story)
    const list = out.get(story) ?? []
    list.push({ ...toCandidate(r), country: typeof r.country_code === 'string' ? r.country_code : null,
      at: r.created_at ? new Date(r.created_at as string).getTime() : Number.NaN })
    out.set(story, list)
  }
  return out
}

/** What a run did, kept for the status file (SPLIT_RECORD_KEY) */
export interface SplitStats {
  at: string
  hours: number
  stories: number
  members: number
  split: number
  moved: number
  groups: number
  capped: boolean
  /** since the scraper started: joins the founders guard looked at, and those it kept apart (correlate.ts founderGuard) */
  guard: { joins: number; apart: number }
  ms: number
  /** the stories split this run (at most 20): the story, how many reports went, into how many stories, and how many stayed */
  splits: Array<{ story: string; moved: number; groups: number; stays: number }>
}

/** Give the reports of another event in the stories of the last `hours` their own story (see the top of this file) */
/**
 * A pause for the collector's other work when this much time has gone by since the last one (Dec 25, 2026). The
 * split pass plans each of its 400 stories without waiting on anything when no story needs splitting, so the
 * collector's one thread was held for up to 95 seconds at a time (reader timing loop_delay_ms): feed reads and their
 * timeouts waited. Planning a story takes a fraction of a second, so a pause every SPLIT_SLICE_MS keeps that short.
 */
export const SPLIT_SLICE_MS = 50
export function slicePauser(sliceMs = SPLIT_SLICE_MS, now: () => number = Date.now,
  pause: () => Promise<void> = () => new Promise<void>(resolve => setImmediate(resolve))): () => Promise<void> {
  let last = now()
  return async () => {
    if (now() - last < sliceMs) return
    await pause()
    last = now()
  }
}

export async function splitDriftedStories(hours = SPLIT_HOURS, pauseIfDue: () => Promise<void> = slicePauser()): Promise<SplitStats> {
  const started = Date.now()
  const stats: SplitStats = { at: new Date().toISOString(), hours, stories: 0, members: 0, split: 0, moved: 0, groups: 0, capped: false,
    guard: { ...founderGuard }, ms: 0, splits: [] }
  if (!(await ensureStoryIdColumn())) return stats
  const stories = await readStories(hours)
  stats.stories = stories.size
  for (const [story, members] of stories) {
    await pauseIfDue()
    stats.members += members.length
    if (stats.moved >= MAX_MOVED) { stats.capped = true; break }
    const plan = planSplit(story, members)
    if (plan) await applyPlan(story, plan, stats)
  }
  stats.ms = Date.now() - started
  stats.guard = { ...founderGuard }
  await redis.setex(SPLIT_RECORD_KEY, 7 * 24 * 60 * 60, JSON.stringify(stats)).catch(() => undefined)
  logger.info({ ...stats, splits: stats.splits.length }, 'Story split: pass done')
  return stats
}

/** Moves a plan's reports to their stories, counts it in `stats` and keeps its undo record */
async function applyPlan(story: string, plan: SplitPlan, stats: SplitStats): Promise<void> {
  const changed: SplitGroup[] = []
  let moved = 0
  for (const g of plan.groups) {
    const res = g.root
      ? await db.raw('UPDATE signals SET story_id = ?::uuid WHERE story_id = ?::uuid AND id = ANY(?::uuid[])', [g.root, story, g.ids])
      : await db.raw('UPDATE signals SET story_id = NULL WHERE story_id = ?::uuid AND id = ANY(?::uuid[])', [story, g.ids])
    const n = Number((res as { rowCount?: number } | undefined)?.rowCount ?? 0)
    if (n > 0) { moved += n; changed.push(g) }
  }
  if (moved === 0) return
  // each part keeps none of the other parts' article links (dropOtherPartsLinks)
  await dropOtherPartsLinks([story, ...changed.flatMap(g => (g.root ? [g.root] : []))], changed.flatMap(g => (g.root ? [] : g.ids)))
    .catch(err => logger.warn({ err, story }, 'Story split: the other parts\' links were not dropped'))
  stats.split++
  stats.moved += moved
  stats.groups += changed.filter(g => g.root).length
  if (stats.splits.length < 20) stats.splits.push({ story, moved, groups: changed.length, stays: plan.stays })
  const entry = JSON.stringify({ at: new Date().toISOString(), story, groups: changed })
  await redis.multi().lpush(SPLIT_UNDO_KEY, entry).ltrim(SPLIT_UNDO_KEY, 0, UNDO_KEEP - 1).expire(SPLIT_UNDO_KEY, UNDO_TTL_S)
    .exec().catch(err => logger.warn({ err, story }, 'Story split: the undo record was not kept'))
  logger.info({ story, moved, groups: changed.length, stays: plan.stays }, 'Story split: reports of another event given their own story')
}

/**
 * The reports of a split story's parts (stories by their ids, and lone reports) each keep none of the other parts' article
 * links. When reports join, every one is given the group's links (correlate.ts), so each story page can show every outlet;
 * a split moved the reports and left those links, and a story's outlets are the websites in its reports' links (the API's
 * story page and list): after the Dec 25, 2026 splits, Syria's polio story showed 5 outlets from its 3 (Sudan's two among
 * them) and Nepal's gold of Dec 20 15 from 8 (Pakistan's outlets among them). A link is another part's when it is the first
 * link of one of its reports (the report's own article); a report's own link, and the copies merged into it, stay.
 * Returns the reports changed.
 */
export async function dropOtherPartsLinks(stories: string[], lone: string[] = []): Promise<number> {
  const parts = [...new Set(stories.filter(id => /^[0-9a-f-]{36}$/i.test(id)))]
  const alone = [...new Set(lone.filter(id => /^[0-9a-f-]{36}$/i.test(id)))]
  if (parts.length + alone.length < 2) return 0
  const res = await db.raw(
    `WITH m AS (
        SELECT id, COALESCE(story_id, id) AS part, original_urls[1] AS own
          FROM signals
         WHERE story_id = ANY(?::uuid[]) OR id = ANY(?::uuid[])
      ),
      links AS (
        SELECT s.id, me.part, t.u, t.i
          FROM signals s
          JOIN m me ON me.id = s.id
          CROSS JOIN LATERAL unnest(s.original_urls) WITH ORDINALITY AS t(u, i)
      ),
      foreign_links AS (
        SELECT DISTINCT l.id, l.i
          FROM links l
          JOIN m o ON o.own = l.u AND o.part <> l.part
         WHERE l.i > 1
      ),
      kept AS (
        SELECT l.id, array_agg(l.u ORDER BY l.i) AS urls
          FROM links l
         WHERE NOT EXISTS (SELECT 1 FROM foreign_links f WHERE f.id = l.id AND f.i = l.i)
         GROUP BY l.id
      )
      UPDATE signals s SET original_urls = kept.urls
        FROM kept
       WHERE s.id = kept.id AND cardinality(kept.urls) < cardinality(s.original_urls)`,
    [parts, [...parts, ...alone]],
  )
  return Number((res as { rowCount?: number } | undefined)?.rowCount ?? 0)
}

/**
 * Once (index.ts, Dec 25, 2026; Devon, 6:40 PM ET: "Yes"): the parts of every split kept for undo (SPLIT_UNDO_KEY, the last
 * 14 days) and of `stories` (sets of story ids split by a repair, such as the polio campaigns), each without the other parts'
 * article links (dropOtherPartsLinks)
 */
export async function cleanSplitLinks(stories: string[][] = []): Promise<{ splits: number; reports: number }> {
  const entries = await redis.lrange(SPLIT_UNDO_KEY, 0, UNDO_KEEP - 1).catch(() => [] as string[])
  const totals = { splits: 0, reports: 0 }
  for (const raw of entries) {
    let e: { story?: string; groups?: SplitGroup[] }
    try { e = JSON.parse(raw) } catch { continue }
    if (!e.story) continue
    const groups = Array.isArray(e.groups) ? e.groups : []
    totals.splits++
    totals.reports += await dropOtherPartsLinks([e.story, ...groups.flatMap(g => (g.root ? [g.root] : []))],
      groups.flatMap(g => (g.root ? [] : Array.isArray(g.ids) ? g.ids : [])))
  }
  for (const set of stories) {
    totals.splits++
    totals.reports += await dropOtherPartsLinks(set)
  }
  return totals
}

/** A first headline worth reading for a price post (the database's cheap look; isRoutinePrice decides) */
const PRICE_HEAD_LOOK = 'سعر|أسعار|اسعار|عيار|ذهب|دولار|price|rate|gold|tola|भाउ|मूल्य|दाम|कीमत|सुन|দাম|قیمت|fiyat|harga|giá|precio|preço|prix|cours'
const PRICE_STORIES_EACH = 200

/**
 * The stories of routine price posts (planPriceSplit) that had a report in the last `days`, of any size, given back
 * their days, goods and markets, once (index.ts, Dec 25, 2026): the regular pass reads only the 400 biggest stories of
 * 72 hours. Bounded like it (MAX_MOVED a run, MAX_MEMBERS_EACH a story); each split kept for undoStorySplits.
 */
export async function splitPriceStories(days = 21, pauseIfDue: () => Promise<void> = slicePauser()): Promise<SplitStats> {
  const started = Date.now()
  const hours = days * 24
  const stats: SplitStats = { at: new Date().toISOString(), hours, stories: 0, members: 0, split: 0, moved: 0, groups: 0, capped: false,
    guard: { ...founderGuard }, ms: 0, splits: [] }
  if (!(await ensureStoryIdColumn())) return stats
  const since = new Date(Date.now() - hours * 60 * 60 * 1000)
  const heads = await db.raw(
    // each story's first report, one index step a story (idx_signals_story_created), not a sort of every report
    `WITH recent AS (
       SELECT DISTINCT story_id FROM signals
        WHERE created_at >= ? AND story_id IS NOT NULL AND status IN ('verified', 'pending')
     ), heads AS (
       SELECT r.story_id, h.title FROM recent r CROSS JOIN LATERAL (
         SELECT s.title FROM signals s
          WHERE s.story_id = r.story_id AND s.status IN ('verified', 'pending')
          ORDER BY s.created_at ASC, s.id ASC LIMIT 1
       ) h
     )
     SELECT story_id::text AS story, title FROM heads WHERE title ~* ?`,
    [since, PRICE_HEAD_LOOK],
  )
  const stories = (((heads as { rows?: Array<{ story: string; title: string | null }> } | undefined)?.rows) ?? [])
    .filter(r => isRoutinePrice(r.title)).map(r => r.story)
  for (let i = 0; i < stories.length && !stats.capped; i += PRICE_STORIES_EACH) {
    const batch = stories.slice(i, i + PRICE_STORIES_EACH)
    const result = await db.raw(
      `SELECT * FROM (
         SELECT ${MEMBER_COLUMNS}
           FROM signals s
          WHERE s.story_id = ANY(?::uuid[]) AND s.status IN ('verified', 'pending')
       ) m WHERE k <= ?`,
      [batch, MAX_MEMBERS_EACH],
    )
    for (const [story, members] of membersOf(result)) {
      await pauseIfDue()
      stats.stories++
      stats.members += members.length
      if (stats.moved >= MAX_MOVED) { stats.capped = true; break }
      const plan = planSplit(story, members)
      if (plan) await applyPlan(story, plan, stats)
    }
  }
  stats.ms = Date.now() - started
  logger.info({ ...stats, splits: stats.splits.length, priceStories: stories.length }, 'Story split: price stories pass done')
  return stats
}

/**
 * Put back the splits made since `since` (all, or those of one story): each report goes back to the story it was in,
 * unless it has changed story since. For a one-off repair at a start (index.ts), not run on its own.
 */
export async function undoStorySplits(since: Date, story?: string): Promise<number> {
  const entries = await redis.lrange(SPLIT_UNDO_KEY, 0, UNDO_KEEP - 1).catch(() => [] as string[])
  let rows = 0
  for (const raw of entries) {
    let e: { at?: string; story?: string; groups?: SplitGroup[] }
    try { e = JSON.parse(raw) } catch { continue }
    if (!e.at || new Date(e.at) < since) break
    if (!e.story || !/^[0-9a-f-]{36}$/.test(e.story) || (story && e.story !== story)) continue
    for (const g of e.groups ?? []) {
      if (!Array.isArray(g.ids) || g.ids.length === 0) continue
      const res = g.root
        ? await db.raw('UPDATE signals SET story_id = ?::uuid WHERE id = ANY(?::uuid[]) AND story_id = ?::uuid', [e.story, g.ids, g.root])
        : await db.raw('UPDATE signals SET story_id = ?::uuid WHERE id = ANY(?::uuid[]) AND story_id IS NULL', [e.story, g.ids])
      rows += Number((res as { rowCount?: number } | undefined)?.rowCount ?? 0)
    }
  }
  return rows
}
