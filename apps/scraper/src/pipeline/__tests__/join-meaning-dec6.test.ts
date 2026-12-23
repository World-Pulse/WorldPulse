/**
 * One event told as two stories in two languages, joined by meaning (Dec 6, 2026; Devon, Dec 5: "Yes proceed").
 * The rules on made-up meanings, then on the meanings of 17 of the stories of the evening of Dec 5 (the splits
 * and the near misses), then the pass itself with its record.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import * as path from 'node:path'

const setex = vi.fn(async () => 'OK')
const undoList: string[] = []
const multi = vi.fn(() => {
  const chain = { lpush: (_k: string, v: string) => { undoList.unshift(v); return chain }, ltrim: () => chain, expire: () => chain, exec: async () => [] }
  return chain
})
const ltrim = vi.fn(async () => 'OK')
vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex, set: vi.fn(async () => 'OK'), multi,
  lrange: vi.fn(async () => [...undoList]), ltrim } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})
const joinStory = vi.fn(async (_ids: string[]) => 5)
vi.mock('../stories', () => ({ joinStory, ensureStoryIdColumn: vi.fn(async () => true) }))

const jm = await import('../join-meaning')
const { db } = await import('../../lib/postgres') as unknown as { db: { raw: ReturnType<typeof vi.fn> } }
const { MEANING_DIMS, decodeMeaning } = await import('../../lib/meaning-core')
import type { MeaningGroup } from '../join-meaning'
import type { StoryMember } from '../correlate'

/** A unit vector at `cos` from axis a towards axis b */
function dir(cos: number, a = 0, b = 1): Float32Array {
  const v = new Float32Array(MEANING_DIMS)
  v[a] = cos
  v[b] = Math.sqrt(1 - cos * cos)
  return v
}

const T0 = Date.parse('2026-12-05T12:00:00Z')
function group(story: string, v: Float32Array, over: Partial<MeaningGroup> & { lang?: string; category?: string } = {}): MeaningGroup {
  const { lang = 'en', category = 'disaster', ...rest } = over
  const countries = rest.countries ?? new Set(['CN'])
  return {
    stories: [story], reports: [`${story}-r1`], sum: Float32Array.from(v, x => x * 3), n: 3, size: 3,
    languages: new Map([[lang, 3]]), categories: new Map([[category, 3]]), first: T0, last: T0 + 3_600_000,
    countries, countryCounts: new Map([...countries].map(c => [c, 3])), points: [], ...rest,
  }
}
/** A group placed in countries, so many reports each */
function placedIn(counts: Record<string, number>): Pick<MeaningGroup, 'countries' | 'countryCounts'> {
  return { countries: new Set(Object.keys(counts)), countryCounts: new Map(Object.entries(counts)) }
}

