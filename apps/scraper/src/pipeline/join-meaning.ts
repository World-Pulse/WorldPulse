/**
 * join-meaning.ts — one event told as two stories in two languages, joined by meaning (Dec 6, 2026)
 *
 * Devon, Dec 5, 11:47 PM ET: "Yes proceed" (joining stories in every language with a model on our own server).
 * The word passes join a story in another language when they can read it: the translated look reads seven
 * languages (cross-language.ts), and names and numbers carry over in many more. A story in Hindi, Arabic,
 * Turkish or Vietnamese about an event with few names stays a story of its own beside the English one, and
 * the outlets counted for the event are split between them. This pass reads every headline's meaning
 * (lib/meaning.ts: LaBSE, one model for 109 languages) and joins two stories when their headlines mean the
 * same thing.
 *
 * A story's meaning is the average of its headlines' (its earliest and latest reports in the last 36 hours,
 * as the word pass reads them: correlate.ts readStoryMembers). Two stories are joined when
 *   - most of their reports are in two different languages (one language's splits are the word passes' to join);
 *   - their meanings are 0.75 alike or more (1 = the same); 0.88 when either story has no report placed in a
 *     country: the day's routine reports (horoscopes, gold prices, a president's greetings on another country's
 *     national day) read alike in every language and are mostly placed nowhere;
 *   - each is the other's closest story in another language (a story close to two others waits: on Dec 5's
 *     stories, joining any pair over 0.66 made one story of the Strait of Hormuz's tanker attacks and its F-16
 *     shoot-down, events of one week and one strait; joining only closest pairs made none);
 *   - their reports are no more than 12 hours apart;
 *   - the countries their reports are placed in overlap, when both are placed (an earthquake in Japan and one
 *     in Chile are told in the same words), and the country most of one's reports are placed in is that of 20%
 *     or more of the other's, or the other way round (30% for a disaster or the weather): Greece's cold spell and
 *     Ukraine's frosts, gold prices in Nepal and in Bangladesh, strikes on Zaporizhzhia and on Belgorod were each
 *     one report away from overlapping; and
 *   - for a disaster or the weather, the places most of their reports are at are within 300 km of each other,
 *     when both have one (a bus crash in Andhra Pradesh and one in Pune came out 0.82 alike). A story's place
 *     is where 30% or more of its reports placed in more than a country are, within 300 km: an outlet's home
 *     (a Nepali paper's tunnel fire story at Kathmandu) or a stray report doesn't place a story.
 * Joined stories are read as one and the pass looks again, until no pair is left (a story told in 5 languages
 * is joined pair by pair). Two groups' likeness is then the average of their stories' likeness, story by story,
 * which stays what it was as groups grow (the likeness of the groups' own averages grows with them: that way,
 * after 11 rounds, the two Hormuz events became one story).
 *
 * Tested on the 459 stories of Dec 5-6 (3,456 reports in 41 languages): of the 106 pairs of one event's stories
 * among the 32 events marked by hand, 90 became one story and no two events did. Then on the server's own first
 * runs (Dec 6, 1,500 stories): with the first rules (0.70, no rule for stories placed nowhere or for main
 * countries) it proposed 302 joins; all were read, 15 joined two events (routine reports, weather in two
 * countries, strikes in two countries); these rules keep none of the 15 and 235 of the 278 right ones (the rest
 * of the 302 were near calls). __tests__/fixtures/meaning-stories-dec5.json keeps 17 of the evening's stories.
 *
 * It recorded without joining (MEANING_JOIN_LIVE off) until its runs had been read: every proposed join of the
 * first runs (Dec 6), then the joins new to each run: 8 of 8 one event at 3:50 AM ET; at 6:40 AM, the first run on
 * three hours of fresh stories, 47 of 49, the other two near calls (Putin skipping the G20 with Zelensky not invited
 * to it; Kyiv's missile strike with the day's shelling elsewhere in Ukraine). Each run is recorded either way
 * (scraper:join-meaning:last, in the status file as scraper_process.join_meaning), and each join keeps what its
 * stories held (MEANING_UNDO_KEY) for undoMeaningJoins.
 *
 * An event's stories go into its biggest story, which keeps its id, report by report (moveOrKeep): a report whose
 * headline reads unlike the rest of the event (less so when it is placed only outside the event's countries) stays in
 * its own story.
 * The first live run (Dec 6, 7:17 AM ET) joined whole stories and filed each event under its oldest report, so the
 * Turkish story that held Russia's nuclear accident and three Turkish fires besides China's tunnel fire gave that
 * story its id and its first reports; those joins were undone once and made again this way.
 */

import { logger } from '../lib/logger'
import { db } from '../lib/postgres'
import { redis } from '../lib/redis'
import { headlineMeanings, MEANING_MODEL, type MeaningRun, type MeaningSource } from '../lib/meaning'
import { MEANING_DIMS } from '../lib/meaning-core'
import {
  PLACE_BOUND_CATEGORIES, SAME_STORY_RADIUS_KM, anchorsOf, countryLevelPlace, fitsStory, haversineKm, readFounders, readStoryMembers,
  type StoryMember,
} from './correlate'
import { splitPlaces } from './geo'

