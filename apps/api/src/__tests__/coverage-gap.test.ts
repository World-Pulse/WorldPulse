/**
 * The coverage gap, GET /api/v1/coverage-gap (Devon, Oct 21, 2026, 10:02 PM:
 * "Let's get after it"): UNHCR's displaced people for each crisis against the
 * news outlets WorldPulse placed in the country, the most people for the
 * fewest outlets first.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const h = vi.hoisted(() => ({
  hostRows: [] as Array<Record<string, unknown>>,
  storyRows: [] as Array<Record<string, unknown>>,
  sql: [] as string[],
  bindings: [] as unknown[][],
  kept: new Map<string, string>(),
  ttl: new Map<string, number>(),
  locks: new Set<string>(),
}))

vi.mock('../db/redis', () => ({
  redis: {
    get: vi.fn(async (k: string) => h.kept.get(k) ?? null),
    setex: vi.fn(async (k: string, ttl: number, v: string) => { h.kept.set(k, v); h.ttl.set(k, ttl); return 'OK' }),
    // SET … NX: only when the key isn't held (the remake locks, and the older weeks' turn)
    set: vi.fn(async (k: string, _v: string, ...args: unknown[]) => {
      if (args.includes('NX') && h.locks.has(k)) return null
      h.locks.add(k)
      return 'OK'
    }),
    del: vi.fn(async (k: string) => { h.locks.delete(k); return 1 }),
  },
}))
vi.mock('../db/postgres', () => {
  const raw = vi.fn(async (sql: string, bindings: unknown[]) => {
    h.sql.push(sql)
    h.bindings.push(bindings)
    return { rows: sql.includes('row_number()') ? h.storyRows : h.hostRows }
  })
  return { db: Object.assign(vi.fn(), { raw }) }
})
vi.mock('../lib/long-query', async () => {
  const { db } = await import('../db/postgres')
  return { longQuery: vi.fn(async (_s: number, run: (trx: unknown) => Promise<unknown>) => run({ raw: db.raw })) }
})

const gap = await import('../lib/coverage-gap')
const { registerCoverageGapRoutes } = await import('../routes/coverage-gap')
const { EVENT_TEMPLATE_SQL } = await import('../lib/story-list')
const { isoWeekOf, previousWeek, weekName } = await import('../lib/week')
const { redis } = await import('../db/redis')
const { UNHCR_DISPLACED } = await import('../lib/unhcr-displaced')
const { coverageGapCitation, gapDays, GAP_CREDIT } = await import('../lib/coverage-gap-citation')
const { coverageGapFinding } = await import('../lib/coverage-gap-finding')

const displaced = (code: string) => UNHCR_DISPLACED[code]![0] + UNHCR_DISPLACED[code]![1]
/** knex's placeholders: a ? not written \? */
const placeholders = (sql: string) => (sql.match(/(?<!\\)\?/g) ?? []).length

const ten = (prefix: string, n: number, articles: number) =>
  Array.from({ length: n }, (_, i) => ({ code: prefix, host: `${prefix.toLowerCase()}-outlet-${i}.com`, articles }))

function rowsForAWeek() {
  h.hostRows = [
    { code: 'SD', host: 'dabangasudan.org', articles: 12 },
    { code: 'SD', host: 'sudanspost.com', articles: 4 },
    { code: 'SD', host: 'www.aljazeera.com', articles: 3 },
    { code: 'SD', host: 'aljazeera.com', articles: 2 },
    // data feeds and press offices: not outlets
    { code: 'SD', host: 'earthquake.usgs.gov', articles: 9 },
    { code: 'SD', host: 'reliefweb.int', articles: 3 },
    { code: 'SD', host: 'www.icrc.org', articles: 2 },
    { code: 'SD', host: null, articles: 5 },
    { code: 'CF', host: 'oubanguimedias.com', articles: 2 },
    { code: 'US', host: 'cnn.com', articles: 50 },
    { code: 'US', host: 'nytimes.com', articles: 40 },
    { code: 'US', host: 'foxnews.com', articles: 30 },
    { code: 'US', host: 'npr.org', articles: 20 },
    { code: 'US', host: 'apnews.com', articles: 10 },
    { code: 'US', host: 'reuters.com', articles: 5 },
    ...ten('UA', 7, 10),
    // not a country code
    { code: 'u1', host: 'example.com', articles: 4 },
  ]
  h.storyRows = [
    { code: 'SD', lead_id: 'a1', title: 'Drone strike kills 40 at El Fasher market | Radio Dabanga', sites: 3, verified: true },
    { code: 'SD', lead_id: 'a2', title: 'Aid convoy reaches Tawila camp after weeks of delays', sites: 2, verified: true },
    { code: 'SD', lead_id: 'a3', title: 'Cholera cases rise in North Darfur camps', sites: 1, verified: false },
    { code: 'SD', lead_id: 'a4', title: 'A fourth story the page has no room for', sites: 1, verified: false },
    { code: 'CF', lead_id: 'b1', title: 'Armed group attacks village near Bangui', sites: 1, verified: false },
  ]
}