describe('the rules, on made-up meanings', () => {
  it('joins two stories in two languages that mean the same thing', async () => {
    const d = await jm.decideMeaningJoins([group('en', dir(1)), group('es', dir(0.9), { lang: 'es' })])
    expect(d.joins).toHaveLength(1)
    expect(d.joins[0]).toMatchObject({ a: 'en', b: 'es', reportA: 'en-r1', reportB: 'es-r1', round: 1, langs: 'en-es' })
    expect(d.pairs[0]!.verdict).toBe('join')
    expect(d.compared).toBe(1)
  })

  it("leaves one language's stories to the word passes, and a story whose most reports are in another language is compared", async () => {
    expect((await jm.decideMeaningJoins([group('a', dir(1)), group('b', dir(0.95))])).compared).toBe(0)
    const mixed = group('mixed', dir(0.9), { languages: new Map([['en', 3], ['es', 1]]) })
    const d = await jm.decideMeaningJoins([mixed, group('es', dir(1), { lang: 'es' })])
    expect(d.joins).toHaveLength(1)
  })

  it('needs 0.75 alike, sports too, and 0.88 when a story is placed in no country (the day\'s routine reports)', async () => {
    const below = await jm.decideMeaningJoins([group('en', dir(1)), group('es', dir(0.72), { lang: 'es' })])
    expect(below.joins).toHaveLength(0)
    expect(below.pairs[0]!.verdict).toBe('below')
    const sports = await jm.decideMeaningJoins([group('en', dir(1), { category: 'sports' }), group('es', dir(0.73), { lang: 'es', category: 'sports' })])
    expect(sports.joins).toHaveLength(0)
    const sportsClose = await jm.decideMeaningJoins([group('en', dir(1), { category: 'sports' }), group('es', dir(0.8), { lang: 'es', category: 'sports' })])
    expect(sportsClose.joins).toHaveLength(1)
    const nowhere = { countries: new Set<string>(), countryCounts: new Map<string, number>() }
    const horoscope = await jm.decideMeaningJoins([group('es', dir(1), { lang: 'es', ...nowhere }), group('pt', dir(0.865), { lang: 'pt', ...nowhere })])
    expect(horoscope.joins).toHaveLength(0)
    expect(horoscope.pairs[0]!.verdict).toBe('below')
    expect((await jm.decideMeaningJoins([group('es', dir(1), { lang: 'es', ...nowhere }), group('pt', dir(0.9), { lang: 'pt' })])).joins).toHaveLength(1)
  })

  it("keeps apart stories mostly placed in two countries, though a stray report makes their countries overlap", async () => {
    // Greece's cold spell, one of its reports on "the Ukrainian blizzard", and Ukraine's frosts (Dec 6)
    const greece = group('el', dir(1), { lang: 'el', category: 'politics', ...placedIn({ GR: 5, UA: 1 }) })
    const ukraine = group('uk', dir(0.9), { lang: 'uk', category: 'politics', ...placedIn({ UA: 4 }) })
    expect(jm.mainCountriesApart(greece, ukraine)).toBe(true)
    expect((await jm.decideMeaningJoins([greece, ukraine])).pairs[0]!.verdict).toBe('countries')
    // ...but not one event in two countries, each with a fifth of the other's reports or more
    const strike = group('en', dir(1), { ...placedIn({ IR: 4, US: 2 }) })
    expect((await jm.decideMeaningJoins([strike, group('es', dir(0.9), { lang: 'es', ...placedIn({ US: 5 }) })])).joins).toHaveLength(1)
    // a disaster or the weather needs 30%
    const quarter = (category: string) => [group('el', dir(1), { lang: 'el', category, ...placedIn({ GR: 3, UA: 1 }) }),
      group('uk', dir(0.9), { lang: 'uk', category, ...placedIn({ UA: 4 }) })]
    expect((await jm.decideMeaningJoins(quarter('politics'))).joins).toHaveLength(1)
    expect((await jm.decideMeaningJoins(quarter('weather'))).pairs[0]!.verdict).toBe('countries')
    // and a story with fewer than 2 placed reports isn't read this way
    expect(jm.mainCountriesApart(group('a', dir(1), placedIn({ GR: 1 })), group('b', dir(1), placedIn({ UA: 4 })))).toBe(false)
  })

  it('keeps apart stories 12 hours apart, in no country in common, or (a disaster) 300 km apart', async () => {
    const late = group('es', dir(0.95), { lang: 'es', first: T0 + 14 * 3_600_000, last: T0 + 15 * 3_600_000 })
    expect((await jm.decideMeaningJoins([group('en', dir(1)), late])).pairs[0]!.verdict).toBe('hours apart')
    const chile = group('es', dir(0.95), { lang: 'es', countries: new Set(['CL']) })
    expect((await jm.decideMeaningJoins([group('en', dir(1), { countries: new Set(['JP']) }), chile])).pairs[0]!.verdict).toBe('countries')
    // no country on one side: not a clash
    expect((await jm.decideMeaningJoins([group('en', dir(1), { countries: new Set() }), chile])).joins).toHaveLength(1)
    const hyderabad: Array<[number, number]> = [[17.385, 78.487], [17.4, 78.5]]
    const pune: Array<[number, number]> = [[18.52, 73.856], [18.5, 73.9]]
    const crash = (story: string, lang: string, points: Array<[number, number]>) =>
      group(story, story === 'te' ? dir(1) : dir(0.9), { lang, countries: new Set(['IN']), points })
    expect((await jm.decideMeaningJoins([crash('te', 'te', hyderabad), crash('mr', 'mr', pune)])).pairs[0]!.verdict).toBe('far apart')
    // ...but not a story with no place of its own: one report at an outlet's home is not where the story is
    const home = group('ne', dir(0.95), { lang: 'ne', n: 4, points: [[27.7, 85.3]] })
    expect(jm.mainSpot(home)).toBeNull()
    expect((await jm.decideMeaningJoins([group('en', dir(1), { points: [[26.07, 119.3], [26.1, 119.3]] }), home])).joins).toHaveLength(1)
    // ...nor a story that isn't a disaster or the weather
    expect((await jm.decideMeaningJoins([group('te', dir(1), { lang: 'te', category: 'politics', points: hyderabad }),
      group('mr', dir(0.9), { lang: 'mr', category: 'politics', points: pune })])).joins).toHaveLength(1)
  })

  it("joins only each story's closest, and keeps apart what only a joined pair brings near (the Hormuz case)", async () => {
    // B is A's closest (0.80), C is B's (0.94); A and C are 0.60 alike, so B and C together are 0.70 alike to A
    const a = dir(1, 0, 1)
    const c = new Float32Array(MEANING_DIMS); c[0] = 0.6; c[2] = 0.8
    const b = new Float32Array(MEANING_DIMS); b[0] = 0.8; b[1] = 0.15; b[2] = 0.58
    const nb = Math.hypot(...b); for (let i = 0; i < MEANING_DIMS; i++) b[i] = b[i]! / nb
    const d = await jm.decideMeaningJoins([group('A', a), group('B', b, { lang: 'es' }), group('C', c, { lang: 'fr' })])
    expect(d.joins.map(j => [j.a, j.b])).toEqual([['B', 'C']])
    expect(d.pairs.find(p => p.a === 'A' && p.b === 'B')?.verdict).toBe('not closest')
  })

  it('joins an event told in four languages pair by pair, round after round', async () => {
    const stories = [['en', 1], ['es', 0.92], ['fr', 0.9], ['pt', 0.88]] as const
    const d = await jm.decideMeaningJoins(stories.map(([lang, cos]) => group(lang, dir(cos), { lang })))
    expect(d.joins).toHaveLength(3)
    expect(d.rounds).toBeGreaterThanOrEqual(2)
    expect(new Set(d.joins.flatMap(j => [j.a, j.b]))).toEqual(new Set(['en', 'es', 'fr', 'pt']))
  })

  it('reads members into stories: languages, categories, times, country codes before place names, places', () => {
    const m = (id: string, story: string, lang: string, over: Partial<StoryMember> = {}): StoryMember => ({
      id, story, title: id, category: 'disaster', severity: 'high', source_id: `o-${id}`, location_name: 'Fuding, Fujian, China',
      lat: 27.32, lng: 120.2, published_at: new Date(T0).toISOString(), reliability_score: 0.7, tags: [], language: lang, size: 9, ...over,
    })
    const countriesOf = vi.fn(() => ['XX'])
    const groups = jm.groupsFromMembers([
      m('1', 's1', 'en', { country: 'CN' }), m('2', 's1', 'en', { country: null }), m('3', 's1', 'es ', { published_at: new Date(T0 + 7_200_000).toISOString() }),
      m('4', 's2', 'tr'),
    ], [dir(1), dir(0.9), dir(0.95), null], countriesOf)
    expect(groups).toHaveLength(1)                       // s2 has no meaning
    const g = groups[0]!
    expect(g.n).toBe(3)
    expect(g.size).toBe(9)
    expect(Object.fromEntries(g.languages)).toEqual({ en: 2, es: 1 })
    expect(g.countries).toEqual(new Set(['CN', 'XX']))
    expect(Object.fromEntries(g.countryCounts)).toEqual({ CN: 1, XX: 2 })
    expect(countriesOf).toHaveBeenCalledTimes(2)
    expect(g.last! - g.first!).toBe(7_200_000)
    expect(g.points).toHaveLength(3)
    expect(jm.mainLanguage(g)).toBe('en')
    expect(jm.mainCategory(g)).toBe('disaster')
  })
})

