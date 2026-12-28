/**
 * The open counts of Nov 10, 2026, night (routes/public-insights.ts), which round 2 of the AI tools asks: each route's
 * answer, its bounds and its 503, with the database and Redis stood in for (the queries ran on a test Postgres).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const calls: Array<{ sql: string; bindings: unknown[] }> = []
let fail = false
let stillMaking = false
// how long ago the kept counts were made, in seconds (lib/swr-cache keptAge); null: nothing kept
let keptSeconds: number | null = null

// the keys the scraper writes (sources/travel-advisories.ts): the State Department's codes, "level|day"
const TRAVEL_KEPT: Record<string, string> = {
  'osint:travel-us:irn': '4|2026-11-03', 'osint:travel-us:fra': '2|2026-06-01', 'osint:travel-us:ven': '4|2026-10-01',
  // Gaza and the West Bank are both PS: the higher level counts
  'osint:travel-us:xwb': '3|2026-11-01', 'osint:travel-us:xgz': '4|2026-09-15',
  // an older page named by place, and a code nobody has: one kept, one left out
  'osint:travel-us:french-west-indies': '1|2026-05-05', 'osint:travel-us:xx1': '2|2026-01-01',
}
vi.mock('../db/redis', () => ({
  redis: {
    scan: async () => ['0', [...Object.keys(TRAVEL_KEPT), 'osint:travel-us:deu', 'osint:travel-us:ir']],
    mget: async (...keys: string[]) => keys.map(k => TRAVEL_KEPT[k] ?? (k.endsWith(':deu') ? '9|x' : null)),
  },
}))
vi.mock('../db/postgres', () => ({ db: Object.assign(() => ({}), { raw: (s: string) => s }) }))
vi.mock('../lib/swr-cache', () => ({
  staleWhileRevalidate: async (key: string, _opts: unknown, make: () => Promise<unknown>) => {
    // a caller who stopped waiting (lib/still-making.ts): the real class, so the routes know it
    if (stillMaking) throw new (await import('../lib/still-making')).StillMaking(key)
    return make()
  },
  keptAge: async () => keptSeconds,
}))
vi.mock('../lib/long-query', () => ({
  longQuery: async (_seconds: number, run: (trx: unknown) => Promise<unknown>) => {
    if (fail) throw new Error('canceling statement due to statement timeout')
    return run({
      raw: async (sql: string, bindings: unknown[]) => {
        calls.push({ sql, bindings })
        // round 6
        if (sql.includes("to_char(date_trunc('day'")) return { rows: [{ day: '2026-11-09', reports: '18000', verified: '3500', serious: '900' }, { day: null, reports: '1', verified: '0', serious: '0' }] }
        if (sql.includes('sum(count(*)) OVER () AS total') && sql.includes('category::text = ?')) return { rows: [{ country: 'US', reports: '200', verified: '50', total: '500' }, { country: 'X1', reports: '1', verified: '0', total: '500' }] }
        if (sql.includes("SELECT 'site' AS kind")) {
          return { rows: [
            { kind: 'site', key: 'aljazeera.com', reports: '200', verified: '120' }, { kind: 'site', key: 'localhost', reports: '3', verified: '0' },
            { kind: 'language', key: 'en', reports: '600', verified: '0' }, { kind: 'language', key: 'x', reports: '1', verified: '0' },
            { kind: 'total', key: '', reports: '1000', verified: '300' },
          ] }
        }
        if (sql.includes("date_trunc('hour'")) return { rows: [{ hour: '2026-11-10T22:00:00Z', reports: '900', verified: '150', serious: '80' }] }
        if (sql.includes('country_code AS country,')) return { rows: [{ country: 'SD', now: '300', before: '100' }, { country: 'XX1', now: '9', before: '1' }, { country: 'US', now: 5000, before: 4800 }] }
        if (sql.includes('AND country_code IS NOT NULL')) {
          return { rows: [
            { id: 's1', title: 'Missile strike on Kharkiv', severity: 'critical', status: 'verified', country_code: 'UA', created_at: '2026-11-10T22:00:00Z' },
            { id: 's2', title: 'Shelling in Kherson', severity: 'high', status: 'pending', country_code: 'UA', created_at: '2026-11-10T21:00:00Z' },
            { id: 's3', title: 'Clashes in El Fasher', severity: 'high', status: 'pending', country_code: 'SD', created_at: '2026-11-10T20:00:00Z' },
          ] }
        }
        if (sql.includes('title ILIKE ANY') && JSON.stringify(bindings).includes('%hacker%')) {
          return { rows: [
            { id: 'h1', title: 'Hackers hit Polish water utility', status: 'verified', country_code: 'PL', created_at: '2026-11-10T20:00:00Z' },
            { id: 'h2', title: 'Ransomware gang leaks hospital data', status: 'pending', country_code: 'PL', created_at: '2026-11-10T10:00:00Z' },
            { id: 'h3', title: 'Cyberattaque contre une mairie', status: 'pending', country_code: 'FR', created_at: '2026-11-09T10:00:00Z' },
            { id: 'h4', title: 'Data breach at a bank', status: 'verified', country_code: null, created_at: '2026-11-08T10:00:00Z' },
          ] }
        }
        if (sql.includes('category::text = ?')) return { rows: [{ id: 'e1', title: 'Polls open in Chile', status: 'verified', country_code: 'CL', created_at: '2026-11-10T12:00:00Z' }] }
        if (sql.includes('AS site, count(*) AS reports')) return { rows: [{ site: 'reuters.com', reports: '120', verified: '80', total: '18000' }, { site: 'tass.com', reports: '90', verified: '20', total: '18000' }, { site: '', reports: '5', verified: '0', total: '18000' }] }
        if (sql.includes('title ILIKE ANY')) {
          return { rows: [
            { id: 'a', title: 'Le détroit d\'Ormuz sous tension', status: 'pending', created_at: '2026-11-10T21:00:00Z' },
            { id: 'b', title: 'Tanker hit near the Strait of Hormuz', status: 'verified', created_at: '2026-11-10T00:00:00Z' },
            { id: 'c', title: 'Suez Canal traffic recovers', status: 'verified', created_at: '2026-11-07T00:00:00Z' },
          ] }
        }
        if (sql.includes("ARRAY['kev']")) {
          return { rows: [{ id: 'k', title: 'CVE-2026-111560: Barracuda Networks OS Command Injection', summary: 'Used.', severity: 'critical', created_at: '2026-11-09T00:00:00Z', tags: ['osint', 'cybersecurity', 'cisa', 'kev', 'vulnerability', 'cve-2026-111560', 'ransomware', 'barracuda-networks'] }] }
        }
        if (sql.includes('travel-advisory')) {
          return { rows: [{ id: 't', title: 'Iran - Level 4: Do Not Travel', created_at: '2026-11-05T00:00:00Z', url: 'https://travel.state.gov/iran', tags: ['osint', 'travel-advisory'] }, { id: 'u', title: 'FCDO advice against all travel', created_at: '2026-11-02T00:00:00Z', url: 'https://www.gov.uk/x', tags: ['travel-advice', 'uk-fcdo'] }] }
        }
        if (sql.includes('DISTINCT ON (s.story_id)')) return { rows: [{ site: 'reuters.com', firsts: '9', stories: '40' }, { site: 'unknown.example', firsts: 2, stories: '40' }] }
        if (sql.includes('AS minutes')) {
          return { rows: [5, 30, 45, 90, 600].map((m, i) => ({ story_id: `s${i}`, report_id: `r${i}`, title: `Story ${i}`, first_at: '2026-11-10T00:00:00Z', verified_at: '2026-11-10T01:00:00Z', minutes: String(m) })) }
        }
        if (sql.includes('tags @> ?::text[]')) return { rows: [{ id: 'f', title: 'OFAC designates two shipping firms', summary: 'x'.repeat(500), severity: 'medium', country_code: 'IR', location_name: 'Tehran', created_at: '2026-11-09T00:00:00Z', url: 'https://ofac.treasury.gov/x', tags: ['osint', 'sanctions', 'ofac'], total: '3' }] }
        if (sql.includes('count(*) OVER () AS total')) {
          // json_agg comes back parsed from node-postgres; a string is read too
          return { rows: [{ id: 'o', title: 'Sudan talks', status: 'verified', severity: 'medium', topic: 'conflict', country_code: 'SD', created_at: '2026-11-10T20:00:00Z', story_id: 's', total: '31', verified_total: '12',
            topics: [{ topic: 'conflict', reports: 20 }, { topic: 'geopolitics', reports: 11 }], places: '[{"country":"SD","reports":18},{"country":"zz","reports":2}]' }] }
        }
        if (sql.includes('category::text AS topic')) return { rows: [{ topic: 'conflict', reports: '120', verified: '40', before: '100' }] }
        return { rows: [] }
      },
    })
  },
}))

import Fastify from 'fastify'
import { registerPublicInsightRoutes, siteFrom, siteBackwards, CHOKEPOINT_NAMES } from '../routes/public-insights'
import { CHOKEPOINTS } from '../lib/chokepoints'

async function app() {
  const a = Fastify()
  await a.register(registerPublicInsightRoutes, { prefix: '/api/v1/public' })
  return a
}
const get = async (url: string) => (await app()).inject({ method: 'GET', url })

beforeEach(() => { calls.length = 0; fail = false; stillMaking = false; keptSeconds = null })
afterEach(() => { vi.useRealTimers() })

/** The weeks read a day at a time count from now: the stood-in rows are of Nov 7 to 10, 2026 */
function atNov10() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-10T23:30:00Z'))
}