/** Whether the pass joins stories, or only records the joins it would make */
export const MEANING_JOIN_LIVE = true
/** How alike two stories' meanings must be (1 = the same) */
export const MEANING_JOIN_MIN = 0.75
/** ...when either is a sports story (match reports read alike; with the full model 0.75 kept them apart on Dec 6) */
export const MEANING_JOIN_MIN_SPORTS = 0.75
/** ...when either story has no report placed in a country (horoscopes in Spanish and Portuguese came out 0.865 alike) */
export const MEANING_JOIN_MIN_UNPLACED = 0.88
/** The share of a story's placed reports its pair's main country must have (one of the two ways round) */
const COUNTRY_SHARE = 0.2
const COUNTRY_SHARE_PLACE_BOUND = 0.3
/**
 * A joined story's report goes with it unless its headline reads less than this like the event's other stories
 * (1 = the same), or less than MEANING_MOVE_MIN_ELSEWHERE when it is placed only outside the event's countries.
 * Replayed on the 07:50 UTC run of Dec 6 (1,735 reports of joined stories): under 0.4 were a bus crash, a court case
 * and football fixtures that their stories had taken in, and one report of Fort Hood's execution ("its last
 * moments"); the strays from 0.4 to 0.6 (Turkish fires and Russia's nuclear accident in the Turkish story of China's
 * tunnel fire, Saudi strikes on Yemen in a story of Pakistan's mine attack) are placed in other countries, while the
 * reports placed elsewhere by a wrong place (Fort Hood's in Montenegro, the F-16's in Bishkek, the song "Moskau" in
 * Moscow) read 0.6 or more like their event.
 */
export const MEANING_MOVE_MIN = 0.4
export const MEANING_MOVE_MIN_ELSEWHERE = 0.6
/** An event's countries: the one most of its placed reports are in, and any other with 20% of them */
const EVENT_COUNTRY_SHARE = 0.2
/** Pairs this alike or more are kept in the record, joined or not (to see what lies near the line) */
const RECORD_MIN = 0.60
const MAX_ROUNDS = 20
const MAX_GAP_HOURS = 12
/** Map points kept per story, for the distance check */
const MAX_POINTS = 48
export const MEANING_RECORD_KEY = 'scraper:join-meaning:last'
/** Each join made, with each story's reports before it (newest first, 14 days), to undo one (undoMeaningJoins) */
export const MEANING_UNDO_KEY = 'scraper:join-meaning:undo'
const UNDO_KEEP = 2_000
const UNDO_TTL_S = 14 * 24 * 60 * 60

/** A story, or stories already joined in this pass */
export interface MeaningGroup {
  stories: string[]
  /** one report of each of its stories (joinStory takes reports) */
  reports: string[]
  /** its headlines' numbers added up, and how many */
  sum: Float32Array
  n: number
  /** its reports in the pass's hours (all of them, not only those read) */
  size: number
  languages: Map<string, number>
  categories: Map<string, number>
  first: number | null
  last: number | null
  countries: Set<string>
  /** its reports by the country they are placed in */
  countryCounts: Map<string, number>
  /** where its reports placed in more than a country are ([lat, lng]) */
  points: Array<[number, number]>
}

/** The stories of the members read, each with its headlines' meaning; stories none of whose headlines has one are left out */
export function groupsFromMembers(members: readonly StoryMember[], vectors: ReadonlyArray<Float32Array | null>,
  countriesOf: (place: string) => string[] = placeCountries): MeaningGroup[] {
  const byStory = new Map<string, MeaningGroup>()
  members.forEach((m, i) => {
    let g = byStory.get(m.story)
    if (!g) {
      g = { stories: [m.story], reports: [m.id], sum: new Float32Array(MEANING_DIMS), n: 0, size: 0, languages: new Map(),
        categories: new Map(), first: null, last: null, countries: new Set(), countryCounts: new Map(), points: [] }
      byStory.set(m.story, g)
    }
    g.size = Math.max(g.size, m.size ?? 0)
    const v = vectors[i]
    if (!v) return
    for (let k = 0; k < MEANING_DIMS; k++) g.sum[k] = (g.sum[k] ?? 0) + (v[k] ?? 0)
    g.n++
    const lang = String(m.language ?? '').trim().toLowerCase()
    if (lang) g.languages.set(lang, (g.languages.get(lang) ?? 0) + 1)
    if (m.category) g.categories.set(m.category, (g.categories.get(m.category) ?? 0) + 1)
    const t = new Date(m.published_at).getTime()
    if (Number.isFinite(t)) {
      g.first = g.first === null ? t : Math.min(g.first, t)
      g.last = g.last === null ? t : Math.max(g.last, t)
    }
    // the report's country code (its place's), else the countries its place's name is in
    const placedIn = m.country ? [m.country] : m.location_name ? countriesOf(m.location_name) : []
    for (const c of placedIn) g.countries.add(c)
    if (placedIn[0]) g.countryCounts.set(placedIn[0], (g.countryCounts.get(placedIn[0]) ?? 0) + 1)
    if (m.lat != null && m.lng != null && Number.isFinite(m.lat) && Number.isFinite(m.lng) && g.points.length < MAX_POINTS
      && m.location_name && !countryLevelPlace(m.location_name)) {
      g.points.push([m.lat, m.lng])
    }
  })
  return [...byStory.values()].filter(g => g.n > 0).map(g => ({ ...g, size: Math.max(g.size, g.n) }))
}