const W = { window: 'week' as const, week: '2026-W42', start: new Date('2026-10-12T00:00:00Z'), end: new Date('2026-10-19T00:00:00Z') }

beforeEach(() => {
  h.hostRows = []; h.storyRows = []; h.sql = []; h.bindings = []; h.kept.clear(); h.ttl.clear(); h.locks.clear()
})

describe('what counts as a news outlet', () => {
  it('news websites count; data feeds and official press offices don\'t', () => {
    for (const site of ['dabangasudan.org', 'radiookapi.net', 'news.un.org', 'aljazeera.com']) expect(gap.isOutlet(site)).toBe(true)
    for (const site of ['earthquake.usgs.gov', 'firms.modaps.eosdis.nasa.gov', 'reliefweb.int', 'gdacs.org', 'press.un.org', 'icrc.org', 'gov.uk', 'acleddata.com', '', 'localhost', null]) {
      expect(gap.isOutlet(site)).toBe(false)
    }
  })
})

describe('the crises', () => {
  it('are the countries with at least a million people displaced, inside or abroad, largest first', () => {
    const crises = gap.crisisCountries()
    expect(crises.length).toBeGreaterThan(10)
    expect(crises[0]!.code).toBe('SD')
    for (const c of crises) expect(c.displaced).toBeGreaterThanOrEqual(gap.MIN_DISPLACED)
    for (let i = 1; i < crises.length; i++) expect(crises[i - 1]!.displaced).toBeGreaterThanOrEqual(crises[i]!.displaced)
    expect(crises.map(c => c.code)).toContain('CF')
    // UNHCR's figures leave out the refugees UNRWA serves
    expect(crises.map(c => c.code)).not.toContain('PS')
  })

  it('a headline names a crisis country by its name, spellings, capital or places, at the start of a word', () => {
    expect(gap.namesCountry('SY', 'Syrian authorities arrest main suspect in Baniyas killings')).toBe(true)
    expect(gap.namesCountry('SY', 'Palestinian Activist Mahmoud Khalil Appeals to the Supreme Court')).toBe(false)
    expect(gap.namesCountry('IQ', 'Iraqi forces close a border crossing')).toBe(true)
    expect(gap.namesCountry('YE', 'Houthis attack presidential palace in Aden')).toBe(true)
    expect(gap.namesCountry('YE', 'Twenty years after bin Laden')).toBe(false)
    expect(gap.namesCountry('ET', 'En Éthiopie, la guerre reprend au Tigré')).toBe(true)
    expect(gap.namesCountry('CD', 'M23 advances toward Uvira')).toBe(true)
    expect(gap.namesCountry('AF', "CNN's Christiane Amanpour Announces Exit From Network After 43 Years")).toBe(false)
    // a country without its own list: its name's stem
    expect(gap.namesCountry('FR', 'French unions strike')).toBe(false)
    expect(gap.namesCountry('FR', 'France votes')).toBe(true)
  })

  it('full names where the country list abbreviates', () => {
    expect(gap.countryName('CF')).toBe('Central African Republic')
    expect(gap.countryName('SD')).toBe('Sudan')
  })
})

