/**
 * One story's page data, GET /api/v1/stories/:id. Its outlet count now reads
 * every report's links, as the home page's story list does: until Oct 11 it
 * read each report's first link only, so the Riyadh story said 51 outlets on
 * its signal page and 55 on the home page. It also lists the outlets, so the
 * number can be checked.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const h = vi.hoisted(() => ({
  sql: '',
  bindings: [] as unknown[],
  rows: [] as Array<Record<string, unknown>>,
  storyOf: null as string | null,
  // a report read on its own (the middle of a big story, Dec 8, 2026)
  reportSql: '',
  reportBindings: [] as unknown[],
  reportRows: [] as Array<Record<string, unknown>>,
  // each report's story, looked up before the stories are counted (Dec 15, 2026); from the rows when not given
  keySql: '',
  keyBindings: [] as unknown[],
  keys: null as Array<Record<string, unknown>> | null,
  // Redis keeps values only when a test says so (Dec 8, 2026: pages and counts kept 2 minutes)
  keep: false,
  store: new Map<string, string>(),
  // headlines pinned by hand (Dec 12, 2026: lib/story-headlines.ts), and the pinned report as the database has it
  pins: {} as Record<string, string>,
  pinned: null as Record<string, unknown> | null,
  // the reports' summaries, as the database has them (Dec 13, 2026: the headline rule's text under the headline)
  summaries: [] as Array<{ id: string; summary: string | null }>,
  // the kept totals served (Dec 18, 2026: phase 2 of the running totals)
  served: [] as Array<Record<string, unknown>>,
  servedBindings: [] as unknown[],
}))

vi.mock('../../db/redis', () => ({
  redis: {
    get: vi.fn(async (k: string) => (h.keep ? h.store.get(k) ?? null : null)),
    mget: vi.fn(async (...keys: string[]) => keys.map(k => (h.keep ? h.store.get(k) ?? null : null))),
    setex: vi.fn(async (k: string, _s: number, v: string) => { if (h.keep) h.store.set(k, v); return 'OK' }),
    set: vi.fn(async (k: string, v: string) => { if (h.store.has(k)) return null; h.store.set(k, v); return 'OK' }),
    del: vi.fn(async (k: string) => { h.store.delete(k); return 1 }),
  },
}))
vi.mock('../../middleware/auth', () => ({
  authenticate: (_req: unknown, _rep: unknown, done: () => void) => done(),
  optionalAuth: (_req: unknown, _rep: unknown, done: () => void) => done(),
}))
vi.mock('../../db/postgres', () => ({
  db: Object.assign(
    vi.fn(() => ({
      where: (_col: string, val: unknown) => ({
        first: async () => (h.pinned && val === h.pinned.id ? h.pinned : (h.storyOf ? { story_id: h.storyOf } : undefined)),
      }),
      whereIn: (_col: string, vals: unknown[]) => ({
        select: async () => h.summaries.filter(r => vals.includes(r.id)),
      }),
    })),
    {
      schema: { hasColumn: vi.fn(async () => true) },
      raw: vi.fn(async (sql: string, bindings: unknown[]) => {
        if (/AS position\s+FROM signals s/.test(sql)) {
          h.reportSql = sql
          h.reportBindings = bindings
          return { rows: h.reportRows }
        }
        if (/FROM pg_trigger/.test(sql)) return { rows: [{ tgenabled: 'O' }] }
        if (/FROM story_totals t\s+WHERE t\.story_key = ANY/.test(sql)) {
          h.servedBindings = bindings
          return { rows: h.served }
        }
        if (/AS story_key\s+FROM signals s WHERE s\.id = ANY/.test(sql)) {
          h.keySql = sql
          h.keyBindings = bindings
          const asked = (bindings[0] as string[]) ?? []
          return { rows: h.keys ?? h.rows.filter(r => asked.includes(String(r.id))).map(r => ({ id: r.id, story_key: r.story_id ?? r.id })) }
        }
        h.sql = sql
        h.bindings = bindings
        return { rows: h.rows }
      }),
    },
  ),
}))

vi.mock('../../lib/story-headlines', () => ({ pinnedHeadlineId: (id: string) => h.pins[id] ?? null }))

import { registerStoryRoutes } from '../stories'
import { setServingForTests } from '../../lib/story-totals'

beforeEach(() => {
  h.keep = false
  h.store.clear()
  h.reportSql = ''
  h.reportRows = []
  h.keySql = ''
  h.keyBindings = []
  h.keys = null
  h.pins = {}
  h.pinned = null
  h.summaries = []
  h.served = []
  h.servedBindings = []
  setServingForTests(false)
  delete process.env.STORY_TOTALS_SERVE
})

const STORY = '11111111-1111-4111-8111-111111111111'
const SIGNAL = '22222222-2222-4222-8222-222222222222'

function member(over: Record<string, unknown>): Record<string, unknown> {
  return {
    id: SIGNAL, title: 'Twelve killed in attack on airport in Riyadh', status: 'verified', severity: 'high',
    category: 'conflict', reliability_score: '0.9', location_name: 'Riyadh',
    original_urls: ['https://www.aljazeera.com/a', 'https://apnews.com/b'],
    created_at: '2026-10-10T15:00:00Z', verified_at: '2026-10-10T16:00:00Z',
    position: 1, from_end: 2, total: 2, first_verified: '2026-10-10T16:00:00Z',
    outlets: 3, outlet_names: ['aljazeera.com', 'apnews.com', 'cbsnews.com'],
    ...over,
  }
}

async function get(id: string) {
  const app = Fastify({ logger: false })
  await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
  return app.inject({ method: 'GET', url: `/api/v1/stories/${id}` })
}

describe('GET /api/v1/stories/:id', () => {
  beforeEach(() => {
    h.storyOf = STORY
    h.rows = [
      member({}),
      member({ id: '33333333-3333-4333-8333-333333333333', position: 2, from_end: 1, original_urls: ['https://www.bbc.co.uk/c'], created_at: '2026-10-10T15:30:00Z' }),
    ]
  })

  it('counts the outlets in every report\'s links and lists them A to Z', async () => {
    const res = await get(SIGNAL)
    expect(res.statusCode).toBe(200)
    const data = res.json().data
    expect(data).toMatchObject({ storyId: STORY, size: 2, outlets: 3, outletNames: ['aljazeera.com', 'apnews.com', 'cbsnews.com'] })
    expect(data.signals.map((s: { outlet: string }) => s.outlet)).toEqual(['aljazeera.com', 'bbc.co.uk'])
    // every link of every report, not just each report's first
    expect(h.sql).toMatch(/unnest\(s\.original_urls\)/)
    expect(h.sql).not.toMatch(/original_urls\[1\]/)
    expect(h.sql).toMatch(/array_agg\(host ORDER BY host\)/)
    // the story and its window go to Postgres as bindings, twice each scope
    expect(h.bindings.slice(0, 4)).toEqual([STORY, STORY, STORY, STORY])
    // then the event-template pattern its headline's order reads (leadOrderSql), the same for its canonical page
    // (Dec 7, 2026: the page its citation gives), and the first and latest reports; no report asked for (Dec 8, 2026:
    // the page is kept by story, and one from a big story's middle read on its own)
    expect(String(h.bindings[4])).toMatch(/^\^\(Public statement\|/)
    expect(String(h.bindings[5])).toMatch(/^\^\(Public statement\|/)
    expect(h.bindings.slice(6)).toEqual([10, 40, ''])
  })

  it('gives its WorldPulse Count as a line to cite, with when it was counted, its page and its count history (Dec 7, 2026)', async () => {
    const CANON = '99999999-9999-4999-8999-999999999999'
    h.rows = [member({ outlets: 3, newest: '2026-10-10T15:30:00Z', canonical_id: CANON })]
    const before = Date.now()
    const data = (await get(SIGNAL)).json().data
    expect(data.canonicalId).toBe(CANON)
    expect(data.citation).toMatchObject({
      measure: 'WorldPulse Count', source: 'WorldPulse',
      url: `https://world-pulse.io/signals/${CANON}`,
      countedUpTo: '2026-10-10T15:30:00.000Z',
      history: `https://api.world-pulse.io/api/v1/stories/${STORY}/count-history`,
      method: 'https://world-pulse.io/how-we-count#worldpulse-count',
      terms: 'https://world-pulse.io/terms',
    })
    // counted now: its time is the answer's
    expect(Date.parse(data.citation.asOf)).toBeGreaterThanOrEqual(before - 1000)
    // aljazeera.com and apnews.com are in the directory, from two countries; it is verified
    expect(data.citation.text).toMatch(/^WorldPulse Count: 3 outlets in 2 countries \(verified\), as of [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{2}:\d{2} UTC\. Source: WorldPulse, https:\/\/world-pulse\.io\/signals\/99999999-/)
    // the canonical page as /stories/outlets finds it: its first verified report with a real headline
    expect(h.sql).toMatch(/SELECT id::text FROM m WHERE status = 'verified'\s+ORDER BY \(title ~ \?\) ASC, created_at ASC, id ASC LIMIT 1\)\s+AS canonical_id/)
    // no verified report with a real headline: its first report's page (one link per story, whichever report is asked)
    h.rows = [member({ first_verified: null, canonical_id: null })]
    const plain = (await get(SIGNAL)).json().data
    expect(plain.canonicalId).toBeNull()
    expect(plain.citation.url).toBe(`https://world-pulse.io/signals/${STORY}`)
    expect(plain.citation.text).toContain('(not verified yet)')
  })

  it("counts the outlets of the story's last two days, and gives its whole life's count beside them (Oct 20, 2026)", async () => {
    h.rows = [
      member({ outlets: 4, outlet_names: ['c.com', 'd.com', 'e.com', 'f.com'], outlets_all: 143, first_at: '2026-10-10T15:00:00Z', newest: '2026-10-20T18:00:00Z' }),
    ]
    const data = (await get(SIGNAL)).json().data
    expect(data).toMatchObject({
      outlets: 4, outletNames: ['c.com', 'd.com', 'e.com', 'f.com'], outletsAll: 143, countedHours: 48,
      firstReportAt: '2026-10-10T15:00:00.000Z', latestReportAt: '2026-10-20T18:00:00.000Z',
    })
    // a website counts when one of its links came in the 48 hours up to the newest report
    expect(h.sql).toMatch(/bool_or\(l\.created_at >= n\.t - INTERVAL '48 hours'\) AS recent/)
    expect(h.sql).toMatch(/SELECT count\(\*\) FROM hosts WHERE recent/)
    // and never fewer since it began than in its last two days
    h.rows = [member({ outlets: 5, outlets_all: null })]
    expect((await get(SIGNAL)).json().data.outletsAll).toBe(5)
  })

  it("reads Postgres's text form of the names, and never counts fewer than it names", async () => {
    h.rows = [member({ outlets: null, outlet_names: '{aljazeera.com,apnews.com}' })]
    const data = (await get(SIGNAL)).json().data
    expect(data.outletNames).toEqual(['aljazeera.com', 'apnews.com'])
    expect(data.outlets).toBe(2)
  })

  it("says the story's country, how many countries its outlets are from, and its own country's (Nov 8, 2026)", async () => {
    h.rows = [member({
      story_country: 'PL', outlets: 4, outlet_names: ['aljazeera.com', 'defence24.com', 'notesfrompoland.com', 'reuters.com'],
      outlets_all: 5, outlet_names_all: ['aljazeera.com', 'defence24.com', 'notesfrompoland.com', 'reuters.com', 'tvp.info'],
    })]
    const data = (await get(SIGNAL)).json().data
    expect(data).toMatchObject({
      country: 'PL', outletCountries: 3, localOutlets: 2, localOutletNames: ['Defence24', 'Notes from Poland'],
    })
    expect(data.outletCountriesAll).toBeGreaterThanOrEqual(3)
    expect(data.localOutletsAll).toBeGreaterThanOrEqual(2)
    // the country most of its reports are in, read from every member
    expect(h.sql).toMatch(/mode\(\) WITHIN GROUP \(ORDER BY country_code\) FROM m/)
    expect(h.sql).toMatch(/country_code, created_at, verified_at/)
    // no country (or a stray code): no local outlets, the countries still counted
    h.rows = [member({ story_country: 'Poland' })]
    expect((await get(SIGNAL)).json().data).toMatchObject({ country: null, outletCountries: 2, localOutlets: 0, localOutletNames: [] })
  })

  it("gives the story's headline as the story list does: in English when one of its reports is (Dec 5, 2026)", async () => {
    h.rows = [member({ lead_id: '33333333-3333-4333-8333-333333333333', lead_title: 'US Army executes Fort Hood shooter Nidal Hasan by firing squad' })]
    expect((await get(SIGNAL)).json().data.lead).toEqual({ id: '33333333-3333-4333-8333-333333333333', title: 'US Army executes Fort Hood shooter Nidal Hasan by firing squad' })
    // read from its last two days, in the list's order: English, its most common language, then the recent
    expect(h.sql).toMatch(/lead AS \(/)
    expect(h.sql).toMatch(/WHERE r\.created_at >= n\.t - INTERVAL '48 hours'/)
    expect(h.sql).toContain("(r.language = 'en') DESC")
    expect(h.sql.indexOf("(r.language = 'en') DESC")).toBeLessThan(h.sql.indexOf("(r.created_at >= n.t - INTERVAL '6 hours') DESC"))
    h.rows = [member({})]
    expect((await get(SIGNAL)).json().data.lead).toBeNull()
  })

  it("gives its latest headline for the page's Latest update: its lead when verified and a real headline, tidied (Dec 12, 2026)", async () => {
    const LEAD = '33333333-3333-4333-8333-333333333333'
    h.rows = [member({ lead_id: LEAD, lead_title: 'What The Princess Diana Revenge Dress Buyer Plans To Do With It | apnews.com', lead_verified: true })]
    const d = (await get(SIGNAL)).json().data
    expect(d.latest).toEqual({ id: LEAD, title: 'What The Princess Diana Revenge Dress Buyer Plans To Do With It' })
    // the lead itself as the story list gives it, untouched; and no headline: nothing pinned
    expect(d.lead).toEqual({ id: LEAD, title: 'What The Princess Diana Revenge Dress Buyer Plans To Do With It | apnews.com' })
    expect(d.headline).toBeNull()
    expect(h.sql).toMatch(/SELECT r\.id::text AS id, r\.title, \(r\.status = 'verified'\) AS verified/)
    expect(h.sql).toMatch(/\(SELECT verified FROM lead\)\s+AS lead_verified/)
    // a lead not verified yet, or GDELT's "<event> in <place>", is no latest headline
    h.rows = [member({ lead_id: LEAD, lead_title: 'Buyer revealed', lead_verified: false })]
    expect((await get(SIGNAL)).json().data.latest).toBeNull()
    h.rows = [member({ lead_id: LEAD, lead_title: 'Protest in Riyadh', lead_verified: true })]
    expect((await get(SIGNAL)).json().data.latest).toBeNull()
  })

  it('leads a pinned story\'s page with its pinned report: verified, one of its reports, a real headline (Dec 12, 2026)', async () => {
    const PIN = '44444444-4444-4444-8444-444444444444'
    h.storyOf = STORY
    h.pins = { [STORY]: PIN }
    h.pinned = {
      id: PIN, status: 'verified', story_id: STORY,
      title: 'Princess Diana’s ‘revenge dress’ sells for record $7.2 million at auction | aljazeera.com',
      summary: 'The dress sold at auction on Wednesday for just under $7.2 million including commission.',
    }
    h.rows = [member({})]
    expect((await get(SIGNAL)).json().data.headline).toEqual({
      id: PIN, title: 'Princess Diana’s ‘revenge dress’ sells for record $7.2 million at auction',
      summary: 'The dress sold at auction on Wednesday for just under $7.2 million including commission.', by: 'pinned',
    })
    // not verified, or another story's report: the page keeps its own headline
    h.pinned = { ...h.pinned, status: 'pending' }
    expect((await get(SIGNAL)).json().data.headline).toBeNull()
    h.pinned = { ...h.pinned, status: 'verified', story_id: '55555555-5555-4555-8555-555555555555' }
    expect((await get(SIGNAL)).json().data.headline).toBeNull()
  })

  // Dec 13, 2026 (Devon, 10:57 AM, item 9: "The held story-headline fix, turned into a tested rule"; lib/main-headline.ts)
  it("leads every story's page with the headline most of its reports agree on, never a follow-up, a pin first", async () => {
    const id = (n: number) => `66666666-6666-4666-8666-${String(n).padStart(12, '0')}`
    const at = (n: number) => `2026-12-12T${String(n).padStart(2, '0')}:00:00Z`
    // its page: its first verified report, in Russian (the Serbia blasts story's, Dec 13)
    h.rows = [
      member({ id: SIGNAL, title: 'СМИ: на заводе неподалеку от Белграда прогремели взрывы', language: 'ru', created_at: at(0), canonical_id: SIGNAL,
        lead_id: id(9), lead_title: 'Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800', lead_verified: true }),
      member({ id: id(1), title: "Massive blasts rock Serbia's Belgrade in defense factory explosion", language: 'en', created_at: at(1) }),
      member({ id: id(2), title: 'Blasts at Serbian explosives plant kill 11, injure more than 1,700', language: 'en', created_at: at(2) }),
      member({ id: id(3), title: 'Death toll from Serbian explosives factory blasts rises to 13', language: 'en', created_at: at(3) }),
      member({ id: id(9), title: 'Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800', language: 'en', created_at: at(9) }),
      member({ id: id(10), title: 'Serbia factory blast: What we know and why it matters', language: 'en', created_at: at(10) }),
      member({ id: id(11), title: 'Pope prays for victims of devastating blast in Belgrade explosives factory', language: 'en', created_at: at(11) }),
    ]
    const d = (await get(SIGNAL)).json().data
    // the main event in the words the most reports share; not the follow-ups, newest though they are. Its article has
    // no summary in the database, so none: never the page's own, in Russian
    expect(d.headline).toMatchObject({ id: id(3), title: 'Death toll from Serbian explosives factory blasts rises to 13', by: 'rule', summary: null })
    expect(d.latest).toEqual({ id: id(9), title: 'Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800' })
    // its address and citation stay the page's own
    expect(d.citation.url).toBe(`https://world-pulse.io/signals/${SIGNAL}`)
    // a close second that has a summary leads instead, with its summary; a far one doesn't
    h.summaries = [{ id: id(1), summary: 'Several powerful explosions rocked a defense factory near Belgrade on Friday night.' }]
    const close = (await get(SIGNAL)).json().data.headline
    if (close.id === id(1)) expect(close.summary).toMatch(/^Several powerful explosions/)
    else expect(close).toMatchObject({ id: id(3), summary: null })
    h.summaries = [{ id: id(3), summary: 'The death toll rose to 13.' }]
    expect((await get(SIGNAL)).json().data.headline).toMatchObject({ id: id(3), summary: 'The death toll rose to 13.' })
    h.summaries = []
    // a pin comes first
    const PIN = id(1)
    h.storyOf = STORY
    h.pins = { [STORY]: PIN }
    h.pinned = { id: PIN, status: 'verified', story_id: STORY, title: "Massive blasts rock Serbia's Belgrade in defense factory explosion", summary: null }
    expect((await get(SIGNAL)).json().data.headline).toMatchObject({ id: PIN, by: 'pinned' })
  })

  it('answers 404 for a story with no reports, and 400 for a malformed id', async () => {
    h.rows = []
    expect((await get(SIGNAL)).statusCode).toBe(404)
    expect((await get('not-a-uuid')).statusCode).toBe(400)
  })
  it("keeps a story's page 2 minutes, by story: the pages of its other reports are served from it (Dec 8, 2026)", async () => {
    h.keep = true
    const OTHER = '33333333-3333-4333-8333-333333333333'
    const first = await get(SIGNAL)
    expect(first.statusCode).toBe(200)
    expect(h.store.has(`stories:page:v1:${STORY}`)).toBe(true)
    h.sql = ''
    const second = await get(OTHER)
    expect(second.json().data).toEqual(first.json().data)
    expect(h.sql).toBe('')   // not asked again
    // a story with no reports is kept as none too: 404 again, without asking
    h.storyOf = null
    h.rows = []
    const NONE = '44444444-4444-4444-8444-444444444444'
    expect((await get(NONE)).statusCode).toBe(404)
    h.sql = ''
    expect((await get(NONE)).statusCode).toBe(404)
    expect(h.sql).toBe('')
  })

  it('puts a report from the middle of a big story in its place, read on its own (Dec 8, 2026)', async () => {
    // a story of 60 reports: its page holds the first 10 and the latest 40
    const idAt = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    const at = (n: number) => new Date(Date.UTC(2026, 9, 10, 0, n)).toISOString()
    h.rows = [...Array.from({ length: 10 }, (_, i) => i + 1), ...Array.from({ length: 40 }, (_, i) => i + 21)]
      .map(n => member({ id: idAt(n), position: n, from_end: 61 - n, total: 60, created_at: at(n) }))
    h.reportRows = [member({ id: idAt(15), position: '15', created_at: at(15), original_urls: ['https://www.reuters.com/x'] })]
    const data = (await get(idAt(15))).json().data
    expect(data.size).toBe(60)
    expect(data.signals).toHaveLength(51)
    expect(data.signals.slice(8, 13).map((m: { position: number }) => m.position)).toEqual([9, 10, 15, 21, 22])
    expect(data.signals[10]).toMatchObject({ id: idAt(15), outlet: 'reuters.com', position: 15, createdAt: at(15) })
    // its place among the story's reports, oldest first, as the page counts them
    expect(h.reportSql).toMatch(/\(o\.created_at, o\.id\) < \(s\.created_at, s\.id\)/)
    expect(h.reportSql).toMatch(/o\.status IN \('verified', 'pending'\)/)
    expect(h.reportBindings).toEqual([STORY, STORY, idAt(15), STORY, STORY])
    // one of the page's own reports isn't read again
    h.reportSql = ''
    expect((await get(idAt(3))).json().data.signals).toHaveLength(50)
    expect(h.reportSql).toBe('')
    // not one of the story's reports: the page as it is
    h.reportRows = []
    expect((await get(idAt(16))).json().data.signals).toHaveLength(50)
  })
})

describe('GET /api/v1/stories/outlets', () => {
  it("answers each signal's story size and outlets, counted like the story page", async () => {
    h.rows = [{ id: SIGNAL, story_id: STORY, size: 33, outlets: 12, outlets_all: 40, first_at: new Date('2026-10-10T15:00:00Z'), verified: true }]
    const res = await get(`outlets?ids=${SIGNAL},not-an-id,${SIGNAL}`)
    expect(res.statusCode).toBe(200)
    expect(res.json().data.stories[SIGNAL]).toMatchObject({ storyId: STORY, size: 33, outlets: 12, outletsAll: 40, firstReportAt: '2026-10-10T15:00:00.000Z', verified: true })
    expect(Object.keys(res.json().data.stories)).toEqual([SIGNAL])
    // a story whose first report the database didn't give
    h.rows = [{ id: SIGNAL, story_id: STORY, size: 1, outlets: 2, outlets_all: 2, verified: false }]
    expect((await get(`outlets?ids=${SIGNAL}`)).json().data.stories[SIGNAL].firstReportAt).toBeNull()
    // only well-formed ids, once each, looked up as one array value; then each story counted once (Dec 15, 2026)
    expect(h.keyBindings[0]).toEqual([SIGNAL])
    expect(h.bindings[0]).toEqual([STORY])
    expect(h.bindings.slice(1, 7)).toEqual(['^https?://([^/:?#]+)', '^www\\.', '^https?://([^/:?#]+)', '^www\\.', '^https?://([^/:?#]+)', '^www\\.'])
    expect(String(h.bindings[7])).toMatch(/^\^\(Public statement\|/)   // the canonical page has a real headline
    // the count covers the story's last two days (lib/story-window.ts), and outlets_all its whole life
    expect(h.sql).toMatch(/FILTER \(WHERE m\.created_at >= f\.newest - INTERVAL '48 hours'\)/)
    expect(h.sql).toMatch(/unnest\(m\.original_urls\)/)
    expect(h.sql).toMatch(/m\.story_id = a\.story_key OR m\.id = a\.story_key/)   // lib/story-counts.ts (shared with the story totals)
    expect(h.sql).toMatch(/bool_or\(m\.status = 'verified'\)/)
  })

  it('says how many countries the outlets are from (Nov 8, 2026), left out when none is known', async () => {
    h.rows = [{ id: SIGNAL, story_id: STORY, size: 3, outlets: 3, outlets_all: 3, verified: true, hosts: '{aljazeera.com,defence24.com,unknown-site.example}' }]
    expect((await get(`outlets?ids=${SIGNAL}`)).json().data.stories[SIGNAL].countries).toBe(2)
    h.rows = [{ id: SIGNAL, story_id: STORY, size: 1, outlets: 1, outlets_all: 1, verified: false, hosts: ['unknown-site.example'] }]
    expect((await get(`outlets?ids=${SIGNAL}`)).json().data.stories[SIGNAL]).not.toHaveProperty('countries')
    expect(h.sql).toMatch(/array_agg\(DISTINCT/)
  })

  it("names the story's canonical page: its first verified report with a real headline (Nov 8, 2026)", async () => {
    const CANON = '99999999-9999-4999-8999-999999999999'
    h.rows = [{ id: SIGNAL, story_id: STORY, size: 33, outlets: 12, outlets_all: 40, verified: true, canonical_id: CANON }]
    expect((await get(`outlets?ids=${SIGNAL}`)).json().data.stories[SIGNAL].canonicalId).toBe(CANON)
    expect(h.sql).toMatch(/LEFT JOIN LATERAL \(/)
    expect(h.sql).toMatch(/m\.status = 'verified'\s+ORDER BY \(m\.title ~ \?\) ASC, m\.created_at ASC, m\.id ASC\s+LIMIT 1/)
    // a story with no verified report has none
    h.rows = [{ id: SIGNAL, story_id: STORY, size: 1, outlets: 1, outlets_all: 1, verified: false, canonical_id: null }]
    expect((await get(`outlets?ids=${SIGNAL}`)).json().data.stories[SIGNAL]).not.toHaveProperty('canonicalId')
  })

  it('gives each story its WorldPulse Count to cite, as of when it was counted, with its page (Dec 7, 2026)', async () => {
    const CANON = '99999999-9999-4999-8999-999999999999'
    const OTHER = '44444444-4444-4444-8444-444444444444'
    h.rows = [
      { id: SIGNAL, story_id: STORY, size: 33, outlets: 12, outlets_all: 40, verified: true, canonical_id: CANON, newest: new Date('2026-12-07T21:05:00Z'), hosts: ['aljazeera.com', 'apnews.com'] },
      { id: OTHER, story_id: OTHER, size: 1, outlets: 1, outlets_all: 1, verified: false, canonical_id: null, newest: null },
    ]
    const stories = (await get(`outlets?ids=${SIGNAL},${OTHER}`)).json().data.stories
    // one time for the whole answer
    expect(stories[SIGNAL].countedAt).toBe(stories[OTHER].countedAt)
    expect(stories[SIGNAL].latestReportAt).toBe('2026-12-07T21:05:00.000Z')
    expect(stories[SIGNAL].citation).toMatchObject({
      url: `https://world-pulse.io/signals/${CANON}`, asOf: stories[SIGNAL].countedAt, countedUpTo: '2026-12-07T21:05:00.000Z',
      history: `https://api.world-pulse.io/api/v1/stories/${STORY}/count-history`,
    })
    expect(stories[SIGNAL].citation.text).toMatch(/^WorldPulse Count: 12 outlets in 2 countries \(verified\), as of /)
    // not verified: its own page (the page's canonical address, storyCanonicalPath)
    expect(stories[OTHER].latestReportAt).toBeNull()
    expect(stories[OTHER].citation.url).toBe(`https://world-pulse.io/signals/${OTHER}`)
    expect(stories[OTHER].citation.text).toMatch(/^WorldPulse Count: 1 outlet \(not verified yet\), as of /)
    expect(h.sql).toMatch(/f\.first_at, f\.newest, o\.outlets/)
  })

  it('answers an empty list without asking the database', async () => {
    h.sql = ''
    const res = await get('outlets?ids=nope')
    expect(res.json().data.stories).toEqual({})
    expect(h.sql).toBe('')
  })
  it("keeps each report's counts and each story's 2 minutes, and counts only the stories not kept (Dec 8 and 15, 2026)", async () => {
    h.keep = true
    const OTHER = '33333333-3333-4333-8333-333333333333'
    const NONE = '44444444-4444-4444-8444-444444444444'
    h.rows = [{ id: SIGNAL, story_id: STORY, size: 33, outlets: 12, outlets_all: 40, verified: true }]
    await get(`outlets?ids=${SIGNAL},${NONE}`)
    expect(h.store.get(`stories:outlets:v1:${NONE}`)).toBe('null')   // no story to count: kept as none
    expect(JSON.parse(h.store.get(`stories:outlets:story:v1:${STORY}`) ?? 'null')).toMatchObject({ storyId: STORY, outlets: 12 })
    // another report of the same story: looked up, then answered from its story's kept count, nothing counted again
    h.sql = ''
    h.rows = [{ id: OTHER, story_id: STORY, size: 33, outlets: 12, outlets_all: 40, verified: true }]
    const res = await get(`outlets?ids=${SIGNAL},${OTHER.toUpperCase()},${NONE}`)
    expect(Object.keys(res.json().data.stories).sort()).toEqual([SIGNAL, OTHER].sort())
    expect(res.json().data.stories[SIGNAL]).toMatchObject({ storyId: STORY, size: 33, outlets: 12, outletsAll: 40 })
    expect(res.json().data.stories[OTHER]).toMatchObject({ storyId: STORY, size: 33, outlets: 12, outletsAll: 40 })
    expect(h.keyBindings[0]).toEqual([OTHER])   // only the report not kept was looked up
    expect(h.sql).toBe('')
    // every one kept: nothing asked of the database at all
    h.keySql = ''
    expect(Object.keys((await get(`outlets?ids=${OTHER},${SIGNAL}`)).json().data.stories)).toHaveLength(2)
    expect(h.keySql).toBe('')
    expect(h.sql).toBe('')
  })

  it('counts each story once, however many of its reports are asked (Dec 15, 2026)', async () => {
    // until then each report asked counted its whole story again: 20 of the Serbia story's took over 5 seconds
    const OTHER = '33333333-3333-4333-8333-333333333333'
    const ALONE = '55555555-5555-4555-8555-555555555555'
    h.keys = [{ id: SIGNAL, story_key: STORY }, { id: OTHER, story_key: STORY }, { id: ALONE, story_key: ALONE }]
    h.rows = [
      { story_id: STORY, size: 1166, outlets: 702, outlets_all: 900, verified: true },
      { story_id: ALONE, size: 1, outlets: 1, outlets_all: 1, verified: false },
    ]
    const stories = (await get(`outlets?ids=${SIGNAL},${OTHER},${ALONE}`)).json().data.stories
    expect(h.keyBindings[0]).toEqual([SIGNAL, OTHER, ALONE])
    expect(h.bindings[0]).toEqual([STORY, ALONE])   // two stories, each counted once
    expect(h.sql).toMatch(/SELECT DISTINCT u\.story_key AS id, u\.story_key FROM unnest\(\?::uuid\[\]\) AS u\(story_key\)/)
    expect(stories[SIGNAL]).toMatchObject({ storyId: STORY, size: 1166, outlets: 702, outletsAll: 900, verified: true })
    expect(stories[OTHER]).toEqual(stories[SIGNAL])
    expect(stories[ALONE]).toMatchObject({ storyId: ALONE, size: 1, outlets: 1, verified: false })
    // a report the database doesn't have: left out, and nothing counted for it
    h.keys = []
    h.sql = ''
    expect((await get(`outlets?ids=${SIGNAL}`)).json().data.stories).toEqual({})
    expect(h.sql).toBe('')
  })

  it('answers a story from its kept totals when they are up to date, and counts only the others live (Dec 18, 2026)', async () => {
    const ALONE = '55555555-5555-4555-8555-555555555555'
    const CANON = '99999999-9999-4999-8999-999999999999'
    const keptStory = { id: STORY, story_id: STORY, size: 1166, outlets: 702, outlets_all: 900, verified: true, canonical_id: CANON,
      first_at: new Date('2026-12-10T08:00:00Z'), newest: new Date('2026-12-17T21:05:00Z'), hosts: ['aljazeera.com', 'apnews.com'] }
    setServingForTests(true)
    h.keys = [{ id: SIGNAL, story_key: STORY }, { id: ALONE, story_key: ALONE }]
    h.served = [keptStory]
    h.rows = [{ story_id: ALONE, size: 1, outlets: 1, outlets_all: 1, verified: false }]
    const stories = (await get(`outlets?ids=${SIGNAL},${ALONE}`)).json().data.stories
    expect(h.servedBindings[0]).toEqual([STORY, ALONE])   // the kept totals asked first, by story
    expect(h.bindings[0]).toEqual([ALONE])                // only the story without up-to-date totals counted live
    expect(stories[SIGNAL]).toMatchObject({ storyId: STORY, size: 1166, outlets: 702, outletsAll: 900, verified: true,
      canonicalId: CANON, firstReportAt: '2026-12-10T08:00:00.000Z', latestReportAt: '2026-12-17T21:05:00.000Z', countries: 2 })
    expect(stories[SIGNAL].citation.text).toMatch(/^WorldPulse Count: 702 outlets in 2 countries \(verified\), as of /)
    expect(stories[ALONE]).toMatchObject({ storyId: ALONE, size: 1, outlets: 1, verified: false })
    expect(stories[SIGNAL].countedAt).toBe(stories[ALONE].countedAt)
    // every story up to date: nothing counted live
    h.sql = ''
    h.served = [keptStory, { id: ALONE, story_id: ALONE, size: 1, outlets: 1, outlets_all: 1, verified: false, hosts: [] }]
    expect(Object.keys((await get(`outlets?ids=${SIGNAL},${ALONE}`)).json().data.stories).sort()).toEqual([SIGNAL, ALONE].sort())
    expect(h.sql).toBe('')
    // STORY_TOTALS_SERVE=off: both counted live, as before
    process.env.STORY_TOTALS_SERVE = 'off'
    h.servedBindings = []
    await get(`outlets?ids=${SIGNAL},${ALONE}`)
    expect(h.servedBindings).toEqual([])
    expect(h.bindings[0]).toEqual([STORY, ALONE])
  })

})
