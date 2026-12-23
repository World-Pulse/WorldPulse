/**
 * One story, one event (Dec 13, 2026). Devon, 1:51 PM ET: "a count that combines two unrelated events gives people and
 * AI the wrong number to quote. I'd use that exact pair as a test: two separate pages, two separate counts, and two
 * separate citations." The pair: story f1be31aa, which began with militants taking hostages at Barrick's Reko Diq
 * mine in Pakistan (Dec 4) and by Dec 12 held Colombia's drone attack on its president. fixtures/story-f1be31aa-dec13.json
 * is the story as its page gave it that day (its first 10 and last 40 of 1,024 reports); fixtures/founders-dec13.json
 * the first reports of other stories the founders guard was read on, with later reports of each.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const h = vi.hoisted(() => ({
  raws: [] as Array<{ sql: string; bindings: unknown[] }>,
  rows: [] as Array<Record<string, unknown>>,
  founders: [] as Array<Record<string, unknown>>,
  storyRows: [] as Array<Record<string, unknown>>,
  undo: [] as string[],
  record: null as string | null,
}))

vi.mock('../../lib/redis', () => {
  const chain = { lpush: (_k: string, v: string) => { h.undo.unshift(v); return chain }, ltrim: () => chain, expire: () => chain, exec: async () => [] }
  return {
    redis: {
      get: vi.fn(async () => null), set: vi.fn(async () => 'OK'),
      setex: vi.fn(async (_k: string, _s: number, v: string) => { h.record = v; return 'OK' }),
      multi: vi.fn(() => chain),
      lrange: vi.fn(async () => h.undo),
    },
  }
})
vi.mock('../../lib/postgres', () => ({
  db: Object.assign(
    vi.fn(() => ({ whereIn: () => ({ select: async () => h.rows }) })),
    {
      raw: vi.fn(async (sql: string, bindings: unknown[] = []) => {
        h.raws.push({ sql, bindings })
        if (/information_schema\.columns|pg_indexes/.test(sql)) return { rows: [{ '?column?': 1 }] }
        if (/CROSS JOIN LATERAL/.test(sql)) return { rows: h.founders }
        if (/WITH recent AS/.test(sql)) return { rows: h.storyRows }
        if (/^\s*UPDATE signals SET story_id/.test(sql) || /UPDATE signals SET story_id/.test(sql)) {
          const ids = (bindings.find(b => Array.isArray(b)) as string[] | undefined) ?? []
          return { rowCount: ids.length || 1 }
        }
        return { rows: [] }
      }),
    },
  ),
  pgPool: { query: vi.fn() },
}))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { anchorsOf, fitsStory, planJoin, joinSameEvent, STORY_FOUNDERS } = await import('../correlate')
const { planSplit, splitDriftedStories, undoStorySplits } = await import('../story-split')
const { keepToTarget } = await import('../join-meaning')
const { splitPlaces } = await import('../geo')
import type { SplitMember } from '../story-split'
import type { JoinGroup } from '../correlate'

interface FixtureMember { id: string; title: string; language: string | null; place: string | null; at: string; outlet: string; status: string }
const pair = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'story-f1be31aa-dec13.json'), 'utf8')) as { story: string; members: FixtureMember[] }
const others = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'founders-dec13.json'), 'utf8')) as {
  stories: Record<string, { story: string; founders: Array<{ title: string; language: string | null; place: string | null }>; members: Array<{ title: string; language: string | null; place: string | null }> }>
}

/** The country a place is in, as signals.country_code holds it (one country, or none) */
const countryOf = (place: string | null) => { if (!place) return null; const c = splitPlaces(place).countries; return c.length === 1 ? c[0]! : null }
const asMember = (m: FixtureMember): SplitMember => ({
  id: m.id, title: m.title, category: 'conflict', severity: 'high', source_id: m.outlet, location_name: m.place, lat: null, lng: null,
  published_at: m.at, reliability_score: 0.8, tags: [], language: m.language, country: countryOf(m.place), at: Date.parse(m.at),
})
const anchors = (rows: Array<{ title: string; language: string | null; place: string | null }>) =>
  anchorsOf(rows.map(r => ({ title: r.title, language: r.language, country: countryOf(r.place) })))

const MINE = pair.story
const members = pair.members.map(asMember)
const mine = members.slice(0, STORY_FOUNDERS)
const colombia = members.slice(STORY_FOUNDERS)
const FIRST_COLOMBIAN = colombia[0]!.id
/** A story's page (its first report, as the story page's citation gives it) and its count (its outlets) */
const pageOf = (ms: readonly SplitMember[]) => [...ms].sort((a, b) => a.at - b.at)[0]!.id
const outletsOf = (ms: readonly SplitMember[]) => new Set(ms.map(m => m.source_id))

beforeEach(() => {
  h.raws = []
  h.rows = []
  h.founders = []
  h.storyRows = []
  h.undo = []
  h.record = null
})