describe('buildCoverageGap', () => {
  it('counts each crisis\'s outlets and articles, leaving out data feeds, and ranks by people displaced per outlet', () => {
    rowsForAWeek()
    const d = gap.buildCoverageGap(h.hostRows as never, h.storyRows as never, W, new Date('2026-10-19T01:00:00Z'))
    const sd = d.crises.find(c => c.code === 'SD')!
    expect(sd).toMatchObject({ name: 'Sudan', outlets: 3, articles: 21, displaced: displaced('SD'), peoplePerOutlet: Math.round(displaced('SD') / 3) })
    // where they're based (the outlet directory): Radio Dabanga in Sudan; Sudans Post (South Sudan) and Al Jazeera (Qatar) abroad
    expect(sd).toMatchObject({ outletsHome: 1, outletsAbroad: 2 })
    expect(sd.sites).toEqual([{ site: 'dabangasudan.org', articles: 12 }, { site: 'aljazeera.com', articles: 5 }, { site: 'sudanspost.com', articles: 4 }])
    // three of its stories, the headline without the outlet's name; those naming the country's places first
    expect(sd.stories).toEqual([
      { id: 'a1', title: 'Drone strike kills 40 at El Fasher market', outlets: 3, verified: true },
      { id: 'a3', title: 'Cholera cases rise in North Darfur camps', outlets: 1, verified: false },
      { id: 'a2', title: 'Aid convoy reaches Tawila camp after weeks of delays', outlets: 2, verified: true },
    ])
    const cf = d.crises.find(c => c.code === 'CF')!
    expect(cf).toMatchObject({ name: 'Central African Republic', outlets: 1, articles: 2, peoplePerOutlet: displaced('CF') })

    // the crises no outlet covered first, the most people first; then the most people for the fewest outlets
    const uncovered = d.crises.filter(c => c.outlets === 0)
    const covered = d.crises.filter(c => c.outlets > 0)
    expect(d.crises).toEqual([...uncovered, ...covered])
    for (let i = 1; i < uncovered.length; i++) expect(uncovered[i - 1]!.displaced).toBeGreaterThanOrEqual(uncovered[i]!.displaced)
    for (let i = 1; i < covered.length; i++) expect(covered[i - 1]!.peoplePerOutlet).toBeGreaterThanOrEqual(covered[i]!.peoplePerOutlet)
    // Sudan 12.9 million for 3 outlets, Ukraine 9.0 million for 7, the Central African Republic 1.2 million for 1
    expect(covered.map(c => c.code)).toEqual(['SD', 'UA', 'CF'])
    expect(d.crises.map(c => c.rank)).toEqual(d.crises.map((_, i) => i + 1))
    expect(uncovered[0]).toMatchObject({ code: 'SY', articles: 0, peoplePerOutlet: displaced('SY'), sites: [], stories: [] })
    expect(d.crises[0]!.code).toBe('SY')
    const ua = d.crises.find(c => c.code === 'UA')!
    // websites the directory doesn't know are neither at home nor abroad
    expect(ua).toMatchObject({ outlets: 7, articles: 70, outletsHome: 0, outletsAbroad: 0 })
  })

  it('the most covered countries for comparison, and the share of the week\'s articles the crises got', () => {
    rowsForAWeek()
    const d = gap.buildCoverageGap(h.hostRows as never, h.storyRows as never, W)
    expect(d.mostCovered.map(c => [c.code, c.outlets])).toEqual([['UA', 7], ['US', 6], ['SD', 3], ['CF', 1]])
    expect(d.mostCovered[1]).toEqual({ code: 'US', name: 'United States', outlets: 6, articles: 155 })
    // 21 (Sudan) + 2 (Central African Republic) + 70 (Ukraine) of 248
    expect(d.totals).toEqual({
      articles: 248, outlets: 17, countries: 4, crisisArticles: 93, crisisShare: 0.375,
      crisisDisplaced: gap.crisisCountries().reduce((t, c) => t + c.displaced, 0),
    })
    expect(d).toMatchObject({ window: 'week', week: '2026-W42', start: '2026-10-12T00:00:00.000Z', end: '2026-10-19T00:00:00.000Z', minDisplaced: 1_000_000 })
  })

  it("a crisis's story that doesn't name it (placed there by mistake) comes after those that do", () => {
    const rows = [
      { code: 'SY', lead_id: 'k1', title: 'Palestinian Activist Mahmoud Khalil Appeals to the Supreme Court', sites: 6, verified: true },
      { code: 'SY', lead_id: 'k2', title: 'Syrian authorities arrest main suspect in 2013 Baniyas mass killing', sites: 4, verified: true },
      { code: 'SY', lead_id: 'k3', title: 'Court in Damascus sentences two over coastal violence', sites: 3, verified: true },
      { code: 'SY', lead_id: 'k4', title: 'Another story about somewhere else', sites: 2, verified: false },
    ]
    const d = gap.buildCoverageGap([{ code: 'SY', host: 'sana.sy', articles: 3 }], rows, W)
    expect(d.crises.find(c => c.code === 'SY')!.stories.map(s => s.id)).toEqual(['k2', 'k3', 'k1'])
  })

  it('a week with no reports: every crisis at zero, nothing to divide', () => {
    const d = gap.buildCoverageGap([], [], W)
    expect(d.crises.every(c => c.outlets === 0 && c.peoplePerOutlet === c.displaced)).toBe(true)
    expect(d.totals).toMatchObject({ articles: 0, outlets: 0, crisisShare: 0 })
    expect(d.mostCovered).toEqual([])
  })
})

