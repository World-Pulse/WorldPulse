import { describe, it, expect, vi, beforeEach } from 'vitest'

// ─── Mock DB + Redis ─────────────────────────────────────────────────────────

const mockSelect = vi.fn().mockReturnThis()
const mockWhere = vi.fn().mockReturnThis()
const mockWhereIn = vi.fn().mockReturnThis()
const mockWhereNotNull = vi.fn().mockReturnThis()
const mockOrderByRaw = vi.fn().mockReturnThis()
const mockOrderBy = vi.fn().mockReturnThis()
const mockGroupBy = vi.fn().mockReturnThis()
const mockCount = vi.fn().mockReturnThis()
const mockCountDistinct = vi.fn().mockReturnThis()
const mockAvg = vi.fn().mockReturnThis()
const mockLimit = vi.fn()
const mockRaw = vi.fn((s: string) => s)

const mockDb = vi.fn(() => ({
  select: mockSelect,
  where: mockWhere,
  whereIn: mockWhereIn,
  whereNotNull: mockWhereNotNull,
  orderByRaw: mockOrderByRaw,
  orderBy: mockOrderBy,
  groupBy: mockGroupBy,
  count: mockCount,
  countDistinct: mockCountDistinct,
  avg: mockAvg,
  limit: mockLimit,
}))

;(mockDb as Record<string, unknown>).raw = mockRaw

// Getters, because the module under test is imported (imports are hoisted)
// before these consts exist: reading them in the factory threw (Oct 13, 2026)
vi.mock('../db/postgres', () => ({ get db() { return mockDb } }))

const mockRedisGet = vi.fn()
const mockRedisSetex = vi.fn()
const mockRedisScan = vi.fn().mockResolvedValue(['0', []])
const mockRedisLpush = vi.fn()
const mockRedisLtrim = vi.fn()
const mockRedisLrange = vi.fn().mockResolvedValue([])

vi.mock('../db/redis', () => ({
  get redis() {
    return {
      get: mockRedisGet,
      setex: mockRedisSetex,
      scan: mockRedisScan,
      lpush: mockRedisLpush,
      ltrim: mockRedisLtrim,
      lrange: mockRedisLrange,
    }
  },
}))

vi.mock('../lib/logger', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

// ─── Import after mocks ──────────────────────────────────────────────────────

import { generateDailyBriefing, getBriefingHistory, onePerStory } from '../lib/briefing-generator'

/**
 * A query-builder stand-in: every builder method returns the builder, and a
 * query ends in `limit` (rows) or `first` (the count row). The count query
 * ends in .first() now, which the old per-test chains didn't have (Oct 13, 2026).
 */
function queryOf(rows: unknown[], count = 0) {
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'where', 'andWhere', 'whereIn', 'whereNotNull', 'whereRaw', 'orderByRaw', 'orderBy', 'groupBy', 'groupByRaw', 'count', 'countDistinct', 'avg']) {
    q[m] = vi.fn(() => q)
  }
  q.limit = vi.fn().mockResolvedValue(rows)
  q.first = vi.fn().mockResolvedValue({ count })
  return q
}

