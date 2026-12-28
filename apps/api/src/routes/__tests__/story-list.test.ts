/**
 * The home page's "Developing Stories" (plan 12e, Oct 11, 2026): it read event
 * threads, which ranked a death-row case, an F1 sprint and an op-ed marked
 * "critical" at the top with 0 sources each. It now lists the stories most
 * outlets are reporting, from the scraper's story links.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const h = vi.hoisted(() => ({
  sql: '',
  bindings: [] as unknown[],
  rows: [] as Array<Record<string, unknown>>,
  setex: vi.fn(async () => 'OK'),
  get: vi.fn(async () => null as string | null),
  /** statement time limits set for one transaction (lib/long-query.ts) */
  limits: [] as string[],
  /** every query, in order */
  calls: [] as Array<{ sql: string; bindings: unknown[] }>,
}))

vi.mock('../../db/redis', () => ({ redis: { get: h.get, setex: h.setex, set: vi.fn(async () => 'OK'), del: vi.fn(async () => 1) } }))
vi.mock('../../middleware/auth', () => ({
  authenticate: (_req: unknown, _rep: unknown, done: () => void) => done(),
  optionalAuth: (_req: unknown, _rep: unknown, done: () => void) => done(),
}))
vi.mock('../../db/postgres', () => {
  const raw = vi.fn(async (sql: string, bindings: unknown[]) => {
    if (/^SET LOCAL statement_timeout/.test(sql)) { h.limits.push(sql); return { rows: [] } }
    h.sql = sql
    h.bindings = bindings
    h.calls.push({ sql, bindings })
    return { rows: h.rows }
  })
  return {
    db: Object.assign(vi.fn(), {
      schema: { hasColumn: vi.fn(async () => true) },
      raw,
      transaction: vi.fn(async (fn: (trx: { raw: typeof raw }) => unknown) => fn({ raw })),
    }),
  }
})

import { registerStoryRoutes, warmWeeks, warmDays, dayBefore, storyListFreshSeconds, PLACE_LIST_CACHE_TTL } from '../stories'
import {
  rankStories, sameEvent, storyScore, looksLikeEventTemplate, tidyHeadline, textArray, headlineWords,
  type StoryCandidate,
} from '../../lib/story-list'

const NOW = Date.parse('2026-10-11T07:00:00Z')
const hoursAgo = (n: number) => new Date(NOW - n * 3_600_000)

const candidate = (over: Partial<StoryCandidate> & { outlets?: string[] }): StoryCandidate => {
  const { outlets = ['aljazeera.com', 'bbc.co.uk'], ...rest } = over
  return {
    key: 'k1', leadId: 'l1', title: 'A headline long enough to read', category: 'conflict', place: null,
    severity: 'medium', size: 2, urls: outlets.map((o, i) => `https://${o}/story-${i}`),
    firstSeenAt: hoursAgo(5), updatedAt: hoursAgo(0.5), verifiedAt: null,
    ...rest,
  }
}

describe('storyScore', () => {
  it('counts outlets, weighs severity and halves every 6 hours', () => {
    const fresh = storyScore(10, 'medium', hoursAgo(0), NOW)
    expect(storyScore(10, 'medium', hoursAgo(6), NOW)).toBeCloseTo(fresh / 2)
    expect(storyScore(10, 'high', hoursAgo(0), NOW)).toBeGreaterThan(fresh)
    expect(storyScore(20, 'medium', hoursAgo(0), NOW)).toBeGreaterThan(fresh)
  })

  it('lets a serious story fewer outlets have reached beat a widely copied one', () => {
    expect(storyScore(2, 'critical', hoursAgo(0), NOW)).toBeGreaterThan(storyScore(12, 'low', hoursAgo(0), NOW))
  })
})

describe('sameEvent', () => {
  it('finds one event filed as several stories', () => {
    const lead = { title: 'Twelve killed and 300 injured in attack on airport in Saudi capital Riyadh', place: 'Riyadh' }
    expect(sameEvent(lead, { title: 'Houthis Kill 12, Injure 300+ at Riyadh Airport as Trump Weighs Strikes', place: 'Riyadh' })).toBe(true)
    expect(sameEvent(lead, { title: 'At least 12 dead in Riyadh airport attack: Saudi officials', place: 'Riyadh, Saudi Arabia' })).toBe(true)
  })

  it('keeps strikes on two different cities apart', () => {
    expect(sameEvent(
      { title: 'Russian strikes kill 5 in Kharkiv', place: 'Kharkiv, Ukraine' },
      { title: 'Russian strikes kill 12 in Odesa', place: 'Odesa, Ukraine' },
    )).toBe(false)
  })

  it('accepts a headline that names the other story\'s place', () => {
    expect(sameEvent(
      { title: "Pennsylvania mass shooting 'worst seen in 30 years' with children among dead", place: 'Erie' },
      { title: '8 killed, including 2 children, in mass shooting in northern Pennsylvania, officials say', place: 'Pennsylvania' },
    )).toBe(true)
  })

  it('keeps stories that share only a name or two apart', () => {
    expect(sameEvent(
      { title: 'Russian attacks kill 20 in Ukraine after Trump strikes diesel deal with Putin', place: 'Ukraine' },
      { title: 'Trump says Ukraine should get new President as he blames Zelenskyy', place: 'Ukraine' },
    )).toBe(false)
  })

  it('matches word forms ("killed", "kills", "killing")', () => {
    expect([...headlineWords('Killed kills killing')]).toEqual(['kill'])
  })
})