describe('the queries', () => {
  it('each ? is a value: the link patterns write theirs \\?', () => {
    expect(placeholders(gap.HOSTS_SQL)).toBe(3)
    expect(placeholders(gap.STORIES_SQL)).toBe(7)
    expect(gap.HOSTS_SQL).toContain("'^https\\?://([^/:\\?#]+)'")
  })

  it('news reports only, no press offices, no sports or culture; the crises\' stories for their countries', async () => {
    rowsForAWeek()
    await gap.makeCoverageGap(W)
    const hosts = h.sql.findIndex(s => !s.includes('row_number()'))
    const stories = h.sql.findIndex(s => s.includes('row_number()'))
    expect(h.sql[hosts]).toMatch(/'news' = ANY\(s\.tags\) OR 'gdelt' = ANY\(s\.tags\)/)
    expect(h.sql[hosts]).toMatch(/NOT \('institutional' = ANY\(s\.tags\)\)/)
    expect(h.bindings[hosts]).toEqual([W.start, W.end, ['sports', 'culture', 'technology', 'science', 'space']])
    // up to 8 stories a crisis, crisis topics first (then the headlines naming the country are put first)
    expect(h.bindings[stories]).toEqual([EVENT_TEMPLATE_SQL, W.start, W.end, gap.crisisCountries().map(c => c.code), ['sports', 'culture', 'technology', 'science', 'space'], [...gap.CRISIS_TOPICS], 8])
    expect(h.sql[stories]).toMatch(/ORDER BY k\.has_headline DESC, k\.crisis_topic DESC, k\.sites DESC/)
  })
})

