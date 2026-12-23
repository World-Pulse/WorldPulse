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
  STORY_FOUNDERS, anchorsOf, anchoredIn, fitsStory, founderGuard, isSameStory, toCandidate,
  type CorrelationCandidate, type StoryAnchors,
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
  if (sorted.length <= STORY_FOUNDERS) return null
  const founders = sorted.slice(0, STORY_FOUNDERS)
  const first = anchorsOf(founders.map(m => ({ title: m.title, language: m.language, country: m.country })))
  const own: SplitMember[] = [...founders]
  const out: SplitMember[] = []
  const unplaced: SplitMember[] = []
  const anchors = new Map<string, StoryAnchors>()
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
  for (const m of out) {
    const a = anchors.get(m.id)!
    let into = groups.find(g => fitsStory(g.first, a)
      && (shareACountry(a, g.first) || shareAWord(a, g.first) || g.members.some(x => isSameStory(m, x))))
    if (!into && amongThem.has(m.id)) {
      const before = out.filter(x => byArrival(x, m) < 0 && groupOf.has(x.id)).pop()
      into = before ? groupOf.get(before.id) : undefined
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
       SELECT s.story_id::text AS story, s.id::text AS id, s.title, s.category, s.severity, s.source_ids[1]::text AS source_id,
              s.original_urls[1] AS first_url, s.location_name, s.reliability_score, s.tags,
              COALESCE(s.event_time, s.created_at) AS published_at, trim(s.language) AS language,
              ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lng, trim(s.country_code) AS country_code,
              s.created_at,
              row_number() OVER (PARTITION BY s.story_id ORDER BY s.created_at ASC, s.id ASC) AS k
         FROM signals s JOIN recent r ON r.story_id = s.story_id
        WHERE s.status IN ('verified', 'pending')
     ) m WHERE k <= ?`,
    [since, MAX_STORIES, MAX_MEMBERS_EACH],
  )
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
export async function splitDriftedStories(hours = SPLIT_HOURS): Promise<SplitStats> {
  const started = Date.now()
  const stats: SplitStats = { at: new Date().toISOString(), hours, stories: 0, members: 0, split: 0, moved: 0, groups: 0, capped: false,
    guard: { ...founderGuard }, ms: 0, splits: [] }
  if (!(await ensureStoryIdColumn())) return stats
  const stories = await readStories(hours)
  stats.stories = stories.size
  for (const [story, members] of stories) {
    stats.members += members.length
    if (stats.moved >= MAX_MOVED) { stats.capped = true; break }
    const plan = planSplit(story, members)
    if (!plan) continue
    const changed: SplitGroup[] = []
    let moved = 0
    for (const g of plan.groups) {
      const res = g.root
        ? await db.raw('UPDATE signals SET story_id = ?::uuid WHERE story_id = ?::uuid AND id = ANY(?::uuid[])', [g.root, story, g.ids])
        : await db.raw('UPDATE signals SET story_id = NULL WHERE story_id = ?::uuid AND id = ANY(?::uuid[])', [story, g.ids])
      const n = Number((res as { rowCount?: number } | undefined)?.rowCount ?? 0)
      if (n > 0) { moved += n; changed.push(g) }
    }
    if (moved === 0) continue
    stats.split++
    stats.moved += moved
    stats.groups += changed.filter(g => g.root).length
    if (stats.splits.length < 20) stats.splits.push({ story, moved, groups: changed.length, stays: plan.stays })
    const entry = JSON.stringify({ at: new Date().toISOString(), story, groups: changed })
    await redis.multi().lpush(SPLIT_UNDO_KEY, entry).ltrim(SPLIT_UNDO_KEY, 0, UNDO_KEEP - 1).expire(SPLIT_UNDO_KEY, UNDO_TTL_S)
      .exec().catch(err => logger.warn({ err, story }, 'Story split: the undo record was not kept'))
    logger.info({ story, moved, groups: changed.length, stays: plan.stays }, 'Story split: reports of another event given their own story')
  }
  stats.ms = Date.now() - started
  stats.guard = { ...founderGuard }
  await redis.setex(SPLIT_RECORD_KEY, 7 * 24 * 60 * 60, JSON.stringify(stats)).catch(() => undefined)
  logger.info({ ...stats, splits: stats.splits.length }, 'Story split: pass done')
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