describe('the Pakistan mine and the Colombian drone attack: two pages, two counts, two citations', () => {
  it('the story as it was on Dec 13: the mine in its first reports, Colombia in its latest', () => {
    expect(mine.every(m => /Pakistan|Barrick|Reko Diq|Paquistão|باكستان|बलूच|रेको डिक|بلوشستان/.test(m.title))).toBe(true)
    expect(colombia.every(m => !/Pakistan|Barrick|Reko Diq/.test(m.title))).toBe(true)
    expect(colombia.filter(m => /Colombi|Colômbia|Colombie|Espriella|কলম্বিয়া/.test(m.title)).length).toBeGreaterThanOrEqual(35)
  })

  it('splits it in two: the mine keeps its story, its page and its first reports; the Colombian reports become one story of their own', () => {
    const plan = planSplit(MINE, members)!
    expect(plan).not.toBeNull()
    expect(plan.stays).toBe(10)
    expect(plan.moved).toBe(40)
    expect(plan.groups).toHaveLength(1)
    expect(plan.groups[0]!.root).toBe(FIRST_COLOMBIAN)
    expect(new Set(plan.groups[0]!.ids)).toEqual(new Set(colombia.map(m => m.id)))
    // even the Bengali report whose "Colombia's" no place list reads (it came in among the Colombian reports)
    expect(plan.groups[0]!.ids).toContain(colombia.find(m => m.language === 'bn')!.id)
  })

  it('two pages, two counts and two citations: each story its own first report, its own reports and outlets', () => {
    const plan = planSplit(MINE, members)!
    const moved = new Set(plan.groups[0]!.ids)
    const mineAfter = members.filter(m => !moved.has(m.id))
    const colombiaAfter = members.filter(m => moved.has(m.id))
    // two pages: the mine's stays /signals/f1be31aa..., the Colombian story's is its first report
    expect(pageOf(mineAfter)).toBe(MINE)
    expect(pageOf(colombiaAfter)).toBe(FIRST_COLOMBIAN)
    expect(pageOf(colombiaAfter)).not.toBe(pageOf(mineAfter))
    // two counts: no report in both; the mine's outlets are its ten first reports' only
    expect(mineAfter.filter(m => moved.has(m.id))).toHaveLength(0)
    expect(outletsOf(mineAfter)).toEqual(new Set(['thehindu.com', 'ctvnews.ca', 'geo.tv', 'nytimes.com', 'cnnbrasil.com.br', 'scmp.com',
      'nst.com.my', 'skynewsarabia.com', 'haribhoomi.com', 'annahar.com']))
    expect([...outletsOf(colombiaAfter)].filter(o => !outletsOf(mineAfter).has(o)).length).toBeGreaterThan(25)
    // two citations: each story's own line points at its own page with its own count (the API's storyCitation reads both)
    const cite = (ms: readonly SplitMember[]) => `${outletsOf(ms).size} outlets · https://world-pulse.io/signals/${pageOf(ms)}`
    expect(cite(mineAfter)).toBe(`10 outlets · https://world-pulse.io/signals/${MINE}`)
    expect(cite(colombiaAfter)).toMatch(new RegExp(`^\\d+ outlets · https://world-pulse.io/signals/${FIRST_COLOMBIAN}$`))
  })

  it('split once, neither story splits again', () => {
    const plan = planSplit(MINE, members)!
    const moved = new Set(plan.groups[0]!.ids)
    expect(planSplit(MINE, members.filter(m => !moved.has(m.id)))).toBeNull()
    expect(planSplit(FIRST_COLOMBIAN, members.filter(m => moved.has(m.id)))).toBeNull()
  })

  it("a new report of the drone attack doesn't join the mine's story, and joins another report of it in none", () => {
    const mineGroup: JoinGroup = { root: MINE, id: mine[3]!.id, at: mine[0]!.at, whole: true, anchors: anchorsOf(mine) }
    const lone = (m: SplitMember): JoinGroup => ({ root: m.id, id: m.id, at: m.at, whole: false, anchors: anchorsOf([m]) })
    for (const m of colombia.filter(x => x.country === 'CO')) expect(fitsStory(anchorsOf(mine), anchorsOf([m]))).toBe(false)
    const plan = planJoin([mineGroup, lone(colombia[5]!), lone(colombia[8]!)])
    expect(plan.map(p => p.map(g => g.root))).toEqual([[MINE], [colombia[5]!.id, colombia[8]!.id]])
    // a report of the mine still joins it
    expect(planJoin([mineGroup, lone(mine[9]!)]).map(p => p.length)).toEqual([2])
  })

  it('joinSameEvent: the mine and a Colombian report stay apart; two Colombian reports join', async () => {
    const co1 = colombia[5]!
    const co2 = colombia[8]!
    h.rows = [{ id: mine[3]!.id, story_id: MINE }, { id: co1.id, story_id: null }]
    h.founders = [
      ...mine.map(m => ({ story: MINE, id: m.id, title: m.title, language: m.language, country_code: m.country, created_at: new Date(m.at).toISOString() })),
      { story: co1.id, id: co1.id, title: co1.title, language: co1.language, country_code: co1.country, created_at: new Date(co1.at).toISOString() },
    ]
    expect(await joinSameEvent([mine[3]!.id, co1.id])).toBe(0)
    expect(h.raws.some(r => /UPDATE signals SET story_id/.test(r.sql))).toBe(false)

    h.raws = []
    h.rows = [{ id: co1.id, story_id: null }, { id: co2.id, story_id: null }]
    h.founders = [co1, co2].map(m => ({ story: m.id, id: m.id, title: m.title, language: m.language, country_code: m.country, created_at: new Date(m.at).toISOString() }))
    expect(await joinSameEvent([co1.id, co2.id])).toBeGreaterThan(0)
    const update = h.raws.find(r => /UPDATE signals SET story_id/.test(r.sql))!
    expect(update.bindings[0]).toEqual([co1.id, co2.id])
  })

  it("the joins by meaning leave a Colombian story out of the mine's", async () => {
    const coStory = FIRST_COLOMBIAN
    h.founders = [
      ...mine.map(m => ({ story: MINE, id: m.id, title: m.title, language: m.language, country_code: m.country, created_at: new Date(m.at).toISOString() })),
      ...colombia.slice(0, 10).map(m => ({ story: coStory, id: m.id, title: m.title, language: m.language, country_code: m.country, created_at: new Date(m.at).toISOString() })),
    ]
    const kept = await keepToTarget({ target: MINE, stories: [MINE, coStory], score: 0.76, langs: 'en-es' })
    expect(kept.stories).toEqual([MINE])
  })

  it('the pass: reads the stories, moves the Colombian reports under their first, keeps the split to undo and records the run', async () => {
    h.storyRows = members.map(m => ({ story: MINE, id: m.id, title: m.title, category: 'conflict', severity: 'high', source_id: null,
      first_url: `https://${m.source_id}/${m.id}`, location_name: m.location_name, reliability_score: 0.8, tags: [], published_at: new Date(m.at).toISOString(),
      language: m.language, lat: null, lng: null, country_code: m.country, created_at: new Date(m.at).toISOString() }))
    const stats = await splitDriftedStories()
    expect(stats).toMatchObject({ split: 1, moved: 40, groups: 1, capped: false })
    expect(stats.splits).toEqual([{ story: MINE, moved: 40, groups: 1, stays: 10 }])
    const update = h.raws.find(r => /UPDATE signals SET story_id = \?::uuid WHERE story_id = \?::uuid/.test(r.sql))!
    expect(update.bindings.slice(0, 2)).toEqual([FIRST_COLOMBIAN, MINE])
    expect(JSON.parse(h.record!)).toMatchObject({ split: 1, moved: 40 })
    // ...and the undo puts the Colombian reports back where they were
    h.raws = []
    expect(await undoStorySplits(new Date(Date.now() - 60_000), MINE)).toBe(40)
    const back = h.raws.find(r => /UPDATE signals SET story_id = \?::uuid WHERE id = ANY/.test(r.sql))!
    expect(back.bindings).toEqual([MINE, colombia.map(m => m.id).sort((a, b) => members.findIndex(x => x.id === a) - members.findIndex(x => x.id === b)), FIRST_COLOMBIAN])
  })
})