describe('headline helpers', () => {
  it("spots GDELT's event-label titles", () => {
    expect(looksLikeEventTemplate('Disapproval in Riyadh, Ar Riya?, Saudi Arabia')).toBe(true)
    expect(looksLikeEventTemplate('Armed conflict')).toBe(true)
    expect(looksLikeEventTemplate('Protesters in Paris reject pension reform')).toBe(false)
  })

  it('drops a trailing " | Site name"', () => {
    expect(tidyHeadline('Wildlife Park remains closed after man mauled to death in tiger enclosure | LBC'))
      .toBe('Wildlife Park remains closed after man mauled to death in tiger enclosure')
    expect(tidyHeadline('Short | Thing')).toBe('Short | Thing')
  })

  it("drops an outlet's name left before its slogan when it names one of the story's websites (Nov 27, 2026, Bluesky)", () => {
    const hosts = ['aljazeera.com', 'newstodaynet.com', 'bbc.co.uk']
    expect(tidyHeadline('31 killed in Egypt in fuel tanker explosion - News Today | First with the news', hosts))
      .toBe('31 killed in Egypt in fuel tanker explosion')
    expect(tidyHeadline('31 killed in Egypt in fuel tanker explosion - News Today', hosts)).toBe('31 killed in Egypt in fuel tanker explosion')
    // not one of the story's websites, or not a name: it stays
    expect(tidyHeadline('31 killed in Egypt in fuel tanker explosion - News Today', ['bbc.co.uk'])).toBe('31 killed in Egypt in fuel tanker explosion - News Today')
    expect(tidyHeadline('Russian diesel imports beneficial to Americans — Treasury Secretary', ['tass.com'])).toBe('Russian diesel imports beneficial to Americans — Treasury Secretary')
    expect(tidyHeadline('Floods cut off villages in the north - BBC', hosts)).toBe('Floods cut off villages in the north')
  })

  it('reads Postgres arrays in either form', () => {
    expect(textArray(['https://a.com/1', '', 7])).toEqual(['https://a.com/1'])
    expect(textArray('{https://a.com/1,"https://b.com/x,y"}')).toEqual(['https://a.com/1', 'https://b.com/x,y'])
    expect(textArray('{}')).toEqual([])
    expect(textArray(null)).toEqual([])
  })
})