const placeCache = new Map<string, string[]>()
/** The countries a place's name is in ("Strait of Hormuz" is IR; "Red Sea" none) */
function placeCountries(place: string): string[] {
  let c = placeCache.get(place)
  if (!c) {
    c = splitPlaces(place).countries
    if (placeCache.size > 20_000) placeCache.clear()
    placeCache.set(place, c)
  }
  return c
}

/** The most common of a count (the first by name on a tie); null when there is none */
function most(counts: ReadonlyMap<string, number>): string | null {
  let best: string | null = null
  let top = 0
  for (const [k, n] of counts) {
    if (n > top || (n === top && best !== null && k < best)) { best = k; top = n }
  }
  return best
}

/** The language most of its headlines are in */
export function mainLanguage(g: MeaningGroup): string | null {
  return most(g.languages)
}

/** The category most of its reports are in */
export function mainCategory(g: MeaningGroup): string | null {
  return most(g.categories)
}

function centroid(g: MeaningGroup): Float32Array {
  let norm = 0
  for (let k = 0; k < MEANING_DIMS; k++) norm += (g.sum[k] ?? 0) ** 2
  norm = Math.sqrt(norm) || 1
  const c = new Float32Array(MEANING_DIMS)
  for (let k = 0; k < MEANING_DIMS; k++) c[k] = (g.sum[k] ?? 0) / norm
  return c
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0
  for (let k = 0; k < MEANING_DIMS; k++) s += (a[k] ?? 0) * (b[k] ?? 0)
  return s
}

/** Hours between the two stories' reports (0 when they overlap, or when either has no time) */
export function hoursApart(a: MeaningGroup, b: MeaningGroup): number {
  if (a.first === null || a.last === null || b.first === null || b.last === null) return 0
  return Math.max(0, Math.max(a.first, b.first) - Math.min(a.last, b.last)) / 3_600_000
}

/** Whether both stories are placed and in no country in common */
export function countriesClash(a: MeaningGroup, b: MeaningGroup): boolean {
  if (a.countries.size === 0 || b.countries.size === 0) return false
  for (const c of a.countries) if (b.countries.has(c)) return false
  return true
}

function placedReports(g: MeaningGroup): number {
  let n = 0
  for (const c of g.countryCounts.values()) n += c
  return n
}

/**
 * Whether the countries most of two stories' reports are placed in differ, and neither is that of 20% of the
 * other's placed reports (30% for a disaster or the weather); stories with fewer than 2 placed reports aren't read
 * this way. A story that takes in reports of other events (a stray report placed in another country) no longer
 * makes the two stories' countries overlap.
 */
export function mainCountriesApart(a: MeaningGroup, b: MeaningGroup): boolean {
  const pa = placedReports(a)
  const pb = placedReports(b)
  if (pa < 2 || pb < 2) return false
  const ma = most(a.countryCounts)
  const mb = most(b.countryCounts)
  if (!ma || !mb || ma === mb) return false
  const share = placeBound(a) || placeBound(b) ? COUNTRY_SHARE_PLACE_BOUND : COUNTRY_SHARE
  return (b.countryCounts.get(ma) ?? 0) / pb < share && (a.countryCounts.get(mb) ?? 0) / pa < share
}

/** Share of a story's reports read that must be at one place for the story to have a place */
const SPOT_SHARE = 0.3

/**
 * Where a story is: the report placed in more than a country with the most others within 300 km of it, when 2 or
 * more reports and 30% or more of those read are there; null when the story has no such place (its reports placed
 * only at countries, or scattered: outlets' homes, stray reports)
 */
export function mainSpot(g: MeaningGroup): [number, number] | null {
  let best: [number, number] | null = null
  let top = 0
  for (const p of g.points) {
    let n = 0
    for (const q of g.points) if (haversineKm(p[0], p[1], q[0], q[1]) <= SAME_STORY_RADIUS_KM) n++
    if (n > top) { top = n; best = p }
  }
  return best && top >= 2 && top >= SPOT_SHARE * g.n ? best : null
}

function placeBound(g: MeaningGroup): boolean {
  return PLACE_BOUND_CATEGORIES.has(mainCategory(g) ?? '')
}

function spotsApart(a: [number, number] | null, b: [number, number] | null): boolean {
  return !!a && !!b && haversineKm(a[0], a[1], b[0], b[1]) > SAME_STORY_RADIUS_KM
}

