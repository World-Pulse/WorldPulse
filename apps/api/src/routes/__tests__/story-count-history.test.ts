/**
 * GET /api/v1/stories/:id/count-history (Dec 7, 2026): every WorldPulse Count a story has had, with when, recounted
 * from its reports' links (lib/story-count-history.ts), so a count quoted earlier can be checked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const h = vi.hoisted(() => ({
  sql: '',
  bindings: [] as unknown[],
  rows: [] as Array<Record<string, unknown>>,
  storyOf: null as string | null,
  // the story's page and first verification (GET /stories/:id reads them alike): the query and its answer
  page: null as Record<string, unknown> | null,
  pageSql: '',
  pageBindings: [] as unknown[],
}))

vi.mock('../../db/redis', () => ({
  redis: {
    get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'),
    set: vi.fn(async () => 'OK'), del: vi.fn(async () => 1),
  },
}))
vi.mock('../../middleware/auth', () => ({
  authenticate: (_req: unknown, _rep: unknown, done: () => void) => done(),
  optionalAuth: (_req: unknown, _rep: unknown, done: () => void) => done(),
}))
const mockDb = vi.hoisted(() => ({
  raw: async (sql: string, bindings: unknown[]) => {
    const g = globalThis as unknown as { __h: { sql: string; bindings: unknown[]; rows: unknown[] } }
    g.__h.sql = sql
    g.__h.bindings = bindings
    return { rows: g.__h.rows }
  },
}))
vi.mock('../../lib/long-query', () => ({ longQuery: vi.fn((_seconds: number, run: (trx: unknown) => unknown) => run(mockDb)) }))
vi.mock('../../db/postgres', () => ({
  db: Object.assign(
    vi.fn(() => ({ where: () => ({ first: async () => (h.storyOf ? { story_id: h.storyOf } : undefined) }) })),
    {
      schema: { hasColumn: vi.fn(async () => true) },
      raw: vi.fn(async (sql: string, bindings: unknown[]) => {
        h.pageSql = sql
        h.pageBindings = bindings
        return { rows: h.page ? [h.page] : [] }
      }),
    },
  ),
}))

import { registerStoryRoutes } from '../stories'
import { EVENT_TEMPLATE_SQL } from '../../lib/story-list'

const STORY = '11111111-1111-4111-8111-111111111111'
const SIGNAL = '22222222-2222-4222-8222-222222222222'

async function get(id: string) {
  const app = Fastify({ logger: false })
  await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
  return app.inject({ method: 'GET', url: `/api/v1/stories/${id}/count-history` })
}

describe('GET /api/v1/stories/:id/count-history', () => {
  beforeEach(() => {
    (globalThis as unknown as { __h: typeof h }).__h = h
    h.storyOf = STORY
    h.page = null
    h.pageSql = ''
    // newest first, as the query orders them
    h.rows = [
      { host: 'aljazeera.com', created_at: new Date('2026-12-07T20:00:00Z') },
      { host: 'apnews.com', created_at: '2026-12-07T10:00:00Z' },
      { host: 'aljazeera.com', created_at: '2026-12-05T09:00:00Z' },
    ]
  })

  it("gives each count the story has had from its reports' links, oldest first, and the count now", async () => {
    const res = await get(SIGNAL)
    expect(res.statusCode).toBe(200)
    const data = res.json().data
    expect(data).toMatchObject({
      storyId: STORY, measure: 'WorldPulse Count', countedHours: 48,
      // (at 10:00 on Dec 7 aljazeera.com left the two days as apnews.com came: the count stayed, so no point)
      points: [
        { at: '2026-12-05T09:00:00.000Z', outlets: 1, countries: 1 },
        { at: '2026-12-07T20:00:00.000Z', outlets: 2, countries: 2 },
      ],
      current: { at: '2026-12-07T20:00:00.000Z', outlets: 2, countries: 2 },
      method: 'https://world-pulse.io/how-we-count#worldpulse-count',
    })
    expect(data.note).toMatch(/until the next point/)
    // every link of every report of the story, as GET /stories/:id counts them
    expect(h.sql).toMatch(/CROSS JOIN LATERAL unnest\(s\.original_urls\) AS link\(url\)/)
    expect(h.sql).toMatch(/s\.status IN \('verified', 'pending'\) AND \(s\.story_id = \? OR s\.id = \?\)/)
    expect(h.bindings).toEqual(['^https?://([^/:?#]+)', '^www\\.', STORY, STORY])
  })

  it("gives the story's page, the link its citation gives, and the citation of its count now (Dec 12, 2026)", async () => {
    const PAGE = '33333333-3333-4333-8333-333333333333'
    h.page = { canonical_id: PAGE, first_verified: new Date('2026-12-07T11:00:00Z') }
    // a newer report from an outlet already counted: the count stays (no point), but it is counted up to it
    h.rows = [{ host: 'apnews.com', created_at: '2026-12-07T21:00:00Z' }, ...h.rows]
    const data = (await get(SIGNAL)).json().data
    expect(data.current).toEqual({ at: '2026-12-07T20:00:00.000Z', outlets: 2, countries: 2 })
    expect(data.url).toBe(`https://world-pulse.io/signals/${PAGE}`)
    expect(data.citation).toEqual({
      measure: 'WorldPulse Count', source: 'WorldPulse',
      text: expect.stringMatching(new RegExp(`^WorldPulse Count: 2 outlets in 2 countries \\(verified\\), as of [A-Z][a-z]{2} \\d{1,2}, \\d{4}, \\d{2}:\\d{2} UTC\\. Source: WorldPulse, https://world-pulse\\.io/signals/${PAGE}$`)),
      url: `https://world-pulse.io/signals/${PAGE}`,
      asOf: data.computedAt,
      // its newest report: where the two days counted end
      countedUpTo: '2026-12-07T21:00:00.000Z',
      history: `https://api.world-pulse.io/api/v1/stories/${STORY}/count-history`,
      method: 'https://world-pulse.io/how-we-count#worldpulse-count',
      credit: expect.stringMatching(/^Credit WorldPulse/),
      terms: 'https://world-pulse.io/terms',
    })
    // its first verified report whose headline isn't an event template, as GET /stories/:id picks it
    expect(h.pageSql).toMatch(/s\.status = 'verified' AND \(s\.story_id = \? OR s\.id = \?\)\s+ORDER BY \(s\.title ~ \?\) ASC, s\.created_at ASC, s\.id ASC LIMIT 1/)
    expect(h.pageSql).toMatch(/min\(s\.verified_at\)/)
    expect(h.pageBindings).toEqual([STORY, STORY, EVENT_TEMPLATE_SQL, STORY, STORY])
  })

  it('links the first report of a story with no verified report, and says it is not verified yet', async () => {
    const data = (await get(SIGNAL)).json().data
    expect(data.url).toBe(`https://world-pulse.io/signals/${STORY}`)
    expect(data.citation.text).toMatch(new RegExp(`^WorldPulse Count: 2 outlets in 2 countries \\(not verified yet\\), as of .+ UTC\\. Source: WorldPulse, https://world-pulse\\.io/signals/${STORY}$`))
  })

  it('answers 404 for a story with no reports, and 400 for a malformed id', async () => {
    h.rows = []
    expect((await get(SIGNAL)).statusCode).toBe(404)
    expect((await get('not-a-uuid')).statusCode).toBe(400)
  })
})