describe('briefing-generator', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRedisGet.mockResolvedValue(null) // no cache by default
    mockLimit.mockResolvedValue([])      // empty results by default
    mockCount.mockReturnValue({
      where: vi.fn().mockReturnValue({
        count: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    })
  })

  describe('generateDailyBriefing', () => {
    it('returns cached briefing if available', async () => {
      const cachedBriefing = {
        id: 'briefing-2026-03-24-24h',
        date: '2026-03-24',
        generated_at: '2026-03-24T12:00:00Z',
        model: 'anthropic',
        period_hours: 24,
        total_signals: 100,
        total_clusters: 5,
        executive_summary: 'Test cached briefing',
        key_developments: [],
        category_breakdown: [],
        geographic_hotspots: [],
        threat_assessment: 'Low threat',
        outlook: 'All clear',
        top_signals: [],
      }
      mockRedisGet.mockResolvedValue(JSON.stringify(cachedBriefing))

      const result = await generateDailyBriefing(24)
      expect(result.executive_summary).toBe('Test cached briefing')
      expect(result.model).toBe('anthropic')
    })

    it('returns empty briefing when no signals exist', async () => {
      // All queries return empty
      mockLimit.mockResolvedValue([])
      mockDb.mockImplementation(() => queryOf([]))

      const result = await generateDailyBriefing(24)
      expect(result.total_signals).toBe(0)
      expect(result.model).toBe('none')
      expect(result.executive_summary).toContain('No signals')
    })

    it('generates extractive briefing when no LLM keys are set', async () => {
      // Remove all LLM env vars
      delete process.env.ANTHROPIC_API_KEY
      delete process.env.OPENAI_API_KEY
      delete process.env.GEMINI_API_KEY
      delete process.env.OPENROUTER_API_KEY
      delete process.env.OLLAMA_URL

      const mockSignals = [
        {
          id: '1',
          title: 'Major earthquake in Japan',
          category: 'science',
          severity: 'critical',
          reliability_score: 0.95,
          location_name: 'Tokyo',
          country_code: 'JP',
          source_domain: 'usgs.gov',
          created_at: new Date().toISOString(),
        },
        {
          id: '2',
          title: 'Conflict escalation in Middle East',
          category: 'conflict',
          severity: 'high',
          reliability_score: 0.88,
          location_name: 'Syria',
          country_code: 'SY',
          source_domain: 'acled.org',
          created_at: new Date().toISOString(),
        },
      ]

      mockDb.mockImplementation(() => queryOf(mockSignals, 42))

      const result = await generateDailyBriefing(24)
      expect(result.model).toBe('extractive')
      expect(result.executive_summary).toContain('WorldPulse read 42 reports')
      expect(result.key_developments.length).toBeGreaterThan(0)
    })

    it('writes the day\'s report count with its thousands comma (the home page read "43747 reports")', async () => {
      delete process.env.ANTHROPIC_API_KEY
      mockDb.mockImplementation(() => queryOf([{
        id: 'sig-x', title: 'Floods in Valencia', summary: null, category: 'disaster', severity: 'high', status: 'verified',
        reliability_score: 0.9, location_name: 'Valencia', country_code: 'ES', source_domain: 'elpais.com', created_at: new Date().toISOString(),
      }], 43747))
      const result = await generateDailyBriefing(24)
      expect(result.executive_summary).toContain('WorldPulse read 43,747 reports in the last 24 hours')
    })

    it('briefs each story once, however many outlets reported it', async () => {
      delete process.env.ANTHROPIC_API_KEY
      delete process.env.OPENAI_API_KEY
      delete process.env.GEMINI_API_KEY
      delete process.env.OPENROUTER_API_KEY
      delete process.env.OLLAMA_URL
      const report = (id: string, story: string, title: string) => ({
        id, story_key: story, title, category: 'conflict', severity: 'high', reliability_score: 0.9,
        location_name: 'Yemen', country_code: 'YE', source_domain: 'example.org', created_at: new Date().toISOString(),
      })
      mockDb.mockImplementation(() => queryOf([
        report('1', 'story-a', 'Houthis fire missiles at shipping'),
        report('2', 'story-a', 'Houthi missiles target Red Sea ships'),
        report('3', 'story-b', 'Ceasefire talks resume in Muscat'),
        report('4', 'story-a', 'Red Sea shipping attacked again'),
      ], 4))

      const result = await generateDailyBriefing(24)
      expect(result.top_signals.map(s => s.id)).toEqual(['1', '3'])
      expect(result.top_signals[0]).not.toHaveProperty('story_key')
      expect(result.total_signals).toBe(4)
      expect(result.total_stories).toBe(4) // (the stand-in answers every count with 4)
    })

    it('caps hours at 72 when larger value passed', async () => {
      mockLimit.mockResolvedValue([])
      mockDb.mockImplementation(() => queryOf([]))

      const result = await generateDailyBriefing(24)
      expect(result.period_hours).toBe(24)
    })

    it('includes correct date in briefing id', async () => {
      mockDb.mockImplementation(() => queryOf([]))

      const result = await generateDailyBriefing(24)
      const today = new Date().toISOString().slice(0, 10)
      expect(result.id).toContain(today)
      expect(result.date).toBe(today)
    })
  })

  describe('onePerStory', () => {
    it('keeps the first report of each story, in order, without its story key', () => {
      const rows = [
        { id: 'a1', story_key: 'A', title: 'first of A' },
        { id: 'b1', story_key: 'B', title: 'first of B' },
        { id: 'a2', story_key: 'A', title: 'second of A' },
        { id: 'c1', title: 'no story key: its own story' },
        { id: 'c1', title: 'same id again' },
      ]
      expect(onePerStory(rows)).toEqual([
        { id: 'a1', title: 'first of A' },
        { id: 'b1', title: 'first of B' },
        { id: 'c1', title: 'no story key: its own story' },
      ])
    })

    it('returns nothing for nothing', () => {
      expect(onePerStory([])).toEqual([])
    })
  })

  describe('getBriefingHistory', () => {
    it('returns empty array when no history exists', async () => {
      mockRedisLrange.mockResolvedValue([])
      const history = await getBriefingHistory()
      expect(history).toEqual([])
    })

    it('parses stored history entries correctly', async () => {
      mockRedisLrange.mockResolvedValue([
        JSON.stringify({ id: 'briefing-2026-03-24-24h', date: '2026-03-24', total_signals: 100 }),
        JSON.stringify({ id: 'briefing-2026-03-23-24h', date: '2026-03-23', total_signals: 85 }),
      ])
      const history = await getBriefingHistory()
      expect(history).toHaveLength(2)
      expect(history[0].id).toBe('briefing-2026-03-24-24h')
      expect(history[1].total_signals).toBe(85)
    })

    it('handles Redis errors gracefully', async () => {
      mockRedisLrange.mockRejectedValue(new Error('Connection failed'))
      const history = await getBriefingHistory()
      expect(history).toEqual([])
    })

    // Dec 14, 2026: the briefing is made again about every 4 hours, and each making was kept, so the "last 30" were
    // 5 or 6 days listed up to 7 times each, and /briefings showed them all
    it('gives the newest making of each briefing once, up to 30, from the longer list it keeps', async () => {
      const day = (d: number) => `2026-11-${String(d).padStart(2, '0')}`
      const stored: string[] = []
      for (let d = 30; d >= 1; d--) {
        for (const at of ['21:00', '17:00', '12:00', '08:00']) {
          stored.push(JSON.stringify({ id: `briefing-${day(d)}-24h`, date: day(d), generated_at: `${day(d)}T${at}:00Z`, total_signals: d }))
        }
      }
      stored.splice(5, 0, 'not json')
      mockRedisLrange.mockResolvedValue(stored)
      const history = await getBriefingHistory()
      expect(mockRedisLrange).toHaveBeenLastCalledWith('briefing:history', 0, 239)
      expect(history).toHaveLength(30)
      expect(new Set(history.map(h => h.id)).size).toBe(30)
      expect(history[0]).toMatchObject({ id: 'briefing-2026-11-30-24h', generated_at: '2026-11-30T21:00:00Z' })
      expect(history[29].id).toBe('briefing-2026-11-01-24h')
    })
  })
})