/**
 * Whether a disaster or the weather is told in two places: either story mostly in those categories, and both
 * stories' places (mainSpot) more than 300 km apart (correlate.ts farApartEvents does this for two reports)
 */
export function farApart(a: MeaningGroup, b: MeaningGroup): boolean {
  return (placeBound(a) || placeBound(b)) && spotsApart(mainSpot(a), mainSpot(b))
}

export type PairVerdict = 'join' | 'not closest' | 'below' | 'hours apart' | 'countries' | 'far apart'

export interface MeaningJoin {
  round: number
  a: string
  b: string
  /** a report of each (for joinStory) */
  reportA: string
  reportB: string
  score: number
  langs: string
  sizes: [number, number]
}

export interface MeaningPair {
  a: string
  b: string
  score: number
  langs: string
  sizes: [number, number]
  verdict: PairVerdict
}

export interface MeaningDecision {
  joins: MeaningJoin[]
  /** the first round's pairs RECORD_MIN alike or more, best first, with what was decided */
  pairs: MeaningPair[]
  rounds: number
  /** pairs of stories in two languages compared in the first round */
  compared: number
}

/**
 * A group in the rounds: its stories' meanings (each scaled to length 1) added up, each weighted by its headlines
 * (acc), and that sum over its headlines (c). Two groups' likeness is the dot product of their c: the average of
 * their stories' likeness, story by story (for one story each, the likeness of the two stories' meanings).
 */
interface Live {
  g: MeaningGroup; acc: Float32Array; c: Float32Array; lang: string | null; sports: boolean
  bound: boolean; spot: [number, number] | null
}

function asLive(g: MeaningGroup, acc: Float32Array): Live {
  const c = new Float32Array(MEANING_DIMS)
  for (let k = 0; k < MEANING_DIMS; k++) c[k] = (acc[k] ?? 0) / (g.n || 1)
  return { g, acc, c, lang: mainLanguage(g), sports: mainCategory(g) === 'sports', bound: placeBound(g), spot: mainSpot(g) }
}

/**
 * The joins to make, round by round (pure: the tests and the pass use it). Groups given are not changed.
 */