describe('GET /api/v1/public/chokepoints', () => {
  it('counts the reports naming each chokepoint, in other languages too, the most first, machine feeds left out', async () => {
    atNov10()
    const res = await get('/api/v1/public/chokepoints?days=4')
    expect(res.statusCode).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBe('*')
    const { data } = res.json()
    expect(data.days).toBe(4)
    expect(data.chokepoints[0]).toEqual({ id: 'hormuz', name: 'Strait of Hormuz', reports: 2, verified: 1, latest: { id: 'b', title: 'Tanker hit near the Strait of Hormuz', at: '2026-11-10T00:00:00.000Z', verified: true } })
    expect(data.chokepoints[1]).toMatchObject({ id: 'suez', reports: 1 })
    expect(data.chokepoints.at(-1).reports).toBe(0)
    expect(calls[0]!.sql).toContain("NOT (tags @> ARRAY['osint']::text[])")
    // read a day at a time (lib/day-scans.ts): four days back from Nov 10, 23:30 UTC is Nov 6 to Nov 10, five days
    expect(calls.map(c => c.bindings[0])).toEqual(['2026-11-06T00:00:00.000Z', '2026-11-07T00:00:00.000Z', '2026-11-08T00:00:00.000Z', '2026-11-09T00:00:00.000Z', '2026-11-10T00:00:00.000Z'])
    expect(calls[0]!.bindings[1]).toBe('2026-11-07T00:00:00.000Z')
    expect(calls[0]!.bindings[2]).toEqual(expect.arrayContaining(['%ormuz%', '%рмуз%', '%suez%']))
  })

  it('leaves out the reports older than the days asked for', async () => {
    atNov10()
    // three days back is Nov 7, 23:30: the Suez report of Nov 7, 00:00 is older
    const { data } = (await get('/api/v1/public/chokepoints?days=3')).json()
    expect(data.chokepoints.find((c: { id: string }) => c.id === 'suez')).toMatchObject({ reports: 0, latest: null })
    expect(data.chokepoints[0]).toMatchObject({ id: 'hormuz', reports: 2 })
  })

  it('answers 503 with retry-after while an answer nothing kept is still being made', async () => {
    stillMaking = true
    const res = await get('/api/v1/public/chokepoints')
    expect(res.statusCode).toBe(503)
    expect(res.headers['retry-after']).toBe('60')
    expect(res.headers['x-still-making']).toBe('1')
    expect(res.json()).toMatchObject({ code: 'SERVICE_UNAVAILABLE', error: 'The chokepoints are being counted on a busy server; try again in a minute' })
    for (const u of ['/api/v1/public/news-watch?watch=cyber', '/api/v1/public/feed-reports?feed=us-weather', '/api/v1/public/outlet-reports?site=bbc.co.uk', '/api/v1/public/topics']) {
      const r = await get(u)
      expect(r.statusCode, u).toBe(503)
      expect(r.headers['retry-after'], u).toBe('60')
    }
  })

  it('names every chokepoint lib/chokepoints.ts places, and only those', () => {
    expect(CHOKEPOINT_NAMES.map(c => c.id).sort()).toEqual(CHOKEPOINTS.map(c => c.id).sort())
    const hormuz = new RegExp(CHOKEPOINT_NAMES.find(c => c.id === 'hormuz')!.words, 'iu')
    for (const t of ['Strait of Hormuz', "Le détroit d'Ormuz", 'Straße von Hormus', 'مضيق هرمز', 'Ормузский пролив']) expect(hormuz.test(t), t).toBe(true)
    const dover = new RegExp(CHOKEPOINT_NAMES.find(c => c.id === 'dover')!.words, 'iu')
    expect(dover.test('Floods in the Pas-de-Calais')).toBe(false)
  })
})