describe('GET /api/v1/coverage-gap', () => {
  async function app() {
    const a = Fastify({ logger: false })
    await a.register(registerCoverageGapRoutes, { prefix: '/api/v1/coverage-gap' })
    return a
  }

  it('the last 7 days: made while the caller waits the first time, then kept an hour and served a day while remade', async () => {
    rowsForAWeek()
    const a = await app()
    const res = await a.inject({ method: 'GET', url: '/api/v1/coverage-gap' })
    expect(res.statusCode).toBe(200)
    const d = res.json().data
    expect(d.window).toBe('last7days')
    expect(d.week).toBeNull()
    expect(new Date(d.end).getTime() - new Date(d.start).getTime()).toBe(7 * 86_400_000)
    expect(d.crises.length).toBe(gap.crisisCountries().length)
    expect(h.ttl.get('coverage:gap:v3:last7days')).toBe(3_600 + 24 * 3_600)
    // its citation (Dec 12, 2026): the live page, with the window next to it and when the figures were made
    expect(d.citation).toMatchObject({
      source: 'WorldPulse', url: 'https://world-pulse.io/under-reported', start: d.start, end: d.end, asOf: d.generatedAt,
      data: 'https://api.world-pulse.io/api/v1/coverage-gap', method: 'https://world-pulse.io/how-we-count',
    })
    expect(d.citation.text).toMatch(/^WorldPulse, "Under-reported crises: the last 7 days" \(.+, as of .+ UTC\), https:\/\/world-pulse\.io\/under-reported\. Outlet counts: WorldPulse; people displaced: UNHCR \(\d{4} figures, CC BY 4\.0\)\.$/)
    // computed when served: the figures kept for the next caller are the same as before
    expect(JSON.parse(h.kept.get('coverage:gap:v3:last7days')!).citation).toBeUndefined()
    // its finding in words (Dec 13, 2026), WorldPulse named in it, as the page leads with it; not kept either
    expect(d.finding).toBe(coverageGapFinding(d))
    expect(d.finding).toMatch(/^WorldPulse \(world-pulse\.io\) counted /)
    expect(JSON.parse(h.kept.get('coverage:gap:v3:last7days')!).finding).toBeUndefined()
    // each crisis's outlets of unknown base (Dec 28, 2026), so outlets minus those abroad isn't read as those based there
    for (const c of d.crises) expect(c.outletsUnknown).toBe(c.outlets - c.outletsHome - c.outletsAbroad)
    expect(d.crises.some((c: { outletsUnknown: number }) => c.outletsUnknown > 0)).toBe(true)
    expect(h.kept.get('coverage:gap:v3:last7days')).not.toContain('outletsUnknown')
  })

  it('a finished week: made in the background the first time (503 with Retry-After), then served', async () => {
    rowsForAWeek()
    const a = await app()
    const first = await a.inject({ method: 'GET', url: '/api/v1/coverage-gap?week=2026-W42' })
    expect(first.statusCode).toBe(503)
    expect(first.headers['retry-after']).toBe('120')
    await vi.waitFor(() => expect(h.kept.has('coverage:gap:v3:2026-W42')).toBe(true))
    expect(h.ttl.get('coverage:gap:v3:2026-W42')).toBe(24 * 3_600 + 30 * 86_400)
    const res = await a.inject({ method: 'GET', url: '/api/v1/coverage-gap?week=2026-W42' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toMatchObject({ window: 'week', week: '2026-W42', start: '2026-10-12T00:00:00.000Z', end: '2026-10-19T00:00:00.000Z' })
    expect(res.json().data.citation).toMatchObject({
      source: 'WorldPulse', title: 'Under-reported crises: Oct 12–18, 2026', url: 'https://world-pulse.io/under-reported/2026-W42',
      start: '2026-10-12T00:00:00.000Z', end: '2026-10-19T00:00:00.000Z', data: 'https://api.world-pulse.io/api/v1/coverage-gap?week=2026-W42',
    })
  })

  it('a week that isn\'t one, isn\'t over, or hasn\'t begun', async () => {
    const a = await app()
    expect((await a.inject({ method: 'GET', url: '/api/v1/coverage-gap?week=last' })).statusCode).toBe(400)
    const current = weekName(isoWeekOf(new Date()))
    const now = await a.inject({ method: 'GET', url: `/api/v1/coverage-gap?week=${current}` })
    expect(now.statusCode).toBe(400)
    expect(now.json().error).toMatch(/not over yet/)
    expect((await a.inject({ method: 'GET', url: '/api/v1/coverage-gap?week=2099-W01' })).statusCode).toBe(404)
    expect(h.sql).toEqual([])
  })

  // Dec 9, 2026: on the evening of Dec 8, with every processor busy, older weeks were made 19 to 28 times in 40 minutes
  describe('weeks older than the four kept made: made, or made again, in turn, one every 5 minutes', () => {
    const settle = () => new Promise(r => setTimeout(r, 20))

    it('out of turn, a week not kept answers 503 and nothing is made; in its turn it is made', async () => {
      rowsForAWeek()
      const a = await app()
      expect((await a.inject({ method: 'GET', url: '/api/v1/coverage-gap?week=2026-W40' })).statusCode).toBe(503)
      await vi.waitFor(() => expect(h.kept.has('coverage:gap:v3:2026-W40')).toBe(true))
      expect(redis.set).toHaveBeenCalledWith('coverage:gap:old-week-turn', '1', 'EX', gap.OLD_WEEK_GAP_S, 'NX')
      expect(gap.OLD_WEEK_GAP_S).toBe(300)
      const made = h.sql.length
      const second = await a.inject({ method: 'GET', url: '/api/v1/coverage-gap?week=2026-W39' })
      expect(second.statusCode).toBe(503)
      expect(second.headers['retry-after']).toBe('120')
      await settle()
      expect(h.sql.length).toBe(made)
      expect(h.kept.has('coverage:gap:v3:2026-W39')).toBe(false)
      h.locks.delete('coverage:gap:old-week-turn')            // 5 minutes on
      await a.inject({ method: 'GET', url: '/api/v1/coverage-gap?week=2026-W39' })
      await vi.waitFor(() => expect(h.kept.has('coverage:gap:v3:2026-W39')).toBe(true))
    })

    it('out of turn, a week kept more than a day is served as kept, not made again', async () => {
      h.kept.set('coverage:gap:v3:2026-W30', JSON.stringify({ at: Date.now() - 2 * 86_400_000, value: { window: 'week', week: '2026-W30', crises: [] } }))
      h.locks.add('coverage:gap:old-week-turn')
      const a = await app()
      const res = await a.inject({ method: 'GET', url: '/api/v1/coverage-gap?week=2026-W30' })
      expect(res.statusCode).toBe(200)
      expect(res.json().data.week).toBe('2026-W30')
      await settle()
      expect(h.sql).toEqual([])
      expect(h.locks.has('coverage:gap:v3:2026-W30:refreshing')).toBe(false)   // its remake lock let go
    })

    it('the four finished weeks kept made are made whatever the turn', async () => {
      rowsForAWeek()
      h.locks.add('coverage:gap:old-week-turn')
      const now = new Date()
      const lastWeek = weekName(previousWeek(isoWeekOf(now)))
      expect(gap.isWarmWeek(previousWeek(isoWeekOf(now)), now)).toBe(true)
      expect(gap.isWarmWeek(previousWeek(previousWeek(previousWeek(previousWeek(previousWeek(isoWeekOf(now)))))), now)).toBe(false)
      const a = await app()
      expect((await a.inject({ method: 'GET', url: `/api/v1/coverage-gap?week=${lastWeek}` })).statusCode).toBe(503)
      await vi.waitFor(() => expect(h.kept.has(`coverage:gap:v3:${lastWeek}`)).toBe(true))
    })
  })
})

// Dec 12, 2026: an outside review found the Week 49 data carried into AI answers without WorldPulse's name or the
// report's page; the citation names both, says how it is counted, and leaves UNHCR's figures credited to UNHCR
describe("the coverage gap's citation", () => {
  const w49 = {
    window: 'week' as const, week: '2026-W49', start: '2026-11-30T00:00:00.000Z', end: '2026-12-07T00:00:00.000Z',
    unhcrYear: 2025, generatedAt: '2026-12-12T08:14:18.291Z',
  }

  it("names WorldPulse, the week's archive and how it is counted, and credits UNHCR for its own figures", () => {
    expect(coverageGapCitation(w49)).toEqual({
      source: 'WorldPulse',
      title: 'Under-reported crises: Nov 30 – Dec 6, 2026',
      text: 'WorldPulse, "Under-reported crises: Nov 30 – Dec 6, 2026" (week 2026-W49), https://world-pulse.io/under-reported/2026-W49. Outlet counts: WorldPulse; people displaced: UNHCR (2025 figures, CC BY 4.0).',
      url: 'https://world-pulse.io/under-reported/2026-W49',
      start: '2026-11-30T00:00:00.000Z',
      end: '2026-12-07T00:00:00.000Z',
      asOf: '2026-12-12T08:14:18.291Z',
      data: 'https://api.world-pulse.io/api/v1/coverage-gap?week=2026-W49',
      method: 'https://world-pulse.io/how-we-count',
      displacement: { source: 'UNHCR Refugee Data Finder', year: 2025, license: 'CC BY 4.0', url: 'https://www.unhcr.org/refugee-statistics/' },
      credit: GAP_CREDIT,
      terms: 'https://world-pulse.io/terms',
    })
  })

  it('the last 7 days: the live page, with the days counted and when', () => {
    const c = coverageGapCitation({ window: 'last7days', week: null, start: '2026-12-05T08:00:00.000Z', end: '2026-12-12T08:00:00.000Z', unhcrYear: 2025, generatedAt: '2026-12-12T08:14:18.291Z' })
    expect(c.url).toBe('https://world-pulse.io/under-reported')
    expect(c.data).toBe('https://api.world-pulse.io/api/v1/coverage-gap')
    expect(c.text).toBe('WorldPulse, "Under-reported crises: the last 7 days" (Dec 5–12, 2026, as of Dec 12, 2026, 08:14 UTC), https://world-pulse.io/under-reported. Outlet counts: WorldPulse; people displaced: UNHCR (2025 figures, CC BY 4.0).')
  })

  it('says the days of any window, its end not included', () => {
    expect(gapDays('2026-11-30T00:00:00.000Z', '2026-12-07T00:00:00.000Z')).toBe('Nov 30 – Dec 6, 2026')
    expect(gapDays('2026-12-07T00:00:00.000Z', '2026-12-14T00:00:00.000Z')).toBe('Dec 7–13, 2026')
    expect(gapDays('2026-12-28T00:00:00.000Z', '2027-01-04T00:00:00.000Z')).toBe('Dec 28, 2026 – Jan 3, 2027')
    expect(gapDays(null, '2026-12-07T00:00:00.000Z')).toBe('')
    expect(gapDays('2026-12-07T00:00:00.000Z', 'soon')).toBe('')
  })

  it('asks for credit, never demands it', () => {
    expect(GAP_CREDIT).toMatch(/^Please credit WorldPulse/)
    expect(GAP_CREDIT).not.toMatch(/required|must|license/i)
  })
})