export async function decideMeaningJoins(input: readonly MeaningGroup[], options: {
  min?: number; minSports?: number; minUnplaced?: number; recordMin?: number; maxRounds?: number; maxGapHours?: number
  pause?: () => Promise<void>
} = {}): Promise<MeaningDecision> {
  const min = options.min ?? MEANING_JOIN_MIN
  const minSports = Math.max(options.minSports ?? MEANING_JOIN_MIN_SPORTS, min)
  const minUnplaced = Math.max(options.minUnplaced ?? MEANING_JOIN_MIN_UNPLACED, min)
  const recordMin = Math.min(options.recordMin ?? RECORD_MIN, min)
  const maxRounds = options.maxRounds ?? MAX_ROUNDS
  const maxGap = options.maxGapHours ?? MAX_GAP_HOURS
  const pause = options.pause ?? (() => new Promise<void>(resolve => setImmediate(resolve)))
  const groups = new Map<number, Live>()
  input.forEach((g, i) => {
    const copy: MeaningGroup = { ...g, stories: [...g.stories], reports: [...g.reports], sum: Float32Array.from(g.sum),
      languages: new Map(g.languages), categories: new Map(g.categories), countries: new Set(g.countries),
      countryCounts: new Map(g.countryCounts ?? []), points: [...g.points] }
    const acc = centroid(copy)
    for (let k = 0; k < MEANING_DIMS; k++) acc[k] = (acc[k] ?? 0) * copy.n
    groups.set(i, asLive(copy, acc))
  })
  const bar = (a: Live, b: Live) => Math.max(a.sports || b.sports ? minSports : min,
    placedReports(a.g) === 0 || placedReports(b.g) === 0 ? minUnplaced : 0)
  // pairs at least recordMin alike, in two languages, not ruled out by hours or places: the candidates
  const cands = new Map<string, { i: number; j: number; score: number }>()
  const key = (i: number, j: number) => (i < j ? `${i} ${j}` : `${j} ${i}`)
  const pairs: MeaningPair[] = []
  let compared = 0
  let work = 0
  const look = async (i: number, others: Iterable<number>, firstRound: boolean) => {
    const a = groups.get(i)
    if (!a?.lang) return
    for (const j of others) {
      if (j === i) continue
      const b = groups.get(j)
      if (!b?.lang || b.lang === a.lang) continue
      if (firstRound) compared++
      if (++work % 20_000 === 0) await pause()
      const score = dot(a.c, b.c)
      if (score < recordMin) continue
      const why: PairVerdict | null = hoursApart(a.g, b.g) > maxGap ? 'hours apart'
        : countriesClash(a.g, b.g) || mainCountriesApart(a.g, b.g) ? 'countries'
          : (a.bound || b.bound) && spotsApart(a.spot, b.spot) ? 'far apart' : null
      if (firstRound) {
        pairs.push({ a: a.g.stories[0]!, b: b.g.stories[0]!, score, langs: `${a.lang}-${b.lang}`, sizes: [a.g.size, b.g.size],
          verdict: why ?? (score >= bar(a, b) ? 'not closest' : 'below') })
      }
      if (!why) cands.set(key(i, j), { i: Math.min(i, j), j: Math.max(i, j), score })
    }
  }
  const ids = [...groups.keys()]
  for (const i of ids) await look(i, ids.filter(j => j > i), true)

  const joins: MeaningJoin[] = []
  let rounds = 0
  while (rounds < maxRounds) {
    // each group's closest candidate in another language
    const best = new Map<number, { other: number; score: number }>()
    for (const { i, j, score } of cands.values()) {
      for (const [x, y] of [[i, j], [j, i]] as const) {
        const b = best.get(x)
        if (!b || score > b.score || (score === b.score && y < b.other)) best.set(x, { other: y, score })
      }
    }
    const now = [...cands.values()]
      .filter(({ i, j, score }) => best.get(i)?.other === j && best.get(j)?.other === i
        && score >= bar(groups.get(i)!, groups.get(j)!))
      .sort((x, y) => y.score - x.score || x.i - y.i)
    if (now.length === 0) break
    rounds++
    for (const { i, j, score } of now) {
      const a = groups.get(i)
      const b = groups.get(j)
      if (!a || !b) continue
      joins.push({ round: rounds, a: a.g.stories[0]!, b: b.g.stories[0]!, reportA: a.g.reports[0]!, reportB: b.g.reports[0]!,
        score, langs: `${a.lang}-${b.lang}`, sizes: [a.g.size, b.g.size] })
      if (rounds === 1) {
        const p = pairs.find(x => (x.a === a.g.stories[0] && x.b === b.g.stories[0]) || (x.a === b.g.stories[0] && x.b === a.g.stories[0]))
        if (p) p.verdict = 'join'
      }
      // b into a: one group from here on
      const g = a.g
      for (let k = 0; k < MEANING_DIMS; k++) g.sum[k] = (g.sum[k] ?? 0) + (b.g.sum[k] ?? 0)
      const acc = a.acc
      for (let k = 0; k < MEANING_DIMS; k++) acc[k] = (acc[k] ?? 0) + (b.acc[k] ?? 0)
      g.n += b.g.n
      g.size += b.g.size
      g.stories.push(...b.g.stories)
      g.reports.push(...b.g.reports)
      for (const [lang, n] of b.g.languages) g.languages.set(lang, (g.languages.get(lang) ?? 0) + n)
      for (const [cat, n] of b.g.categories) g.categories.set(cat, (g.categories.get(cat) ?? 0) + n)
      if (b.g.first !== null) g.first = g.first === null ? b.g.first : Math.min(g.first, b.g.first)
      if (b.g.last !== null) g.last = g.last === null ? b.g.last : Math.max(g.last, b.g.last)
      for (const c of b.g.countries) g.countries.add(c)
      for (const [c, n] of b.g.countryCounts) g.countryCounts.set(c, (g.countryCounts.get(c) ?? 0) + n)
      for (const p of b.g.points) if (g.points.length < MAX_POINTS * 4) g.points.push(p)
      groups.delete(j)
      groups.set(i, asLive(g, acc))
      for (const k of [...cands.keys()]) {
        const c = cands.get(k)!
        if (c.i === i || c.j === i || c.i === j || c.j === j) cands.delete(k)
      }
    }
    // the joined groups against all the others again
    for (const i of new Set(now.map(x => x.i))) if (groups.has(i)) await look(i, [...groups.keys()], false)
  }
  pairs.sort((x, y) => y.score - x.score)
  return { joins, pairs, rounds, compared }
}

export interface MeaningPassResult {
  proposed: number
  joined: number
  skipped: string | null
}

const round3 = (x: number) => Math.round(x * 1000) / 1000

/**
 * The pass: read the biggest stories' reports, their headlines' meaning, decide, and join (when live) or only
 * record. Run after the word pass (index.ts: 10 minutes after a start and every 3 hours).
 */