describe("the evening of Dec 5's stories (LaBSE in full precision)", () => {
  interface Saved { story: string; event: string; headline: string; n: number; meaning: string; languages: Record<string, number>
    categories: Record<string, number>; first: string; last: string; countries: string[]; countryCounts: Record<string, number>
    points: Array<[number, number]> }
  const saved: { stories: Saved[] } = JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'meaning-stories-dec5.json'), 'utf8'))
  const groups: MeaningGroup[] = saved.stories.map(s => ({
    stories: [s.story], reports: [s.story], sum: decodeMeaning(Buffer.from(s.meaning, 'base64'))!, n: s.n, size: s.n,
    languages: new Map(Object.entries(s.languages)), categories: new Map(Object.entries(s.categories)),
    first: Date.parse(s.first), last: Date.parse(s.last), countries: new Set(s.countries),
    countryCounts: new Map(Object.entries(s.countryCounts)), points: s.points,
  }))
  const eventOf = new Map(saved.stories.map(s => [s.story, s.event]))

  it("joins each event's stories in other languages and no two events", async () => {
    const d = await jm.decideMeaningJoins(groups)
    const parent = new Map<string, string>()
    const find = (x: string): string => { const p = parent.get(x) ?? x; return p === x ? x : find(p) }
    for (const j of d.joins) {
      expect(eventOf.get(j.a)).toBe(eventOf.get(j.b))
      parent.set(find(j.b), find(j.a))
    }
    const together = (event: string) => new Set(saved.stories.filter(s => s.event === event).map(s => find(s.story))).size
    // the tunnel fire in English, Nepali, Bengali and Turkish; the tanker attacks in four languages; the F-16 in three
    expect(together('tunnel fire')).toBe(1)
    expect(together('Hormuz tankers')).toBe(1)
    expect(together('Hormuz F-16')).toBe(1)
    expect(together('Man United v Coventry')).toBe(1)
    // the two Hormuz events, the two bus crashes, two football matches: apart
    const tankers = find(saved.stories.find(s => s.event === 'Hormuz tankers')!.story)
    const f16 = find(saved.stories.find(s => s.event === 'Hormuz F-16')!.story)
    expect(tankers).not.toBe(f16)
    const verdict = (e1: string, e2: string) => d.pairs.find(p => (eventOf.get(p.a) === e1 && eventOf.get(p.b) === e2)
      || (eventOf.get(p.a) === e2 && eventOf.get(p.b) === e1))?.verdict
    expect(verdict('bus crash, Andhra Pradesh', 'bus crash, Pune')).toBe('far apart')
    expect(find(saved.stories.find(s => s.event === 'Brentford v Man City')!.story)).toBe(saved.stories.find(s => s.event === 'Brentford v Man City')!.story)
  })
})

