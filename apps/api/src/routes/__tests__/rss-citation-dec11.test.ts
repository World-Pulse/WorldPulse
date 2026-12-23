/**
 * The feeds carry each story's WorldPulse Count with its time and the line to cite it by (Dec 11, 2026; Devon,
 * 12:17 PM: "Ok to proceed" to a citation line in the feeds, worded as a request; "credit required" waits for the
 * attorney). Until then they gave only the report's own source_count, with no time and no citation.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const h = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  outlets: { status: 200, stories: {} as Record<string, unknown> },
  asked: [] as Array<{ ids: string; client: unknown }>,
}))

vi.mock('../../db/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn(async () => ({ rows: [] })) }) }))
vi.mock('../../db/redis', () => ({
  redis: { get: vi.fn(async () => null), set: vi.fn(async () => 'OK'), setex: vi.fn(async () => 'OK'), del: vi.fn(async () => 1) },
}))
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../lib/stories', () => ({ signalsHaveStoryIds: async () => true }))
vi.mock('../../lib/long-query', () => ({ longQuery: async (_s: number, run: (trx: unknown) => unknown) => run({ raw: async () => ({ rows: h.rows }) }) }))

import { registerRssRoutes, feedCount } from '../rss'

const REPORT = '11111111-2222-4333-8444-555555555555'
const STORY = '99999999-2222-4333-8444-555555555555'
const CITATION = {
  text: `WorldPulse Count: 12 outlets in 5 countries (verified), as of Dec 11, 2026, 17:30 UTC. Source: WorldPulse, https://world-pulse.io/signals/${REPORT}`,
  url: `https://world-pulse.io/signals/${REPORT}`,
  asOf: '2026-12-11T17:30:00.000Z',
  history: `https://api.world-pulse.io/api/v1/stories/${STORY}/count-history`,
}
const TAGGED = `https://world-pulse.io/signals/${REPORT}?utm_source=rss`

async function build() {
  const app = Fastify({ logger: false })
  // GET /stories/outlets as the story routes answer it (routes/stories.ts)
  app.get('/api/v1/stories/outlets', async (req, reply) => {
    h.asked.push({ ids: String((req.query as { ids?: string }).ids), client: req.headers['x-worldpulse-client'] })
    return reply.code(h.outlets.status).send({ success: h.outlets.status === 200, data: { stories: h.outlets.stories } })
  })
  await app.register(registerRssRoutes, { prefix: '/api/v1/rss' })
  return app
}

describe('the feeds give each story\'s WorldPulse Count with its time', () => {
  beforeEach(() => {
    h.asked.length = 0
    h.rows = [{
      id: STORY, report_id: REPORT.toUpperCase(), title: 'Strike on Kharkiv', summary: 'Russian drones hit Kharkiv overnight.',
      category: 'conflict', severity: 'high', reliability_score: '0.81', location_name: 'Kharkiv, Ukraine', country_code: 'UA',
      source_url: 'https://kyivindependent.com/x', source_count: 3, created_at: '2026-12-11T09:00:00.000Z', updated_at: '2026-12-11T17:00:00.000Z',
    }]
    h.outlets = { status: 200, stories: { [REPORT]: { storyId: STORY, outlets: 12, countries: 5, verified: true, citation: CITATION } } }
  })

  it('in the Atom feed: the count as data, the line to cite it by, and what WorldPulse asks', async () => {
    const res = await (await build()).inject({ method: 'GET', url: '/api/v1/rss/signals.xml' })
    expect(res.statusCode).toBe(200)
    const xml = res.body
    // asked by the row's own report, as the story pages ask, under the feeds' own key
    expect(h.asked).toEqual([{ ids: REPORT, client: 'feeds' }])
    expect(xml).toContain(`<wp:worldpulseCount xmlns:wp="https://world-pulse.io/ns/1.0" outlets="12" countries="5" verified="true" asOf="2026-12-11T17:30:00.000Z" method="https://world-pulse.io/how-we-count#worldpulse-count" history="${CITATION.history}">12</wp:worldpulseCount>`)
    // the citation's link carries the feed's tag, as the item's own link does
    expect(xml).toContain(`<wp:citation xmlns:wp="https://world-pulse.io/ns/1.0">WorldPulse Count: 12 outlets in 5 countries (verified), as of Dec 11, 2026, 17:30 UTC. Source: WorldPulse, ${TAGGED.replace('&', '&amp;')}</wp:citation>`)
    expect(xml).toContain(`<content type="text">Russian drones hit Kharkiv overnight.\n\nCite as: WorldPulse Count: 12 outlets in 5 countries (verified), as of Dec 11, 2026, 17:30 UTC. Source: WorldPulse, ${TAGGED}</content>`)
    expect(xml).toContain('<wp:credit>Credit WorldPulse and link to the story&apos;s page when you use its counts, as WorldPulse&apos;s terms ask.</wp:credit>')
    // the report's own source count stays as it was
    expect(xml).toContain('<wp:sourceCount xmlns:wp="https://world-pulse.io/ns/1.0">3</wp:sourceCount>')
    // asked for, not demanded: "credit required" waits for the terms
    expect(xml).not.toMatch(/required|must/i)
  })

  it('in the JSON feed: content with the line to cite, and the count and citation in _worldpulse', async () => {
    const res = await (await build()).inject({ method: 'GET', url: '/api/v1/rss/signals.json' })
    expect(res.statusCode).toBe(200)
    const feed = res.json() as { items: Array<Record<string, unknown>>; _worldpulse: Record<string, unknown> }
    const item = feed.items[0]!
    expect(item.summary).toBe('Russian drones hit Kharkiv overnight.')
    expect(item.content_text).toBe(`Russian drones hit Kharkiv overnight.\n\nCite as: WorldPulse Count: 12 outlets in 5 countries (verified), as of Dec 11, 2026, 17:30 UTC. Source: WorldPulse, ${TAGGED}`)
    expect(item._worldpulse).toMatchObject({
      source_count: 3,
      worldpulse_count: { outlets: 12, countries: 5, verified: true, as_of: '2026-12-11T17:30:00.000Z', method: 'https://world-pulse.io/how-we-count#worldpulse-count', history: CITATION.history },
      citation: { url: TAGGED, as_of: '2026-12-11T17:30:00.000Z', credit: expect.stringContaining('Credit WorldPulse') },
    })
    expect(feed._worldpulse.credit).toBe("Credit WorldPulse and link to the story's page when you use its counts, as WorldPulse's terms ask.")
    expect(res.body).not.toMatch(/required|must/i)
  })

  it('goes out as before when the counts can\'t be had', async () => {
    h.outlets = { status: 500, stories: {} }
    const app = await build()
    const xml = (await app.inject({ method: 'GET', url: '/api/v1/rss/signals.xml' })).body
    expect(xml).toContain('<title>Strike on Kharkiv</title>')
    expect(xml).not.toContain('<wp:worldpulseCount')
    expect(xml).not.toContain('<content')
    const item = ((await app.inject({ method: 'GET', url: '/api/v1/rss/signals.json' })).json() as { items: Array<Record<string, unknown>> }).items[0]!
    expect(item.content_text).toBe('Russian drones hit Kharkiv overnight.')
    expect(item._worldpulse).toMatchObject({ worldpulse_count: null, citation: null })
  })

  it('takes only a count that comes with its time and its line to cite', () => {
    expect(feedCount({ outlets: 12, citation: CITATION })).toMatchObject({ outlets: 12, countries: null, verified: false, url: TAGGED })
    expect(feedCount({ outlets: 0, citation: CITATION })).toBeNull()
    expect(feedCount({ outlets: 12 })).toBeNull()
    expect(feedCount({ outlets: 12, citation: { ...CITATION, asOf: 'now' } })).toBeNull()
    expect(feedCount({ outlets: 12, citation: { ...CITATION, text: '12 outlets' } })).toBeNull()
    // a link already tagged stays as it is
    expect(feedCount({ outlets: 12, citation: { ...CITATION, url: TAGGED, text: CITATION.text.replace(CITATION.url, TAGGED) } })?.text).toContain(TAGGED)
  })
})
