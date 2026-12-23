/**
 * Two events, two stories (Dec 13, 2026). Devon, 1:51 PM ET: "a count that combines two unrelated events gives people
 * and AI the wrong number to quote. I'd use that exact pair as a test: two separate pages, two separate counts, and two
 * separate citations." The scraper gives story f1be31aa's Colombian reports their own story (apps/scraper/src/pipeline/
 * story-split.ts; its test, story-split-dec13.test.ts, splits the story as it was that day). Here the API serves the
 * two: each story id its own page, its own outlets and count, and its own line to cite. The outlets are the two
 * stories' own as the split leaves them (cnnbrasil.com.br reported both events).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const MINE = 'f1be31aa-a1a3-4c41-bcd5-2c0fed6691e7'
const DRONE = '7635aea1-ff48-41fc-90fe-4d48b86b485a'
const MINE_OUTLETS = ['annahar.com', 'cnnbrasil.com.br', 'ctvnews.ca', 'geo.tv', 'haribhoomi.com', 'nst.com.my', 'nytimes.com', 'scmp.com',
  'skynewsarabia.com', 'thehindu.com']
const DRONE_OUTLETS = ['14ymedio.com', 'aljazeera.com', 'arise.tv', 'breakingbelizenews.com', 'breitbart.com', 'citizen.digital',
  'cnnbrasil.com.br', 'despacho505.com', 'dhakapost.com', 'dn.pt', 'elcomercio.com', 'elheraldo.hn', 'eluniversal.com.mx', 'english.news.cn',
  'globalpost.com', 'heraldo.es', 'lapatilla.com', 'laprensa.hn', 'lemonde.fr', 'lessentiel.lu', 'metropoles.com', 'noticias.uol.com.br',
  'opovo.com.br', 'prensa-latina.cu', 'primicias.ec', 'proceso.com.mx', 'proceso.hn', 'publico.pt', 'rts.ch', 'teledoce.com', 'teletica.com',
  'thefrontierpost.com', 'theguardian.com', 'tvn-2.com', 'www1.folha.uol.com.br']

const h = vi.hoisted(() => ({ asked: [] as string[] }))

vi.mock('../../db/redis', () => ({
  redis: {
    get: vi.fn(async () => null), mget: vi.fn(async (...keys: string[]) => keys.map(() => null)),
    setex: vi.fn(async () => 'OK'), set: vi.fn(async () => 'OK'), del: vi.fn(async () => 1),
  },
}))
vi.mock('../../middleware/auth', () => ({
  authenticate: (_req: unknown, _rep: unknown, done: () => void) => done(),
  optionalAuth: (_req: unknown, _rep: unknown, done: () => void) => done(),
}))
vi.mock('../../lib/story-headlines', () => ({ pinnedHeadlineId: () => null }))

/** Each story's reports as the story query returns them: the first and the last, each with the story's counts */
function rows(story: string): Array<Record<string, unknown>> {
  const mine = story === MINE
  const outlets = mine ? MINE_OUTLETS : DRONE_OUTLETS
  const first = mine
    ? { id: MINE, title: 'Militants take hostages at Barrick mining project in Pakistan', location_name: 'Pakistan', created_at: '2026-12-04T22:59:41Z' }
    : { id: DRONE, title: 'Presidente denuncia atentado a drone em meio à violência na Colômbia', location_name: 'Colombia', created_at: '2026-12-11T03:07:51Z' }
  const last = mine
    ? { id: '5d1c9a3e-1f2b-4c3d-8e4f-5a6b7c8d9e0f', title: 'هجوم مسلح على موقع تعدين في بلوشستان بباكستان واحتجاز رهائن', location_name: 'Pakistan', created_at: '2026-12-05T02:09:00Z' }
    : { id: 'a9e8d7c6-b5a4-4321-8fed-cba987654321', title: 'Motocicleta bomba deja 12 heridos en una estación de Policía en Colombia', location_name: 'Colombia', created_at: '2026-12-12T15:28:55Z' }
  const base = {
    status: 'verified', severity: 'high', category: 'conflict', reliability_score: '0.9', verified_at: null,
    total: mine ? 10 : 40, first_verified: first.created_at, outlets: outlets.length, outlet_names: outlets,
    canonical_id: first.id, newest: last.created_at,
  }
  return [
    { ...base, ...first, original_urls: [`https://${outlets[0]}/a`], position: 1, from_end: 2 },
    { ...base, ...last, original_urls: [`https://${outlets[1]}/b`], position: 2, from_end: 1 },
  ]
}

vi.mock('../../db/postgres', () => ({
  db: Object.assign(
    vi.fn(() => ({
      where: (_col: string, val: unknown) => ({ first: async () => ({ story_id: val === DRONE || String(val).startsWith('a9e8') ? DRONE : MINE }) }),
      whereIn: () => ({ select: async () => [] }),
    })),
    {
      schema: { hasColumn: vi.fn(async () => true) },
      raw: vi.fn(async (_sql: string, bindings: unknown[] = []) => {
        const story = String(bindings[0])
        h.asked.push(story)
        return { rows: story === MINE || story === DRONE ? rows(story) : [] }
      }),
    },
  ),
}))

import { registerStoryRoutes } from '../stories'

async function get(id: string) {
  const app = Fastify({ logger: false })
  await app.register(registerStoryRoutes, { prefix: '/api/v1/stories' })
  return app.inject({ method: 'GET', url: `/api/v1/stories/${id}` })
}

beforeEach(() => { h.asked = [] })

describe('the Pakistan mine and the Colombian drone attack, as two stories', () => {
  it('two pages, two counts, two citations', async () => {
    const mine = (await get(MINE)).json().data
    const drone = (await get(DRONE)).json().data
    // two pages
    expect(mine.storyId).toBe(MINE)
    expect(drone.storyId).toBe(DRONE)
    expect(mine.canonicalId).toBe(MINE)
    expect(drone.canonicalId).toBe(DRONE)
    // two counts, each of its own outlets
    expect(mine.outlets).toBe(10)
    expect(drone.outlets).toBe(35)
    expect(mine.outletNames).toEqual(MINE_OUTLETS)
    expect(mine.outletNames).not.toContain('teletica.com')
    expect(drone.outletNames).not.toContain('thehindu.com')
    // two citations: each its own page and its own count
    expect(mine.citation.url).toBe(`https://world-pulse.io/signals/${MINE}`)
    expect(drone.citation.url).toBe(`https://world-pulse.io/signals/${DRONE}`)
    expect(mine.citation.text).toMatch(/\b10 outlets\b/)
    expect(drone.citation.text).toMatch(/\b35 outlets\b/)
    expect(mine.citation.text).not.toBe(drone.citation.text)
    // each read under its own story id
    expect(new Set(h.asked)).toEqual(new Set([MINE, DRONE]))
  })
})