describe('joining an event report by report', () => {
  const join = (a: string, b: string, score: number, langs = 'en-es') =>
    ({ round: 1, a, b, reportA: `${a}-r`, reportB: `${b}-r`, score, langs, sizes: [3, 3] as [number, number] })
  it('reads the joins of a run as events, each into its biggest story', () => {
    const sizes: Record<string, number> = { a: 5, b: 40, c: 3, d: 2, e: 2 }
    const merges = jm.mergesFromJoins([join('a', 'b', 0.9), join('b', 'c', 0.8, 'en-tr'), join('d', 'e', 0.95)], s => sizes[s] ?? 0)
    expect(merges).toEqual([
      { target: 'b', stories: ['a', 'b', 'c'], score: 0.8, langs: 'en-tr' },
      { target: 'd', stories: ['d', 'e'], score: 0.95, langs: 'en-es' },
    ])
  })

  it("moves a story's reports but those unlike the event, or half like it and placed only outside its countries", () => {
    const merge = { target: 'T', stories: ['T', 'S'], score: 0.8, langs: 'en-tr' }
    const r = (id: string, story: string, countries: string[] = []) => ({ id, story, at: 0, countries })
    const reports = [r('t1', 'T', ['CN']), r('t2', 'T', ['CN']), r('t3', 'T', ['US']),
      r('s1', 'S', ['CN']), r('s2', 'S'), r('s3', 'S', ['TR']), r('s4', 'S', ['TR']), r('s5', 'S', ['US']), r('s6', 'S', ['TR'])]
    const meanings = new Map([['t1', dir(1)], ['t2', dir(0.95)], ['s1', dir(0.9)], ['s2', dir(0.39, 0, 2)], ['s3', dir(0.5, 0, 2)],
      ['s5', dir(0.5, 0, 2)], ['s6', dir(0.9)]])
    const { move, keep } = jm.moveOrKeep(merge, reports, meanings)
    // s2 reads unlike the event (0.38); s3 reads half like it (0.49) and is placed in Turkey, not one of the event's
    // countries; s5 reads as much like it but is in the US, one of them (1 of T's 3 placed); s6 is placed in Turkey but
    // reads like the event (a wrong place); s4 wasn't read
    expect(move.get('S')).toEqual(['s1', 's4', 's5', 's6'])
    expect(keep.get('S')).toEqual(['s2', 's3'])
    expect(move.has('T')).toBe(false)
    // read from a time on, s4 (time 0, not read) is from before it and stays
    expect(jm.moveOrKeep(merge, reports, meanings, 1).keep.get('S')).toEqual(['s2', 's3', 's4'])
  })

  it('reads no countries for an event placed fewer than twice', () => {
    const merge = { target: 'T', stories: ['T', 'S'], score: 0.8, langs: 'en-tr' }
    const { move, keep } = jm.moveOrKeep(merge, [{ id: 't1', story: 'T', at: 0, countries: [] },
      { id: 's1', story: 'S', at: 0, countries: ['TR'] }], new Map())
    expect(move.get('S')).toEqual(['s1'])
    expect(keep.size).toBe(0)
  })
})