export async function joinStoriesByMeaning(options: {
  hours?: number; members?: StoryMember[]; source?: MeaningSource; live?: boolean; min?: number
  /** where the run's record goes (the hourly light pass keeps its own, join-light.ts) */
  recordKey?: string
  /** which of a join's stories go into its target (keepToTarget; tests give their own) */
  fit?: (merge: MeaningMerge) => Promise<MeaningMerge>
} = {}): Promise<MeaningPassResult> {
  const hours = options.hours ?? 36
  const isLive = options.live ?? MEANING_JOIN_LIVE
  const min = options.min ?? MEANING_JOIN_MIN
  const started = Date.now()
  const members = options.members ?? await readStoryMembers(hours)
  const run: MeaningRun = await (options.source ?? headlineMeanings)(members.map(m => m.title ?? ''))
  const groups = groupsFromMembers(members, run.vectors)
  // each story's size before the rounds add groups up
  const sizes = new Map(groups.map(g => [g.stories[0]!, g.size] as const))
  const decision = await decideMeaningJoins(groups, { min })
  let joined = 0
  let left = 0
  let older = 0
  let apart = 0
  if (isLive) {
    const since = started - hours * 60 * 60 * 1000
    const meanings = new Map<string, Float32Array>()
    members.forEach((m, i) => { const v = run.vectors[i]; if (v) meanings.set(m.id, v) })
    for (const proposed of mergesFromJoins(decision.joins, story => sizes.get(story) ?? 0)) {
      // ...each story only when it fits the target's first reports (Dec 13, 2026: correlate.ts fitsStory, as a whole)
      const merge = await (options.fit ?? keepToTarget)(proposed).catch(() => proposed)
      apart += proposed.stories.length - merge.stories.length
      if (merge.stories.length < 2) continue
      const r = await mergeWithUndo(merge, meanings, since).catch(err => {
        logger.warn({ err, target: merge.target, stories: merge.stories.length }, 'Joining stories by meaning failed')
        return { moved: 0, left: 0, older: 0 }
      })
      joined += r.moved
      left += r.left
      older += r.older
    }
  }
  const record = {
    at: new Date().toISOString(),
    hours,
    live: isLive,
    min,
    model: MEANING_MODEL,
    stories: groups.length,
    members: members.length,
    headlines: run.distinct,
    cached: run.cached,
    computed: run.computed,
    load_ms: run.loadMs,
    compute_ms: run.computeMs,
    skipped: run.skipped,
    compared: decision.compared,
    rounds: decision.rounds,
    proposed: decision.joins.length,
    joined,
    // stories of a join left out: their first reports name only other countries than the target's, and no name of theirs
    apart,
    // reports of joined stories that stayed where they were: read and unlike the event, or from before the hours read
    left,
    older,
    // the first round's pairs 0.60 alike or more, by what was decided
    verdicts: decision.pairs.reduce<Record<string, number>>((n, p) => ({ ...n, [p.verdict]: (n[p.verdict] ?? 0) + 1 }), {}),
    // every join (to read them all before the pass is turned on; the first run of Dec 6 proposed 299)
    joins: decision.joins.slice(0, 500).map(j => ({ a: j.a, b: j.b, score: round3(j.score), langs: j.langs, sizes: j.sizes, round: j.round })),
    near: decision.pairs.filter(p => p.verdict !== 'join').slice(0, 20)
      .map(p => ({ a: p.a, b: p.b, score: round3(p.score), langs: p.langs, sizes: p.sizes, verdict: p.verdict })),
    ms: Date.now() - started,
  }
  await redis.setex(options.recordKey ?? MEANING_RECORD_KEY, 7 * 24 * 60 * 60, JSON.stringify(record)).catch(() => undefined)
  logger.info({ ...record, joins: record.joins.length, near: record.near.length, verdicts: undefined }, isLive
    ? 'Stories across languages: joining by meaning done'
    : 'Stories across languages: joins by meaning recorded (not made)')
  return { proposed: decision.joins.length, joined, skipped: run.skipped }
}

/** One event's stories joined in a run: the story the others go into (the biggest), and the least alike of its joins */
export interface MeaningMerge {
  target: string
  stories: string[]
  score: number
  langs: string
}

/**
 * A join's stories that fit its target's first reports (Dec 13, 2026; correlate.ts fitsStory, as a whole): one that
 * names only other countries, and fewer than two of their names or things, stays a story of its own. The meaning
 * model reads a militia's attack on a mine in Pakistan and on a president's helicopter in Colombia as alike.
 */
export async function keepToTarget(merge: MeaningMerge): Promise<MeaningMerge> {
  const founders = await readFounders(merge.stories)
  const target = anchorsOf(founders.get(merge.target) ?? [])
  const stories = merge.stories.filter(s => s === merge.target || fitsStory(target, anchorsOf(founders.get(s) ?? []), true))
  return stories.length === merge.stories.length ? merge : { ...merge, stories }
}

/** A run's joins as events: stories joined to each other, directly or through others, are one event */
export function mergesFromJoins(joins: readonly MeaningJoin[], sizeOf: (story: string) => number): MeaningMerge[] {
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    let r = x
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!
    parent.set(x, r)
    return r
  }
  for (const j of joins) {
    if (!parent.has(j.a)) parent.set(j.a, j.a)
    if (!parent.has(j.b)) parent.set(j.b, j.b)
    const ra = find(j.a)
    const rb = find(j.b)
    if (ra !== rb) parent.set(rb, ra)
  }
  const events = new Map<string, MeaningMerge>()
  for (const j of joins) {
    const root = find(j.a)
    let e = events.get(root)
    if (!e) {
      e = { target: '', stories: [], score: j.score, langs: j.langs }
      events.set(root, e)
    }
    for (const story of [j.a, j.b]) if (!e.stories.includes(story)) e.stories.push(story)
    if (j.score < e.score) { e.score = j.score; e.langs = j.langs }
  }
  return [...events.values()].map(e => {
    // the biggest story keeps its id (on a tie, the first named)
    const target = e.stories.reduce((best, story) => (sizeOf(story) > sizeOf(best) ? story : best), e.stories[0]!)
    return { ...e, target }
  })
}