describe('rankStories', () => {
  it('needs two outlets and a real headline', () => {
    const stories = rankStories([
      candidate({ key: 'one-outlet', outlets: ['abc.net.au', 'abc.net.au'] }),
      candidate({ key: 'template', title: 'Disapproval in Riyadh, Saudi Arabia' }),
      candidate({ key: 'ok' }),
    ], 6, NOW)
    expect(stories.map(s => s.id)).toEqual(['ok'])
    expect(stories[0]!.outletCount).toBe(2)
  })

  it('puts widely reported, serious, recent stories first, each event once', () => {
    const stories = rankStories([
      candidate({ key: 'tiger', title: 'Man dies after entering tiger enclosure at UK zoo', outlets: ['a.com', 'b.com', 'c.com'] }),
      candidate({ key: 'riyadh', title: 'Twelve killed and 300 injured in attack on airport in Saudi capital Riyadh', place: 'Riyadh',
        severity: 'high', outlets: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com'] }),
      candidate({ key: 'riyadh-2', title: 'At least 12 dead in Riyadh airport attack: Saudi officials', place: 'Riyadh, Saudi Arabia',
        outlets: ['f.com', 'g.com', 'h.com', 'i.com'] }),
      candidate({ key: 'old', title: 'Yesterday\'s widely reported story about something else', updatedAt: hoursAgo(11),
        outlets: ['a.com', 'b.com', 'c.com', 'd.com'] }),
    ], 6, NOW)
    expect(stories.map(s => s.id)).toEqual(['riyadh', 'tiger', 'old'])
  })

  it('stops at the limit and sends at most 12 outlet names', () => {
    const many = Array.from({ length: 20 }, (_, i) => `outlet${i}.com`)
    const stories = rankStories([
      candidate({ key: 'a', title: 'Floods sweep through northern provinces', outlets: many }),
      candidate({ key: 'b', title: 'Central bank holds interest rates steady' }),
    ], 1, NOW)
    expect(stories).toHaveLength(1)
    expect(stories[0]!.outlets).toHaveLength(12)
    expect(stories[0]!.outletCount).toBe(20)
  })

  it("counts a story's last two days, gives its whole life's count beside them, and needs two outlets in those days (Oct 20, 2026)", () => {
    const urls = (hosts: string[]) => hosts.map(h => `https://${h}/a`)
    const stories = rankStories([
      // a 10-day storyline: six outlets in all, four in its last two days
      candidate({ key: 'houthi', title: 'Death toll from Houthi attack on Yemen training camp rises to 73',
        outlets: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com'], recentUrls: urls(['c.com', 'd.com', 'e.com', 'f.com']) }),
      // five outlets once, only one in its last two days: not listed
      candidate({ key: 'faded', title: 'Ceasefire talks resume in the capital after a week of strikes',
        outlets: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com'], recentUrls: urls(['a.com']) }),
    ], 6, NOW)
    expect(stories.map(s => s.id)).toEqual(['houthi'])
    expect(stories[0]).toMatchObject({ outletCount: 4, outletCountAll: 6, outlets: ['c.com', 'd.com', 'e.com', 'f.com'] })
  })
})

describe("where a story's outlets are from (Nov 8, 2026)", () => {
  it("counts the countries of its outlets and its own country's newsrooms", () => {
    const [s] = rankStories([candidate({ country: 'PL', outlets: ['defence24.com', 'notesfrompoland.com', 'reuters.com', 'aljazeera.com', 'unknown.example'] })], 1, NOW)
    expect(s).toMatchObject({ outletCount: 5, country: 'PL', countries: 3, localOutlets: 2, localNames: ['Defence24', 'Notes from Poland'] })
    const [none] = rankStories([candidate({})], 1, NOW)
    expect(none).toMatchObject({ country: null, countries: 2, localOutlets: 0, localNames: [] })
  })
})

describe('GET /api/v1/stories', () => {
  beforeEach(() => {
    h.get.mockResolvedValue(null)
    h.setex.mockClear()
    h.limits.length = 0
    h.rows = [
      {
        story_key: 's-riyadh', size: 33, first_seen: '2026-10-10T20:00:00Z', newest: new Date(Date.now() - 600_000).toISOString(),
        verified_at: '2026-10-10T21:00:00Z', sev_rank: 4, place: 'Riyadh', category: 'conflict', lead_id: 'sig-1',
        title: 'Twelve killed and 300 injured in attack on airport in Saudi capital Riyadh',
        urls: ['https://www.aljazeera.com/a', 'https://www.bbc.co.uk/b', 'https://apnews.com/c'],
      },
      {
        story_key: 's-template', size: 4, first_seen: '2026-10-10T20:00:00Z', newest: new Date().toISOString(),
        verified_at: null, sev_rank: 3, place: 'Riyadh', category: 'geopolitics', lead_id: 'sig-2',
        title: 'Disapproval in Riyadh, Saudi Arabia', urls: '{https://a.com/1,https://b.com/2}',
      },
    ]
  })

  it('lists stories with outlets, verification and the signal to open', async () => {
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/stories?hours=12&limit=5' })
    expect(res.statusCode).toBe(200)
    const { stories, hours } = res.json().data
    expect(hours).toBe(12)
    expect(stories).toHaveLength(1)
    expect(stories[0]).toMatchObject({
      id: 's-riyadh', leadId: 'sig-1', severity: 'high', size: 33, place: 'Riyadh',
      outlets: ['aljazeera.com', 'bbc.co.uk', 'apnews.com'], outletCount: 3, verifiedAt: '2026-10-10T21:00:00.000Z',
    })
    // the window and the headline test go to Postgres as bindings
    expect(h.bindings[0]).toBeInstanceOf(Date)
    expect(Date.now() - (h.bindings[0] as Date).getTime()).toBeCloseTo(12 * 3_600_000, -4)
    expect(String(h.bindings[1])).toMatch(/^\^\(Public statement\|/)
    expect(h.sql).toMatch(/s\.story_id = a\.story_key/)                  // members of linked stories
    expect(h.sql).toMatch(/s\.story_id IS NULL/)                         // and single signals with several outlets
    expect(h.sql).toMatch(/cardinality\(original_urls\) >= 2/)
    expect(h.sql).toMatch(/LIMIT 600/)
    // the country most of its members are pinned to (Nov 8, 2026)
    expect(h.sql).toMatch(/MODE\(\) WITHIN GROUP \(ORDER BY country_code\) FILTER \(WHERE country_code ~ '\^\[A-Z\]\{2\}\$'\) AS country/)
    // outlets of each story's last two days (lib/story-window.ts) beside all of its links
    expect(h.sql).toMatch(/FILTER \(WHERE m\.created_at >= f\.newest - INTERVAL '48 hours'\) AS recent_urls/)
    // its own time limit (over a day of reports it passed the pool's 5 seconds, Oct 15, 2026)
    expect(h.limits.map(s => s.split(';')[0])).toEqual(["SET LOCAL statement_timeout = '60s'"])
    // kept 10 minutes, then served for up to 6 hours more while one process remakes it
    expect(h.setex).toHaveBeenCalledWith('stories:list:v2:12:5', 600 + 6 * 3_600, expect.any(String))
    const kept = JSON.parse(String((h.setex.mock.calls[0] as unknown[])[2]))
    expect(typeof kept.at).toBe('number')
    expect(kept.value.data.stories[0].id).toBe('s-riyadh')
  })

  it('answers from what is kept when it can', async () => {
    h.sql = ''
    h.get.mockResolvedValueOnce(JSON.stringify({ at: Date.now(), value: { success: true, data: { stories: [], hours: 12 } } }))
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/stories' })
    expect(res.json()).toEqual({ success: true, data: { stories: [], hours: 12 } })
    expect(h.sql).toBe('')
  })

  it("lists one country's stories, kept apart from the others (plan 14, Oct 20, 2026)", async () => {
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/stories?hours=72&limit=8&country=sa' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toMatchObject({ hours: 72, country: 'SA' })
    // the code is bound once, in a "pick" row the list and its in-country count both read (Dec 24, 2026: a story joins a country's
    // list with two of its reports placed there, or as its own country's), so the bindings keep their order
    expect(h.sql).toMatch(/WITH pick AS \(SELECT \?::bpchar AS code\)/)
    expect(h.sql).toMatch(/WHERE country_code = \(SELECT code FROM pick\) AND created_at >= \?/)
    expect(h.bindings[0]).toBe('SA')
    expect(h.bindings[1]).toBeInstanceOf(Date)
    expect(h.setex).toHaveBeenCalledWith('stories:list:v2:SA:72:8', expect.any(Number), expect.any(String))
  })

  it('refuses a country that is not a two-letter code', async () => {
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    expect((await app.inject({ method: 'GET', url: '/api/v1/stories?country=SAU' })).statusCode).toBe(400)
  })

  it('refuses a window over 72 hours', async () => {
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/stories?hours=100' })
    expect(res.statusCode).toBe(400)
  })
})

/** world-pulse.io/sitemap.xml lists one page per verified story (plan G2, Oct 11, 2026) */
describe('GET /api/v1/stories/sitemap', () => {
  beforeEach(() => {
    h.get.mockResolvedValue(null)
    h.setex.mockClear()
  })

  it('lists one page per verified story of the last 7 days, newest first', async () => {
    h.rows = [
      { id: '0b2c3d4e-0000-4000-8000-000000000001', title: 'Flood hits city', published: '2026-10-11T16:00:00Z', updated: '2026-10-11T18:00:00Z' },
      { id: 'not-a-uuid', updated: '2026-10-11T17:00:00Z' },
      { id: '0b2c3d4e-0000-4000-8000-000000000002', updated: 'garbage' },
    ]
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/stories/sitemap' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toMatchObject({
      days: 7,
      stories: [{ id: '0b2c3d4e-0000-4000-8000-000000000001', title: 'Flood hits city', publishedAt: '2026-10-11T16:00:00.000Z', updatedAt: '2026-10-11T18:00:00.000Z' }],
    })
    expect(h.sql).toMatch(/s\.status = 'verified'/)
    expect(h.sql).toMatch(/SELECT COALESCE\(s\.story_id, s\.id\) AS key/)          // one page per story
    expect(h.sql).toMatch(/DISTINCT ON \(k\.key\)/)
    // at its canonical page: its first verified report with a real headline, as /stories/outlets names it (Nov 8, 2026)
    expect(h.sql).toMatch(/JOIN signals c ON \(c\.story_id = k\.key OR c\.id = k\.key\) AND c\.status = 'verified'/)
    expect(h.sql).toMatch(/ORDER BY k\.key, \(c\.title ~ \?\) ASC, c\.created_at ASC, c\.id ASC/)
    expect(h.sql).not.toMatch(/reliability_score/)
    expect(Date.now() - (h.bindings[0] as Date).getTime()).toBeCloseTo(7 * 86_400_000, -4)
    expect(String(h.bindings[1])).toMatch(/^\^\(Public statement\|/)             // real headlines first
    expect(h.bindings[2]).toBe(5_000)
    expect(h.setex).toHaveBeenCalledWith('stories:sitemap:v3', 1_800 + 86_400, expect.any(String))
  })
})

/** "WorldPulse Week" (plan G11 slice 1, Oct 20, 2026) */
describe('GET /api/v1/stories/week', () => {
  beforeEach(() => {
    h.get.mockResolvedValue(null)
    h.setex.mockClear()
    h.calls.length = 0
    h.rows = [{
      story_key: 's-riyadh', size: 33, first_seen: '2026-10-13T20:00:00Z', newest: '2026-10-14T20:00:00Z',
      verified_at: '2026-10-13T21:00:00Z', sev_rank: 4, place: 'Riyadh', category: 'conflict', lead_id: 'sig-1',
      title: 'Twelve killed and 300 injured in attack on airport in Saudi capital Riyadh',
      urls: ['https://www.aljazeera.com/a', 'https://www.bbc.co.uk/b', 'https://apnews.com/c'],
      // (the same rows answer the countries query)
      code: 'SA', stories: 3,
    }]
  })

  it("lists a finished week's top stories by outlets, and its busiest countries", async () => {
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    // nothing kept: answered at once while the week is made in the background (it took 42 s live)
    const first = await app.inject({ method: 'GET', url: '/api/v1/stories/week?week=2026-W42' })
    expect(first.statusCode).toBe(503)
    expect(first.headers['retry-after']).toBe('120')
    for (let i = 0; i < 20 && h.setex.mock.calls.length === 0; i++) await new Promise(r => setTimeout(r, 0))
    // a finished week is kept a day, then served for 30 days while it is remade
    expect(h.setex).toHaveBeenCalledWith('stories:week:v2:2026-W42', 24 * 3_600 + 30 * 86_400, expect.any(String))
    const kept = (h.setex.mock.calls[0] as unknown as [string, number, string])[2]
    h.get.mockResolvedValue(kept)
    const res = await app.inject({ method: 'GET', url: '/api/v1/stories/week?week=2026-W42' })
    expect(res.statusCode).toBe(200)
    const d = res.json().data
    expect(d).toMatchObject({ week: '2026-W42', start: '2026-10-12T00:00:00.000Z', end: '2026-10-19T00:00:00.000Z', underWay: false, people: null })
    expect(d.stories).toHaveLength(1)
    expect(d.stories[0]).toMatchObject({ id: 's-riyadh', outletCount: 3 })
    // its line to cite and its finding in words (Dec 13, 2026; lib/week-citation.ts): made when served, never kept
    expect(d.citation).toMatchObject({ source: 'WorldPulse', url: 'https://world-pulse.io/week/2026-W42' })
    expect(d.citation.text).toBe('WorldPulse, "WorldPulse Week 2026-W42" (Oct 12–18, 2026), https://world-pulse.io/week/2026-W42.')
    expect(d.finding).toContain('WorldPulse (world-pulse.io)')
    expect(d.finding).toContain('in week 2026-W42 (Oct 12–18, 2026)')
    expect(kept).not.toContain('"citation"')
    expect(kept).not.toContain('"finding"')
    // with the week before's count for the same country (Dec 1, 2026: Benchmarks; the stand-in database answers
    // every query with the same rows, so the week before has the same 3)
    expect(d.countries).toEqual([{ code: 'SA', name: expect.any(String), stories: 3, before: 3 }])
    // no total row from the stand-in database: no comparison rather than a wrong one
    expect(d.compare).toBeNull()
    const storySql = h.calls.find(c => /JOIN active a/.test(c.sql))!
    expect(storySql.sql).toMatch(/win AS \(SELECT \?::timestamptz AS lo, \?::timestamptz AS hi\)/) // the week only
    expect(storySql.sql).toMatch(/AND s\.created_at >= \(SELECT lo FROM win\) AND s\.created_at < \(SELECT hi FROM win\)/) // and only its own reports counted
    expect(storySql.sql).toMatch(/ORDER BY count\(\*\) DESC/)                     // the biggest stories, not the newest
    expect(storySql.sql).toMatch(/FILTER \(WHERE TRUE\) AS recent_urls/)              // a week counts all of its own reports
    expect((storySql.bindings[0] as Date).toISOString()).toBe('2026-10-12T00:00:00.000Z')
    expect((storySql.bindings[1] as Date).toISOString()).toBe('2026-10-19T00:00:00.000Z')
    expect(h.calls.some(c => /count\(DISTINCT COALESCE\(story_id, id\)\)/.test(c.sql) && /status = 'verified'/.test(c.sql))).toBe(true)
  })

  it('sets a finished week against the whole week before (Dec 1, 2026: Benchmarks)', async () => {
    h.get.mockImplementation(async () => null)
    const { weekDigest } = await import('../stories')
    h.calls.length = 0
    await weekDigest({ year: 2026, week: 42 }, false)
    const counts = h.calls.filter(c => /GROUPING SETS \(\(country_code\), \(\)\)/.test(c.sql))
    expect(counts).toHaveLength(2)
    const [week, before] = counts
    expect(week.bindings.map(b => (b as Date).toISOString())).toEqual(['2026-10-12T00:00:00.000Z', '2026-10-19T00:00:00.000Z'])
    // the week before, Monday to Monday, whatever was verified since
    expect(before.bindings.map(b => (b as Date).toISOString())).toEqual(['2026-10-05T00:00:00.000Z', '2026-10-12T00:00:00.000Z'])
    expect(before.sql).not.toMatch(/verified_at/)
  })

  it('sets the week under way against the week before by the same point, verified by then (Dec 1, 2026)', async () => {
    h.rows = [...h.rows, { code: null, whole: 1, stories: 120 }, { code: 'UA', whole: 0, stories: 40 }]
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/stories/week' })
    const d = res.json().data
    // (the stand-in database answers both weeks with the same rows)
    expect(d.compare).toMatchObject({ samePoint: true, stories: 120, before: 120 })
    expect(d.compare.week).toMatch(/^\d{4}-W\d{2}$/)
    expect(d.countries.map((c: { code: string }) => c.code)).toEqual(['UA', 'SA']) // most stories first
    expect(d.countries[0]).toMatchObject({ code: 'UA', stories: 40, before: 40 })
    const counts = h.calls.filter(c => /GROUPING SETS \(\(country_code\), \(\)\)/.test(c.sql))
    expect(counts).toHaveLength(2)
    const [week, before] = counts
    expect(week.sql).not.toMatch(/verified_at/)
    expect(before.sql).toMatch(/COALESCE\(verified_at, created_at\) < \?/)
    const days7 = 7 * 86_400_000
    expect((before.bindings[0] as Date).getTime()).toBe((week.bindings[0] as Date).getTime() - days7)
    expect((before.bindings[1] as Date).getTime()).toBe((week.bindings[1] as Date).getTime() - days7)
    expect(before.bindings[2]).toEqual(before.bindings[1])
  })

  it('shows the week without the comparison when the week before cannot be counted', async () => {
    h.rows = [...h.rows, { code: null, whole: 1, stories: 120 }]
    const { weekDigest } = await import('../stories')
    const real = h.rows
    let failed = 0
    const db = (await import('../../db/postgres')).db as unknown as {
      transaction: { getMockImplementation: () => unknown; mockImplementation: (f: unknown) => void }
    }
    const usual = db.transaction.getMockImplementation()
    db.transaction.mockImplementation(async (fn: (trx: { raw: (sql: string, b: unknown[]) => Promise<unknown> }) => unknown) => fn({
      raw: async (sql: string, bindings: unknown[]) => {
        if (/^SET LOCAL/.test(sql)) return { rows: [] }
        h.calls.push({ sql, bindings })
        // the week before's count runs out of time
        if (/COALESCE\(verified_at, created_at\)/.test(sql)) { failed++; throw new Error('canceling statement due to statement timeout') }
        return { rows: real }
      },
    }))
    try {
      const d = await weekDigest({ year: 2026, week: 49 }, true)
      expect(failed).toBe(1)
      expect(d.compare).toBeNull()
      expect(d.countries[0]).not.toHaveProperty('before')
      expect(d.countries[0]).toMatchObject({ code: 'SA', stories: 3 })
    } finally {
      db.transaction.mockImplementation(usual)
    }
  })

  it('makes the week under way while the caller waits, kept apart from the finished week it becomes', async () => {
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/stories/week' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data.underWay).toBe(true)
    expect(h.setex).toHaveBeenCalledWith(expect.stringMatching(/^stories:week:v2:\d{4}-W\d{2}:so-far$/), 900 + 24 * 3_600, expect.any(String))
  })

  it('refuses a week name that is not an ISO week, and a week not begun', async () => {
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    expect((await app.inject({ method: 'GET', url: '/api/v1/stories/week?week=2026-43' })).statusCode).toBe(400)
    expect((await app.inject({ method: 'GET', url: '/api/v1/stories/week?week=2099-W10' })).statusCode).toBe(404)
  })
})

/** One finished day's top stories (Nov 10, 2026: the AI tools' "day") */
describe('GET /api/v1/stories/day', () => {
  const day = dayBefore(new Date(), 3)
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString()
  beforeEach(() => {
    h.get.mockReset()
    h.get.mockResolvedValue(null)
    h.setex.mockClear()
    h.calls.length = 0
    h.rows = [{
      story_key: 's-riyadh', size: 33, first_seen: `${day}T08:00:00Z`, newest: `${day}T20:00:00Z`,
      verified_at: `${day}T09:00:00Z`, sev_rank: 4, place: 'Riyadh', category: 'conflict', lead_id: 'sig-1',
      title: 'Twelve killed and 300 injured in attack on airport in Saudi capital Riyadh',
      urls: ['https://www.aljazeera.com/a', 'https://www.bbc.co.uk/b', 'https://apnews.com/c'],
    }]
  })

  it("makes a finished day in the background, then lists that day's top stories by outlets", async () => {
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    // nothing kept: answered at once while the day is made in the background
    const first = await app.inject({ method: 'GET', url: `/api/v1/stories/day?date=${day}` })
    expect(first.statusCode).toBe(503)
    expect(first.headers['retry-after']).toBe('30')
    for (let i = 0; i < 20 && h.setex.mock.calls.length === 0; i++) await new Promise(r => setTimeout(r, 0))
    // a finished day is kept a day, then served for 30 days while it is remade
    expect(h.setex).toHaveBeenCalledWith(`stories:day:v1:${day}`, 24 * 3_600 + 30 * 86_400, expect.any(String))
    const kept = (h.setex.mock.calls[0] as unknown as [string, number, string])[2]
    h.get.mockResolvedValue(kept)
    const res = await app.inject({ method: 'GET', url: `/api/v1/stories/day?date=${day}` })
    expect(res.statusCode).toBe(200)
    const d = res.json().data
    expect(d).toMatchObject({ date: day, start: `${day}T00:00:00.000Z`, end: next })
    expect(d.stories).toHaveLength(1)
    expect(d.stories[0]).toMatchObject({ id: 's-riyadh', leadId: 'sig-1', outletCount: 3, verifiedAt: `${day}T09:00:00.000Z` })
    // the day only, and only its own reports counted, as a finished week counts them
    const storySql = h.calls.find(c => /JOIN active a/.test(c.sql))!
    expect(storySql.sql).toMatch(/win AS \(SELECT \?::timestamptz AS lo, \?::timestamptz AS hi\)/)
    expect(storySql.sql).toMatch(/FILTER \(WHERE TRUE\) AS recent_urls/)
    expect((storySql.bindings[0] as Date).toISOString()).toBe(`${day}T00:00:00.000Z`)
    expect((storySql.bindings[1] as Date).toISOString()).toBe(next)
  })

  it('is yesterday without a date', async () => {
    h.get.mockResolvedValue(JSON.stringify({ at: Date.now(), value: { success: true, data: { date: 'kept', stories: [] } } }))
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/stories/day' })
    expect(res.statusCode).toBe(200)
    expect(h.get).toHaveBeenCalledWith(`stories:day:v1:${dayBefore(new Date(), 1)}`)
    expect(h.calls).toHaveLength(0)
  })

  it('refuses a day not over yet, a date that is not a day, and a day past the last 30', async () => {
    const app = Fastify({ logger: false })
    await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
    const status = async (q: string) => (await app.inject({ method: 'GET', url: `/api/v1/stories/day?date=${q}` })).statusCode
    expect(await status(dayBefore(new Date(), 0))).toBe(400)   // today (UTC)
    expect(await status('2099-01-01')).toBe(400)
    expect(await status('2026-02-30')).toBe(400)
    expect(await status('yesterday')).toBe(400)
    expect(await status(dayBefore(new Date(), 31))).toBe(404)
    expect(await status(dayBefore(new Date(), 30))).toBe(503)  // the oldest day kept: made in the background
  })
})

describe('warmDays (the last 7 finished days made ahead of callers)', () => {
  beforeEach(() => {
    h.get.mockReset()
    h.setex.mockClear()
  })

  it('makes the last 7 finished days, one at a time, when nothing is kept, and none while they are fresh', async () => {
    h.get.mockResolvedValue(null)
    const now = new Date('2026-11-10T12:00:00Z')
    const made = await warmDays(now)
    expect(made).toEqual(['2026-11-09', '2026-11-08', '2026-11-07', '2026-11-06', '2026-11-05', '2026-11-04', '2026-11-03'])
    expect(h.setex.mock.calls.map(c => (c as unknown as [string])[0])).toEqual(made.map(d => `stories:day:v1:${d}`))
    // kept an hour ago: fresh for a day, so nothing is made
    h.get.mockResolvedValue(JSON.stringify({ at: Date.now() - 3_600_000, value: {} }))
    h.setex.mockClear()
    expect(await warmDays(now)).toEqual([])
    expect(h.setex).not.toHaveBeenCalled()
  })
})

describe('warmWeeks (WorldPulse Week made ahead of visitors)', () => {
  beforeEach(() => {
    h.setex.mockClear()
    h.calls.length = 0
    h.rows = []
  })

  it('makes the week under way and the last 4 finished weeks, one at a time, when nothing is kept', async () => {
    h.get.mockResolvedValue(null)
    const made = await warmWeeks(new Date('2026-10-20T15:00:00Z'))
    expect(made).toEqual(['2026-W43', '2026-W42', '2026-W41', '2026-W40', '2026-W39'])
    // (the week under way also keeps the entity directory it reads)
    expect(h.setex.mock.calls.map(c => (c as unknown as [string])[0]).filter(k => k.startsWith('stories:week:'))).toEqual([
      'stories:week:v2:2026-W43:so-far', 'stories:week:v2:2026-W42', 'stories:week:v2:2026-W41', 'stories:week:v2:2026-W40', 'stories:week:v2:2026-W39',
    ])
  })

  it('makes nothing while every week is fresh, and a finished week again once a day has passed', async () => {
    const fresh = JSON.stringify({ at: Date.now() - 60_000, value: { success: true, data: {} } })
    const dayOld = JSON.stringify({ at: Date.now() - 25 * 3_600_000, value: { success: true, data: {} } })
    h.get.mockImplementation(async (k: string) => (k === 'stories:week:v2:2026-W41' ? dayOld : fresh))
    expect(await warmWeeks(new Date('2026-10-20T15:00:00Z'))).toEqual(['2026-W41'])
    h.get.mockImplementation(async () => fresh)
    expect(await warmWeeks(new Date('2026-10-20T15:00:00Z'))).toEqual([])
  })
})

describe('rankStories without fading (a finished week)', () => {
  it("ranks by outlets and severity only: an early story with more outlets stays ahead", () => {
    const early = candidate({ key: 'early', leadId: 'e', title: 'Earthquake strikes the northern coast of Japan', updatedAt: hoursAgo(120), outlets: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com'] })
    const late = candidate({ key: 'late', leadId: 'l', title: 'Kenyan parliament passes the new national budget', updatedAt: hoursAgo(1), outlets: ['f.com', 'g.com'] })
    expect(rankStories([late, early], 2, NOW).map(s => s.id)).toEqual(['late', 'early'])            // fading: the late one first
    expect(rankStories([late, early], 2, NOW, { decay: false }).map(s => s.id)).toEqual(['early', 'late'])
  })

  // Dec 2, 2026: the week counted at most 30 outlets too, so the big stories tied and the most recently updated led
  it('counts every outlet: a story more outlets reported ranks above one updated later', () => {
    const hosts = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag}${i}.com`)
    const wide = candidate({ key: 'wide', leadId: 'w', title: 'Chip maker shares fall after export rules', updatedAt: hoursAgo(90), outlets: hosts(296, 'w') })
    const fresh = candidate({ key: 'fresh', leadId: 'f', title: 'Airstrikes on villages kill more than seventy', updatedAt: hoursAgo(1), outlets: hosts(34, 'f') })
    const week = rankStories([fresh, wide], 2, NOW, { decay: false })
    expect(week.map(s => s.id)).toEqual(['wide', 'fresh'])
    expect(week.map(s => s.outletCount)).toEqual([296, 34])
    // the home page's fading list keeps its cap: there the newest of the big stories leads
    const bigOlder = candidate({ ...wide, key: 'big-older', updatedAt: hoursAgo(0.5) })
    const bigNewer = candidate({ ...fresh, key: 'big-newer', updatedAt: hoursAgo(0.2) })
    expect(rankStories([bigOlder, bigNewer], 2, NOW).map(s => s.id)).toEqual(['big-newer', 'big-older'])
  })

  it('still weighs how serious a story is', () => {
    const hosts = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag}${i}.com`)
    const critical = candidate({ key: 'crit', leadId: 'c', title: 'Flood leaves thousands homeless in the delta', severity: 'critical', outlets: hosts(40, 'c') })
    const high = candidate({ key: 'high', leadId: 'h', title: 'Parliament votes on the new budget tonight', severity: 'high', outlets: hosts(60, 'h') })
    // sqrt(40) x 3 = 19.0 against sqrt(60) x 2 = 15.5
    expect(rankStories([high, critical], 2, NOW, { decay: false }).map(s => s.id)).toEqual(['crit', 'high'])
  })
})

describe('how long a story list is reused (Dec 19, 2026)', () => {
  it('keeps a country\'s, region\'s or topic\'s list 30 minutes and the front page\'s 10', () => {
    expect(PLACE_LIST_CACHE_TTL).toBe(1_800)
    expect(storyListFreshSeconds('NG')).toBe(1_800)
    expect(storyListFreshSeconds(undefined, 'africa')).toBe(1_800)
    expect(storyListFreshSeconds('SD', undefined, 'conflict')).toBe(1_800)
    expect(storyListFreshSeconds(undefined, undefined, 'health')).toBe(1_800)
    expect(storyListFreshSeconds()).toBe(600)
  })
})