describe('the pass', () => {
  beforeEach(() => { setex.mockClear(); joinStory.mockClear() })
  const member = (id: string, story: string, lang: string): StoryMember => ({
    id, story, title: `headline ${id}`, category: 'disaster', severity: 'high', source_id: `o-${id}`, location_name: null,
    lat: null, lng: null, published_at: new Date(T0).toISOString(), reliability_score: 0.7, tags: [], language: lang, size: 2,
  })
  const members = [member('e1', 'S-en', 'en'), member('e2', 'S-en', 'en'), member('s1', 'S-es', 'es'), member('s2', 'S-es', 'es')]
  const source = vi.fn(async (texts: string[]) => ({
    vectors: texts.map(t => (t.includes('e') && !t.includes('s') ? dir(1) : dir(0.9))), distinct: texts.length, cached: 1, computed: 3,
    loadMs: 400, computeMs: 45, skipped: null,
  }))

  it('is on, and records the joins it would make and makes none when it is off', async () => {
    expect(jm.MEANING_JOIN_LIVE).toBe(true)
    const r = await jm.joinStoriesByMeaning({ members, source, live: false })
    expect(r).toEqual({ proposed: 1, joined: 0, skipped: null })
    expect(joinStory).not.toHaveBeenCalled()
    const [key, ttl, json] = setex.mock.calls.at(-1)! as unknown as [string, number, string]
    expect(key).toBe(jm.MEANING_RECORD_KEY)
    expect(ttl).toBe(7 * 24 * 60 * 60)
    const record = JSON.parse(json)
    expect(record).toMatchObject({ live: false, min: 0.75, stories: 2, members: 4, cached: 1, computed: 3, proposed: 1, joined: 0, rounds: 1 })
    expect(record.verdicts).toEqual({ join: 1 })
    expect(record.joins[0]).toMatchObject({ a: 'S-en', b: 'S-es', langs: 'en-es', round: 1 })
  })

  it('joins them when live into the bigger story, report by report, keeping what changed to undo it', async () => {
    undoList.length = 0
    db.raw.mockReset()
    // the stories' reports: S-es also holds two reports not read, s3 of the hours read and s9 of Dec 4
    db.raw.mockResolvedValueOnce({ rows: [
      { id: 'e1', story: 'S-en', created_at: '2026-12-05T10:00:00Z', country_code: 'CN', location_name: null },
      { id: 'e2', story: 'S-en', created_at: '2026-12-05T11:00:00Z', country_code: 'CN', location_name: null },
      { id: 's1', story: 'S-es', created_at: '2026-12-05T12:00:00Z', country_code: 'CN', location_name: null },
      { id: 's2', story: 'S-es', created_at: '2026-12-05T12:30:00Z', country_code: null, location_name: null },
      { id: 's3', story: 'S-es', created_at: '2026-12-05T13:00:00Z', country_code: null, location_name: null },
      { id: 's9', story: 'S-es', created_at: '2026-12-04T09:00:00Z', country_code: 'TR', location_name: 'Akhisar' },
    ] })
    db.raw.mockResolvedValueOnce({ rowCount: 3 })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-06T12:00:00Z'))
    // (the founders guard, keepToTarget, is read in story-split-dec13.test.ts: here every story fits)
    const r = await jm.joinStoriesByMeaning({ members, source, live: true, fit: async m => m }).finally(() => vi.useRealTimers())
    expect(r.joined).toBe(3)
    expect(db.raw.mock.calls).toHaveLength(2)
    // s3 wasn't read but is from the 36 hours read: it goes with its story; s9 (Dec 4) is from before them: it stays
    expect(db.raw.mock.calls[1]![1]).toEqual(['S-en', 'S-es', ['s1', 's2', 's3']])
    expect(undoList).toHaveLength(1)
    expect(JSON.parse(undoList[0]!)).toMatchObject({ langs: 'en-es', target: 'S-en', stories: { 'S-es': ['s1', 's2', 's3'] } })
    expect(undoList[0]!.startsWith('{"at":"')).toBe(true)
    const record = JSON.parse((setex.mock.calls.at(-1)! as unknown as [string, number, string])[2])
    expect(record).toMatchObject({ live: true, proposed: 1, joined: 3, left: 0, older: 1 })
    db.raw.mockReset()
  })

  it('files what stays of a story whose own first report moved under the first report that stays', async () => {
    undoList.length = 0
    db.raw.mockReset()
    const S = 'aaaaaaaa-0000-4000-8000-00000000000a', T = 'bbbbbbbb-0000-4000-8000-00000000000b'
    const K = 'cccccccc-0000-4000-8000-00000000000c', L = 'dddddddd-0000-4000-8000-00000000000d'
    const placed = (m: StoryMember, size: number): StoryMember => ({ ...m, country: 'CN', size })
    const stories = [placed(member(T, T, 'en'), 40), placed(member('t2', T, 'en'), 40), placed(member(S, S, 'tr'), 4),
      placed(member('s2', S, 'tr'), 4), placed(member(K, S, 'tr'), 4)]
    const meaning = vi.fn(async (texts: string[]) => ({
      vectors: texts.map(t => (t.endsWith(K) ? dir(0.2, 0, 2) : t.endsWith('s2') ? dir(0.95) : t.endsWith(S) ? dir(0.9) : dir(1))),
      distinct: texts.length, cached: 0, computed: texts.length, loadMs: 0, computeMs: 0, skipped: null,
    }))
    db.raw.mockResolvedValueOnce({ rows: [
      { id: T, story: T, created_at: '2026-12-05T08:00:00Z', country_code: 'CN', location_name: null },
      { id: 't2', story: T, created_at: '2026-12-05T09:00:00Z', country_code: 'CN', location_name: null },
      { id: S, story: S, created_at: '2026-12-04T10:00:00Z', country_code: 'CN', location_name: null },
      { id: 's2', story: S, created_at: '2026-12-04T10:30:00Z', country_code: null, location_name: null },
      { id: K, story: S, created_at: '2026-12-04T11:00:00Z', country_code: null, location_name: null },
      { id: L, story: S, created_at: '2026-12-04T12:00:00Z', country_code: 'TR', location_name: null },
    ] })
    db.raw.mockResolvedValue({ rowCount: 2 })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-05T20:00:00Z'))
    const r = await jm.joinStoriesByMeaning({ members: stories, source: meaning, live: true, fit: async m => m }).finally(() => vi.useRealTimers())
    expect(r.joined).toBe(2)
    // S's own first report, s2 and L (not read, but from the 36 hours read) go to T; K, unlike the event, stays,
    // filed under itself
    expect(db.raw.mock.calls[1]![1]).toEqual([T, S, [S, 's2', L]])
    expect(db.raw.mock.calls[2]![1]).toEqual([K, S, [K]])
    expect(JSON.parse(undoList[0]!).stories).toEqual({ [S]: [S, 's2', L, K] })
    db.raw.mockReset()
  })

  it('undoes joins: each report back to the story it was in, the newest join first', async () => {
    undoList.length = 0
    const A = 'aaaaaaaa-0000-4000-8000-000000000001', B = 'bbbbbbbb-0000-4000-8000-000000000002', C = 'cccccccc-0000-4000-8000-000000000003'
    undoList.push(JSON.stringify({ at: '2026-12-06T12:00:00Z', stories: { [A]: ['a1', 'b1'], [C]: ['c1'] } }))   // newest: A+B with C
    undoList.push(JSON.stringify({ at: '2026-12-06T11:00:00Z', stories: { [A]: ['a1'], [B]: ['b1'] } }))
    undoList.push(JSON.stringify({ at: '2026-12-05T11:00:00Z', stories: { [A]: ['old'], [C]: ['older'] } }))
    db.raw.mockReset()
    db.raw.mockResolvedValue({ rowCount: 1 })
    ltrim.mockClear()
    expect(await jm.undoMeaningJoins(new Date('2026-12-06T00:00:00Z'))).toBe(4)
    expect(db.raw.mock.calls.map(c => [(c[1] as unknown[])[0], (c[1] as unknown[])[1]])).toEqual([
      [A, ['a1', 'b1']], [C, ['c1']], [A, ['a1']], [B, ['b1']],
    ])
    // the two undone come off the list; the one of Dec 5 stays
    expect(ltrim).toHaveBeenCalledWith(jm.MEANING_UNDO_KEY, 2, -1)
    db.raw.mockReset()
  })

  it('records why it read no meanings', async () => {
    const none = vi.fn(async (texts: string[]) => ({ vectors: texts.map(() => null), distinct: texts.length, cached: 0, computed: 0,
      loadMs: 0, computeMs: 0, skipped: 'no room: the scraper takes 1600 MB of 2400 MB' }))
    const r = await jm.joinStoriesByMeaning({ members, source: none })
    expect(r).toEqual({ proposed: 0, joined: 0, skipped: 'no room: the scraper takes 1600 MB of 2400 MB' })
    expect(JSON.parse((setex.mock.calls.at(-1) as unknown as [string, number, string])[2]).skipped).toMatch(/no room/)
  })
})