/** A report of an event's stories: its story, when it came, the countries it is placed in */
export interface MergeReport {
  id: string
  story: string
  at: number
  countries: string[]
}

/**
 * Which reports of an event's stories go into its target story, by story. A report stays in its own story when its
 * headline reads less than MEANING_MOVE_MIN like the event's other stories, or less than MEANING_MOVE_MIN_ELSEWHERE
 * when it is placed only in countries that aren't the event's (a stray of another event its story took in: Turkish
 * fires and Russia's nuclear accident in the Turkish story of China's tunnel fire, Dec 6). Reports whose headlines
 * weren't read go with their story if they are from the hours read (a big story's middle), and stay if older.
 */
export function moveOrKeep(merge: MeaningMerge, reports: readonly MergeReport[],
  meanings: ReadonlyMap<string, Float32Array>, since = Number.NEGATIVE_INFINITY): { move: Map<string, string[]>; keep: Map<string, string[]> } {
  // each story's reports by the country they are placed in
  const byStory = new Map<string, Map<string, number>>()
  for (const r of reports) {
    if (!r.countries[0]) continue
    const counts = byStory.get(r.story) ?? new Map<string, number>()
    counts.set(r.countries[0], (counts.get(r.countries[0]) ?? 0) + 1)
    byStory.set(r.story, counts)
  }
  // the event's countries as its stories other than one tell them (a story's own strays don't make their country
  // the event's): the most common, and any other with 20% of the placed reports; none when fewer than 2 are placed
  const countriesFor = new Map<string, Set<string>>()
  const eventCountriesOf = (story: string): Set<string> => {
    let out = countriesFor.get(story)
    if (out) return out
    const counts = new Map<string, number>()
    let placed = 0
    for (const [s, c] of byStory) {
      if (s === story) continue
      for (const [country, n] of c) { counts.set(country, (counts.get(country) ?? 0) + n); placed += n }
    }
    out = new Set<string>()
    if (placed >= 2) {
      const top = most(counts)
      if (top) out.add(top)
      for (const [c, n] of counts) if (n / placed >= EVENT_COUNTRY_SHARE) out.add(c)
    }
    countriesFor.set(story, out)
    return out
  }
  // each story's headlines' meanings added up (each scaled to length 1), and how many
  const sums = new Map<string, { sum: Float32Array; n: number }>()
  for (const r of reports) {
    const v = meanings.get(r.id)
    if (!v) continue
    let norm = 0
    for (let k = 0; k < MEANING_DIMS; k++) norm += (v[k] ?? 0) ** 2
    norm = Math.sqrt(norm)
    if (!(norm > 0)) continue
    let t = sums.get(r.story)
    if (!t) { t = { sum: new Float32Array(MEANING_DIMS), n: 0 }; sums.set(r.story, t) }
    for (let k = 0; k < MEANING_DIMS; k++) t.sum[k] = (t.sum[k] ?? 0) + (v[k] ?? 0) / norm
    t.n++
  }
  // the meaning of the event's stories other than one
  const others = new Map<string, Float32Array | null>()
  const othersOf = (story: string): Float32Array | null => {
    if (others.has(story)) return others.get(story)!
    const c = new Float32Array(MEANING_DIMS)
    let n = 0
    for (const [s, t] of sums) {
      if (s === story) continue
      for (let k = 0; k < MEANING_DIMS; k++) c[k] = (c[k] ?? 0) + (t.sum[k] ?? 0)
      n += t.n
    }
    let norm = 0
    for (let k = 0; k < MEANING_DIMS; k++) norm += (c[k] ?? 0) ** 2
    norm = Math.sqrt(norm)
    const out = n > 0 && norm > 0 ? c.map(x => x / norm) : null
    others.set(story, out)
    return out
  }
  const move = new Map<string, string[]>()
  const keep = new Map<string, string[]>()
  for (const r of reports) {
    if (r.story === merge.target) continue
    const v = meanings.get(r.id)
    const c = v ? othersOf(r.story) : null
    // a report from before the hours read stays with its story: no headline of it was read, and a story that took in
    // other events holds them longest (the Turkish story's Russian nuclear accident of Dec 4, its first report)
    let stays = !v && Number.isFinite(r.at) && r.at < since
    if (v && c) {
      let norm = 0
      for (let k = 0; k < MEANING_DIMS; k++) norm += (v[k] ?? 0) ** 2
      const like = dot(v, c) / (Math.sqrt(norm) || 1)
      const eventCountries = eventCountriesOf(r.story)
      const elsewhere = r.countries.length > 0 && eventCountries.size > 0 && !r.countries.some(x => eventCountries.has(x))
      stays = like < MEANING_MOVE_MIN || (elsewhere && like < MEANING_MOVE_MIN_ELSEWHERE)
    }
    const to = stays ? keep : move
    const list = to.get(r.story) ?? []
    list.push(r.id)
    to.set(r.story, list)
  }
  return { move, keep }
}

