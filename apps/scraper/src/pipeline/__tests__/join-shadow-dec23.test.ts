/**
 * The join-frequency shadow test (Dec 23, 2026; claude/join-frequency-test.md): when it runs, what it records, and
 * that it writes nothing to the stories.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const pushed: Array<[string, string]> = []
const sets: Array<[string, string]> = []
const multi = vi.fn(() => {
  const chain = {
    lpush: (k: string, v: string) => { pushed.push([k, v]); return chain },
    ltrim: () => chain, expire: () => chain,
    setex: (k: string, _t: number, v: string) => { sets.push([k, v]); return chain },
    exec: async () => [],
  }
  return chain
})
vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'), multi } }))
const raw = vi.fn()
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})
const joinStory = vi.fn(async () => 5)
vi.mock('../stories', () => ({ joinStory, ensureStoryIdColumn: vi.fn(async () => true) }))

const js = await import('../join-shadow')
const { MEANING_DIMS } = await import('../../lib/meaning-core')
import type { StoryMember } from '../correlate'

function dir(cos: number): Float32Array {
  const v = new Float32Array(MEANING_DIMS)
  v[0] = cos
  v[1] = Math.sqrt(1 - cos * cos)
  return v
}

describe('when a shadow run is due', () => {
  const at = (iso: string) => new Date(iso)
  it('runs in the hours between the real runs (every 3 hours from 00 UTC), not in theirs', () => {
    expect(js.shadowDue(at('2026-12-23T11:25:00Z'))).toBe(true)
    expect(js.shadowDue(at('2026-12-23T13:25:00Z'))).toBe(true)
    expect(js.shadowDue(at('2026-12-23T12:25:00Z'))).toBe(false)
    expect(js.shadowDue(at('2026-12-24T00:25:00Z'))).toBe(false)
  })
  it('skips the daily video hour (10 UTC) and stops after 48 hours', () => {
    expect(js.shadowDue(at('2026-12-23T10:25:00Z'))).toBe(false)
    expect(js.shadowDue(at('2026-12-25T10:25:00Z'))).toBe(false)
    expect(js.shadowDue(at('2026-12-25T14:25:00Z'))).toBe(true)
    expect(js.shadowDue(at('2026-12-25T16:25:00Z'))).toBe(false)
  })
})

describe('a shadow run', () => {
  beforeEach(() => { pushed.length = 0; sets.length = 0; joinStory.mockClear(); raw.mockClear() })
  const now = Date.parse('2026-12-23T11:25:00Z')
  const member = (id: string, story: string, lang: string, hoursAgo: number): StoryMember => ({
    id, story, title: `headline ${id}`, category: 'disaster', severity: 'high', source_id: `o-${id}`, location_name: null,
    lat: null, lng: null, published_at: new Date(now - hoursAgo * 3_600_000).toISOString(), reliability_score: 0.7, tags: [],
    language: lang, size: 2,
  })
  const members = [member('e1', 'S-en', 'en', 5), member('e2', 'S-en', 'en', 3), member('s1', 'S-es', 'es', 2), member('s2', 'S-es', 'es', 1)]
  const source = vi.fn(async (texts: string[]) => ({
    vectors: texts.map(t => (t.includes('e') && !t.includes('s') ? dir(1) : dir(0.9))), distinct: texts.length, cached: 0,
    computed: texts.length, loadMs: 1, computeMs: 1, skipped: null,
  }))

  it('records the joins by meaning it would make, with sizes and ages, and joins nothing', async () => {
    const r = await js.runJoinShadow({ members, source, now })
    expect(r.meaning).toBe(1)
    expect(joinStory).not.toHaveBeenCalled()
    expect(raw).not.toHaveBeenCalled()
    const [key, json] = pushed[0]!
    expect(key).toBe(js.JOIN_SHADOW_RUNS_KEY)
    const record = JSON.parse(json)
    expect(record).toMatchObject({ hours: 12, stories: 2, members: 4 })
    expect(record.meaning[0]).toMatchObject({ k: 'S-en|S-es', langs: 'en-es', a: { size: 2, ageH: 5 }, b: { size: 2, ageH: 2 } })
    expect(sets[0]![0]).toBe(js.JOIN_SHADOW_LAST_KEY)
    expect(JSON.parse(sets[0]![1])).toMatchObject({ stories: 2, meaning: 1 })
  })

  it('keeps a real run\'s pairs in one order, so the two can be matched', async () => {
    await js.recordRealJoins([['b', 'a']], [{ a: 'S-es', b: 'S-en' }], now)
    const [key, json] = pushed[0]!
    expect(key).toBe(js.JOIN_SHADOW_REAL_KEY)
    expect(JSON.parse(json)).toMatchObject({ words: ['a|b'], meaning: ['S-en|S-es'] })
    pushed.length = 0
    await js.recordRealJoins([['a', 'b']], [], js.JOIN_SHADOW_UNTIL + 7 * 3_600_000)
    expect(pushed).toHaveLength(0)
  })
})