describe("the founders guard on Dec 13's other stories", () => {
  const story = (k: string) => others.stories[k]!
  const fits = (k: string) => story(k).members.map(m => fitsStory(anchors(story(k).founders), anchors([m])))

  it('keeps out the other events they had taken in', () => {
    // another boxing match in the Fury and Joshua fight's story
    expect(fits('fury')).toEqual([false, false])
    // Qatar's LNG tanker attack in the F-16's
    expect(fits('f16')).toEqual([false, false])
    // China's economic work conference in Israel's new government's
    expect(fits('eisenkot')).toEqual([false, false])
  })

  it("lets in the story's own reports from other countries", () => {
    // Lula on his way to the Florida G20 (by "G20"), Australia's Mitchell Marsh leaving the IPL (the Hindi story's
    // "IPL"), the Geminids over Oman (the meteor shower Pakistan's story told of), the 2027 Women's World Cup draw
    expect(fits('g20')).toEqual([true])
    expect(fits('ipl')).toEqual([true])
    expect(fits('meteor')).toEqual([true])
    expect(fits('wwc')).toEqual([true, true])
  })

  it('a report naming no country, or a story whose first reports name none, is let be', () => {
    const none = anchorsOf([{ title: 'Drone attack targets president as four suspects held', language: 'en' }])
    expect(none.countries.size).toBe(0)
    expect(fitsStory(anchorsOf(mine), none)).toBe(true)
    expect(fitsStory(none, anchorsOf(colombia.slice(0, 3)), true)).toBe(true)
  })
})