describe('GET /api/v1/public/vulnerabilities', () => {
  it("reads CISA's catalogue entries with their CVE, maker and ransomware use", async () => {
    const res = await get('/api/v1/public/vulnerabilities?days=200')
    const { data } = res.json()
    expect(data.days).toBe(30)
    expect(data.vulnerabilities[0]).toMatchObject({ cve: 'CVE-2026-111560', vendor: 'barracuda-networks', ransomware: true })
  })
})

describe('GET /api/v1/public/travel-advice', () => {
  it("gives every country's US level by its two-letter code, leaving what isn't a level out", async () => {
    const { data } = (await get('/api/v1/public/travel-advice')).json()
    expect(data.levels).toEqual([
      { country: 'IR', level: 4, since: '2026-11-03' }, { country: 'FR', level: 2, since: '2026-06-01' }, { country: 'VE', level: 4, since: '2026-10-01' },
      { country: 'PS', level: 4, since: '2026-09-15' }, { country: 'GP', level: 1, since: '2026-05-05' },
    ])
  })

  it("gives one country's US level and its US and UK notices", async () => {
    const { data } = (await get('/api/v1/public/travel-advice?country=ir')).json()
    expect(data.us).toEqual({ country: 'IR', level: 4, since: '2026-11-03' })
    expect(data.notices.map((n: { from: string }) => n.from)).toEqual(['us', 'uk'])
    expect(calls[0]!.bindings).toEqual(['IR'])
  })

  // Nov 22, 2026: Canada's advice as a second opinion, from Global Affairs Canada's open file (its members as it has them)
  const CANADA = {
    metadata: { generated: { timestamp: 1795196415, date: '2026-11-20 12:40:15' } },
    data: {
      AF: { 'country-id': 1000, 'country-iso': 'AF', 'country-eng': 'Afghanistan', 'advisory-state': 3, 'date-published': { timestamp: 1791975710, date: '2026-10-14 07:01:50' }, 'has-advisory-warning': 1, 'has-regional-advisory': 0 },
      FR: { 'country-id': 92000, 'country-iso': 'FR', 'country-eng': 'France', 'advisory-state': 1, 'date-published': { date: '2026-11-20 07:53:20' }, 'has-advisory-warning': 0, 'has-regional-advisory': 0 },
      CO: { 'country-iso': 'CO', 'advisory-state': 1, 'date-published': { date: '2026-11-01 09:00:00' }, 'has-regional-advisory': 1 },
      'PT-20': { 'country-iso': 'PT-20', 'country-eng': 'Azores', 'advisory-state': 0 },
      XX: { 'country-iso': 'XX', 'advisory-state': 7 },
    },
  }

  it("with from=ca, gives Canada's advice as levels 1 to 4 by two-letter code, its regional advisories, and its licence line", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(CANADA), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      const res = await get('/api/v1/public/travel-advice?from=ca')
      expect(res.statusCode).toBe(200)
      const { data } = res.json()
      expect(data.levels).toEqual([
        { country: 'AF', level: 4, since: '2026-10-14', regional: false }, { country: 'FR', level: 2, since: '2026-11-20', regional: false },
        { country: 'CO', level: 2, since: '2026-11-01', regional: true },
      ])
      expect(data.source).toEqual({ name: 'Global Affairs Canada (travel.gc.ca)', licence: 'Contains information licensed under the Open Government Licence – Canada' })
      expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe('https://data.international.gc.ca/travel-voyage/index-alpha-eng.json')
      expect((await get('/api/v1/public/travel-advice?from=ca&country=af')).json().data.ca).toEqual({ country: 'AF', level: 4, since: '2026-10-14', regional: false })
      expect((await get('/api/v1/public/travel-advice?from=xx')).statusCode).toBe(400)
      vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 503 })))
      expect((await get('/api/v1/public/travel-advice?from=ca')).statusCode).toBe(503)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // Nov 26, 2026: the UK's advice as a third opinion, from GOV.UK's content API (a list of countries, then one page each)
  it('reads GOV.UK alert statuses as levels 1 to 4, regional when parts are rated higher', async () => {
    const { ukLevelOf } = await import('../routes/public-insights')
    expect(ukLevelOf(['avoid_all_travel_to_whole_country', 'avoid_all_travel_to_parts'])).toEqual({ level: 4, regional: false })
    expect(ukLevelOf(['avoid_all_but_essential_travel_to_whole_country'])).toEqual({ level: 3, regional: false })
    expect(ukLevelOf(['avoid_all_but_essential_travel_to_whole_country', 'avoid_all_travel_to_parts'])).toEqual({ level: 3, regional: true })
    expect(ukLevelOf(['avoid_all_but_essential_travel_to_parts'])).toEqual({ level: 2, regional: true })
    expect(ukLevelOf([])).toEqual({ level: 1, regional: false })
    expect(ukLevelOf(null)).toEqual({ level: 1, regional: false })
  })

  it("with from=uk, reads GOV.UK's list and each country's page into levels, every place a page covers, and its licence line", async () => {
    const { UK_TRAVEL_SLUGS } = await import('../lib/uk-travel-codes')
    const status: Record<string, string[]> = {
      afghanistan: ['avoid_all_travel_to_whole_country'],
      ukraine: ['avoid_all_travel_to_parts', 'avoid_all_but_essential_travel_to_parts'],
      lebanon: ['avoid_all_but_essential_travel_to_whole_country', 'avoid_all_travel_to_parts'],
    }
    const index = { links: { children: [...Object.keys(UK_TRAVEL_SLUGS).map(slug => ({ details: { country: { slug } } })), { details: { country: { slug: 'not-a-place' } } }] } }
    const fetchMock = vi.fn(async (url: string) => {
      const slug = String(url).split('/foreign-travel-advice')[1]?.replace(/^\//, '')
      if (!slug) return new Response(JSON.stringify(index), { status: 200 })
      return new Response(JSON.stringify({ public_updated_at: '2026-11-20T09:00:00+00:00', details: { alert_status: status[slug] ?? [] } }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      const res = await get('/api/v1/public/travel-advice?from=uk')
      expect(res.statusCode).toBe(200)
      const { data } = res.json()
      const by = Object.fromEntries(data.levels.map((l: { country: string }) => [l.country, l]))
      expect(by.AF).toEqual({ country: 'AF', level: 4, since: '2026-11-20', regional: false })
      expect(by.UA).toEqual({ country: 'UA', level: 2, since: '2026-11-20', regional: true })
      expect(by.LB).toEqual({ country: 'LB', level: 3, since: '2026-11-20', regional: true })
      expect([by.CK, by.TK, by.NU].map((l: { level: number }) => l.level)).toEqual([1, 1, 1])
      expect(data.levels).toHaveLength(Object.values(UK_TRAVEL_SLUGS).flat().length)
      expect(data.source).toEqual({ name: 'UK Foreign, Commonwealth & Development Office (GOV.UK)', licence: 'Contains public sector information licensed under the Open Government Licence v3.0' })
      expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe('https://www.gov.uk/api/content/foreign-travel-advice')
      expect(fetchMock.mock.calls.some(c => String(c[0]).endsWith('/not-a-place'))).toBe(false)
      expect((await get('/api/v1/public/travel-advice?from=uk&country=lb')).json().data.uk).toEqual({ country: 'LB', level: 3, since: '2026-11-20', regional: true })
      // a fifth or more of the pages unread: no map with holes in it
      vi.stubGlobal('fetch', vi.fn(async (url: string) => (/\/[a-e][a-z-]*$/.test(String(url)) ? new Response('busy', { status: 503 }) : fetchMock(url))))
      expect((await get('/api/v1/public/travel-advice?from=uk')).statusCode).toBe(503)
      expect((await get('/api/v1/public/travel-advice?from=xx')).statusCode).toBe(400)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('GET /api/v1/public/first-reporters', () => {
  it('counts the stories each website was first on, with what the directory knows of it', async () => {
    const { data } = (await get('/api/v1/public/first-reporters?days=3&min_outlets=10')).json()
    expect(data).toMatchObject({ days: 3, minOutlets: 10, stories: 40 })
    expect(data.outlets[0]).toMatchObject({ site: 'reuters.com', name: 'Reuters', firsts: 9 })
    expect(data.outlets[1]).toEqual({ site: 'unknown.example', name: null, country: null, kind: null, firsts: 2 })
    expect(calls[0]!.bindings).toEqual([3, 10])
  })
})

describe('GET /api/v1/public/verification-speed', () => {
  it('gives the median time, the share within an hour and a day, and the fastest and slowest', async () => {
    const { data } = (await get('/api/v1/public/verification-speed?hours=12')).json()
    expect(data).toMatchObject({ hours: 12, verified: 5, medianMinutes: 45, withinHour: 3, withinDay: 5 })
    expect(data.fastest[0].minutes).toBe(5)
    expect(data.slowest[0].minutes).toBe(600)
    // reports two days older than the window, as a story's first report can be
    expect(calls[0]!.bindings).toEqual([60, 12])
  })
})

describe('GET /api/v1/public/topics and /outlet-reports', () => {
  it('counts the news reports by topic against the hours before', async () => {
    const { data } = (await get('/api/v1/public/topics')).json()
    expect(data.topics).toEqual([{ topic: 'conflict', reports: 120, verified: 40, before: 100 }])
    expect(calls[0]!.bindings).toEqual([24, 24, 24, 48])
  })

  it("lists one website's newest reports, its subdomains too, and refuses what isn't a website", async () => {
    const res = await get('/api/v1/public/outlet-reports?site=https://www.CNN.com/world&days=3')
    const { data } = res.json()
    expect(data).toMatchObject({ site: 'cnn.com', days: 3, total: 31 })
    // Dec 17, 2026: what the outlet directory knows of it, for its page on the website (/outlets/cnn.com)
    expect(data.outlet).toEqual({ site: 'cnn.com', name: 'CNN', country: 'US', kind: 'national', stateMedia: false })
    expect(data.reports[0]).toMatchObject({ id: 'o', country: 'SD', storyId: 's' })
    // round 5 (outlet_profile, outlet_compare): its verified count, topics and places, from the same scan
    expect(data).toMatchObject({ verified: 12, topics: [{ topic: 'conflict', reports: 20 }, { topic: 'geopolitics', reports: 11 }], places: [{ country: 'SD', reports: 18 }] })
    // Dec 7, 2026: the website read backwards first, one range of idx_signals_site_rev, then the exact test
    expect(calls[0]!.bindings).toEqual([3, 'moc.nnc%', 'cnn.com', '%.cnn.com'])
    expect(calls[0]!.sql).toMatch(/reverse\(lower\(regexp_replace\(split_part\(original_urls\[1\], '\/', 3\), '\^www\\\.', ''\)\)\) LIKE \?/)
    expect(siteBackwards('bbc.co.uk')).toBe('ku.oc.cbb')
    expect((await get('/api/v1/public/outlet-reports?site=not a site')).statusCode).toBe(400)
    expect(siteFrom('lemonde.fr')).toBe('lemonde.fr')
    expect(siteFrom('localhost')).toBeNull()
  })

  it('answers 503 when a count fails', async () => {
    fail = true
    for (const u of ['/api/v1/public/chokepoints', '/api/v1/public/topics', '/api/v1/public/first-reporters', '/api/v1/public/verification-speed']) {
      const res = await get(u)
      expect(res.statusCode, u).toBe(503)
      expect(res.json().code).toBe('SERVICE_UNAVAILABLE')
    }
  })
})

describe('GET /api/v1/public/feed-reports', () => {
  it("lists a feed's newest reports by its tag sets, and refuses a feed it doesn't know", async () => {
    atNov10()
    const res = await get('/api/v1/public/feed-reports?feed=sanctions&days=14')
    expect(res.statusCode).toBe(200)
    const { data } = res.json()
    // the stood-in report is of Nov 9: one, in the one day it was made
    expect(data).toMatchObject({ feed: 'sanctions', label: 'US Treasury (OFAC) and EU sanctions actions', days: 14, total: 1 })
    expect(data.reports[0]).toMatchObject({ id: 'f', country: 'IR', place: 'Tehran', url: 'https://ofac.treasury.gov/x', at: '2026-11-09T00:00:00.000Z' })
    expect(data.reports[0].summary).toHaveLength(400)
    expect(calls[0]!.sql).toContain('(tags @> ?::text[] OR tags @> ?::text[])')
    // fourteen days back from Nov 10, 23:30 is Oct 27, 23:30: fifteen days read, one query each
    expect(calls).toHaveLength(15)
    expect(calls[0]!.bindings).toEqual(['2026-10-27T00:00:00.000Z', '2026-10-28T00:00:00.000Z', ['sanctions', 'ofac'], ['sanctions', 'eu']])
    expect((await get('/api/v1/public/feed-reports?feed=constructor')).statusCode).toBe(400)
    expect((await get('/api/v1/public/feed-reports')).statusCode).toBe(400)
  })
})

describe('GET /api/v1/public/news-watch, /busiest-outlets, and /topics for one country', () => {
  it('groups a watch\'s reports by country, the most first, each with its newest verified headline', async () => {
    atNov10()
    const { data } = (await get('/api/v1/public/news-watch?watch=cyber&days=3')).json()
    expect(data).toMatchObject({ watch: 'cyber', label: 'cyber attacks', days: 3, total: 4 })
    expect(data.countries[0]).toEqual({ country: 'PL', reports: 2, verified: 1, latest: { id: 'h1', title: 'Hackers hit Polish water utility', at: '2026-11-10T20:00:00.000Z' } })
    expect(data.countries[1]).toEqual({ country: 'FR', reports: 1, verified: 0, latest: null })
    expect(data.newest.map((r: { id: string }) => r.id)).toEqual(['h1', 'h2', 'h3', 'h4'])
    expect(calls[0]!.bindings[2]).toEqual(expect.arrayContaining(['%hacker%', '%ransomware%', '%кибератак%']))
    // "hack" alone would be Hackney and hackathons
    expect(calls[0]!.bindings[2]).not.toContain('%hack%')
    // a killing is not a cyber attack
    expect(calls[0]!.sql).toContain('AND NOT (title ILIKE ANY (?::text[]))')
    expect(calls[0]!.bindings[3]).toContain('%hacked to death%')
  })

  it("reads a topic's reports for a topic watch, and refuses a watch it doesn't know", async () => {
    atNov10()
    const { data } = (await get('/api/v1/public/news-watch?watch=elections')).json()
    expect(data.countries[0]).toMatchObject({ country: 'CL', reports: 1, verified: 1 })
    expect(calls[0]!.bindings).toEqual(['2026-11-03T00:00:00.000Z', '2026-11-04T00:00:00.000Z', 'elections'])
    expect((await get('/api/v1/public/news-watch?watch=sports')).statusCode).toBe(400)
  })

  it('counts each website\'s reports, the most first, with what the directory knows of it', async () => {
    const { data } = (await get('/api/v1/public/busiest-outlets?hours=12')).json()
    expect(data.reports).toBe(18000)
    expect(data.outlets).toEqual([
      { site: 'reuters.com', name: 'Reuters', country: 'GB', kind: 'agency', stateMedia: false, reports: 120, verified: 80 },
      { site: 'tass.com', name: 'TASS', country: 'RU', kind: 'agency', stateMedia: true, reports: 90, verified: 20 },
    ])
    expect(calls[0]!.bindings).toEqual([12])
  })

  it("counts one country's topics", async () => {
    const { data } = (await get('/api/v1/public/topics?hours=12&country=ng')).json()
    expect(data.country).toBe('NG')
    expect(calls[0]!.sql).toContain('AND country_code = ?')
    expect(calls[0]!.bindings).toEqual([12, 12, 12, 24, 'NG'])
  })
})

describe('GET /api/v1/public/news-by-hour and /serious-places', () => {
  it('counts the news reports hour by hour', async () => {
    const { data } = (await get('/api/v1/public/news-by-hour?hours=3')).json()
    expect(data).toEqual({ hours: 3, byHour: [{ hour: '2026-11-10T22:00:00.000Z', reports: 900, verified: 150, serious: 80 }] })
    expect(calls[0]!.bindings).toEqual([3])
  })

  it('counts the serious reports by country, each with its newest verified one', async () => {
    const { data } = (await get('/api/v1/public/serious-places')).json()
    expect(data.places).toEqual([
      { country: 'UA', serious: 2, critical: 1, verified: 1, latest: { id: 's1', title: 'Missile strike on Kharkiv', severity: 'critical', at: '2026-11-10T22:00:00.000Z' } },
      { country: 'SD', serious: 1, critical: 0, verified: 0, latest: null },
    ])
  })
})

describe('GET /api/v1/public/country-changes', () => {
  it("counts each country's news reports of the last days and the days before, and bounds the days", async () => {
    const { data } = (await get('/api/v1/public/country-changes?days=1')).json()
    expect(data).toEqual({ days: 1, countries: [{ country: 'SD', now: 300, before: 100 }, { country: 'US', now: 5000, before: 4800 }] })
    expect(calls[0]!.bindings).toEqual([1, 1, 2])
    expect(calls[0]!.sql).toContain("NOT (tags @> ARRAY['osint']::text[])")
    calls.length = 0
    await get('/api/v1/public/country-changes?days=14')
    expect(calls[0]!.bindings).toEqual([14, 14, 28])
    calls.length = 0
    // out of bounds: the week
    await get('/api/v1/public/country-changes?days=99')
    expect(calls[0]!.bindings).toEqual([7, 7, 14])
  })

  it('answers 503 when the count fails', async () => {
    fail = true
    expect((await get('/api/v1/public/country-changes')).statusCode).toBe(503)
  })

  it('gives the time the counts were made, so a standing is quoted with it (Dec 28, 2026)', async () => {
    keptSeconds = 90
    const from = Date.now()
    const { data } = (await get('/api/v1/public/country-changes?days=7')).json()
    const at = Date.parse(data.countedAt)
    expect(at).toBeGreaterThanOrEqual(from - 91_000)
    expect(at).toBeLessThanOrEqual(Date.now() - 89_000)
  })
})

describe('GET /api/v1/public/news-by-day, /topic-countries, /country-coverage and a region\'s /topics (round 6)', () => {
  it("counts the days, the world's or one topic's, and refuses a topic it does not know", async () => {
    const { data } = (await get('/api/v1/public/news-by-day?days=14&topic=Elections')).json()
    expect(data).toEqual({ days: 14, topic: 'elections', byDay: [{ day: '2026-11-09', reports: 18000, verified: 3500, serious: 900 }] })
    expect(calls[0]!.bindings).toEqual([14, 'elections'])
    expect(calls[0]!.sql).toContain('AND category::text = ?')
    calls.length = 0
    await get('/api/v1/public/news-by-day')
    expect(calls[0]!.bindings).toEqual([14])
    expect(calls[0]!.sql).not.toContain('category::text = ?')
    expect((await get('/api/v1/public/news-by-day?topic=gossip')).statusCode).toBe(400)
  })

  it("counts one topic's reports by country, with the total", async () => {
    const { data } = (await get('/api/v1/public/topic-countries?topic=health&days=3')).json()
    expect(data).toEqual({ topic: 'health', days: 3, total: 500, countries: [{ country: 'US', reports: 200, verified: 50 }] })
    expect(calls[0]!.bindings).toEqual([3, 'health'])
    expect((await get('/api/v1/public/topic-countries')).statusCode).toBe(400)
  })

  it("counts a country's reports by outlet and by language in one scan", async () => {
    const { data } = (await get('/api/v1/public/country-coverage?country=uk')).json()
    expect(data).toEqual({ country: 'GB', days: 7, total: 1000, verified: 300, outlets: [{ site: 'aljazeera.com', reports: 200, verified: 120 }], languages: [{ language: 'en', reports: 600 }] })
    expect(calls[0]!.bindings).toEqual([7, 'GB'])
    expect((await get('/api/v1/public/country-coverage?country=Sudan')).statusCode).toBe(400)
  })

  it("counts a region's topics over its countries, and refuses a region it does not know", async () => {
    const res = await get('/api/v1/public/topics?region=Africa')
    expect(res.json().data.region).toBe('africa')
    expect(calls[0]!.sql).toContain('AND country_code = ANY(?::bpchar[])')
    expect(calls[0]!.bindings.at(-1)).toEqual(expect.arrayContaining(['NG', 'EG', 'ZA']))
    expect((await get('/api/v1/public/topics?region=atlantis')).statusCode).toBe(400)
  })

  it('answers 503 when a count fails', async () => {
    fail = true
    for (const url of ['/api/v1/public/news-by-day', '/api/v1/public/topic-countries?topic=health', '/api/v1/public/country-coverage?country=SD']) {
      expect((await get(url)).statusCode).toBe(503)
    }
  })
})