const rowCount = (res: unknown) => Number((res as { rowCount?: number } | undefined)?.rowCount ?? 0)

/**
 * Join one event's stories into its target, report by report (moveOrKeep), keeping what changed so it can be undone
 * (MEANING_UNDO_KEY: each report's story before). A story whose own first report moves files what stays under the
 * first of those, as a story is filed under its first report.
 */
async function mergeWithUndo(merge: MeaningMerge, meanings: ReadonlyMap<string, Float32Array>, since: number):
  Promise<{ moved: number; left: number; older: number }> {
  const res = await db.raw(
    `SELECT id::text AS id, story_id::text AS story, created_at, country_code, location_name FROM signals
      WHERE story_id = ANY(?::uuid[])`,
    [merge.stories],
  )
  const rows = (res as { rows?: Array<{ id: string; story: string; created_at: string | Date | null; country_code: string | null;
    location_name: string | null }> } | undefined)?.rows ?? []
  // the target joined elsewhere since the stories were read
  if (!rows.some(r => r.story === merge.target)) return { moved: 0, left: 0, older: 0 }
  const reports: MergeReport[] = rows.map(r => {
    const code = String(r.country_code ?? '').trim().toUpperCase()
    return {
      id: r.id, story: r.story, at: r.created_at ? new Date(r.created_at).getTime() : Number.NaN,
      countries: /^[A-Z]{2}$/.test(code) ? [code] : r.location_name ? placeCountries(r.location_name) : [],
    }
  })
  const { move, keep } = moveOrKeep(merge, reports, meanings, since)
  const changed: Record<string, string[]> = {}
  let moved = 0
  let left = 0
  let older = 0
  for (const kept of keep.values()) for (const id of kept) if (meanings.has(id)) left++; else older++
  for (const [story, ids] of move) {
    const n = rowCount(await db.raw('UPDATE signals SET story_id = ?::uuid WHERE story_id = ?::uuid AND id = ANY(?::uuid[])',
      [merge.target, story, ids]))
    if (n === 0) continue
    moved += n
    changed[story] = [...ids]
    const kept = keep.get(story) ?? []
    if (kept.length > 0 && ids.includes(story)) {
      const first = reports.filter(r => kept.includes(r.id))
        .sort((x, y) => (Number.isFinite(x.at) ? x.at : Infinity) - (Number.isFinite(y.at) ? y.at : Infinity) || (x.id < y.id ? -1 : 1))[0]
      if (first) {
        await db.raw('UPDATE signals SET story_id = ?::uuid WHERE story_id = ?::uuid AND id = ANY(?::uuid[])', [first.id, story, kept])
        changed[story].push(...kept)
      }
    }
  }
  if (moved > 0) {
    const entry = JSON.stringify({ at: new Date().toISOString(), score: round3(merge.score), langs: merge.langs, target: merge.target,
      stories: changed })
    await redis.multi().lpush(MEANING_UNDO_KEY, entry).ltrim(MEANING_UNDO_KEY, 0, UNDO_KEEP - 1).expire(MEANING_UNDO_KEY, UNDO_TTL_S)
      .exec().catch(err => logger.warn({ err }, 'Joining by meaning: the undo record was not kept'))
  }
  return { moved, left, older }
}

/**
 * Undo the joins by meaning made since `since` whose stories include `story` (or all of them): each report goes back
 * to the story it was in before, newest join first. Reports added since the join stay where they are. Undone all,
 * those joins come off the list. For a one-off repair (run once at a start, index.ts), not run on its own.
 */
export async function undoMeaningJoins(since: Date, story?: string): Promise<number> {
  const entries = (await redis.lrange(MEANING_UNDO_KEY, 0, UNDO_KEEP - 1).catch(() => [] as string[]))
  let rows = 0
  // the joins since `since` lead the list (newest first): undone all, they come off it
  let lead = 0
  for (let i = 0; i < entries.length; i++) {
    let e: { at?: string; stories?: Record<string, string[]> }
    try { e = JSON.parse(entries[i]!) } catch { if (lead === i) lead++; continue }
    if (!e.at || new Date(e.at) < since) break
    lead++
    if (!e.stories) continue
    if (story && !Object.prototype.hasOwnProperty.call(e.stories, story)) continue
    for (const [was, ids] of Object.entries(e.stories)) {
      if (!/^[0-9a-f-]{36}$/.test(was) || !Array.isArray(ids) || ids.length === 0) continue
      const res = await db.raw('UPDATE signals SET story_id = ?::uuid WHERE id = ANY(?::uuid[]) AND story_id IS DISTINCT FROM ?::uuid',
        [was, ids, was])
      rows += Number((res as { rowCount?: number } | undefined)?.rowCount ?? 0)
    }
  }
  if (!story && lead > 0) await redis.ltrim(MEANING_UNDO_KEY, lead, -1).catch(() => undefined)
  return rows
}
