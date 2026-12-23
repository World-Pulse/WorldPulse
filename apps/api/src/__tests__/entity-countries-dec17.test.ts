import { describe, it, expect, vi } from 'vitest'

// The entity profile's countries part (Dec 17, 2026; Devon, Dec 16: "Let's go for all 6", item 1)
vi.mock('../db/postgres', () => ({ db: { raw: vi.fn() } }))
vi.mock('../db/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'), set: vi.fn(async () => 'OK'), del: vi.fn(async () => 1) } }))
vi.mock('../routes/stories', () => ({ storiesOfSignals: vi.fn(async () => []) }))
vi.mock('../lib/stories', () => ({ signalsHaveStoryIds: vi.fn(async () => true) }))
vi.mock('../lib/long-query', () => ({ longQuery: vi.fn() }))
vi.mock('../lib/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))

import { db } from '../db/postgres'
import { longQuery } from '../lib/long-query'
import { buildProfile, countriesOf, QUICK, COUNTRIES_SHOWN, COUNTRY_DAYS } from '../lib/entity-profile'

const ENTITY = { rows: [{ id: 'e503847e4ee3f485', type: 'location', canonical_name: 'Sudan', first_seen: null, last_seen: null }] }

describe('countriesOf', () => {
  it('keeps two-letter codes with a count, most first as the query gave them, at most COUNTRIES_SHOWN', () => {
    const rows = [{ code: 'sd', n: 40 }, { code: 'XX1', n: 9 }, { code: 'EG', n: '7' }, { code: 'SS', n: 0 }, { code: null, n: 3 }]
    expect(countriesOf(rows)).toEqual([{ code: 'SD', n: 40 }, { code: 'EG', n: 7 }])
    const many = Array.from({ length: 12 }, (_, i) => ({ code: `A${String.fromCharCode(65 + i)}`, n: 20 - i }))
    expect(countriesOf(many)).toHaveLength(COUNTRIES_SHOWN)
  })

  it('is empty when the part gave up', () => {
    expect(countriesOf(null)).toEqual([])
  })
})

describe('buildProfile with countries', () => {
  it('asks for the last COUNTRY_DAYS of the entity\'s reports by country and keeps them in the profile', async () => {
    vi.mocked(db.raw).mockImplementation((async () => ENTITY) as never)
    const asked: Array<[string, unknown[]]> = []
    vi.mocked(longQuery).mockImplementation((async (_s: number, run: (trx: unknown) => Promise<unknown>) => run({
      raw: async (sql: string, params: unknown[]) => {
        asked.push([sql, params])
        return /country_code AS code/.test(sql) ? { rows: [{ code: 'SD', n: 41 }, { code: 'EG', n: 6 }] } : { rows: [] }
      },
    })) as never)
    const { profile, partial } = await buildProfile('e503847e4ee3f485', QUICK)
    expect(partial).toBe(false)
    expect(profile?.countries).toEqual([{ code: 'SD', n: 41 }, { code: 'EG', n: 6 }])
    const [sql, params] = asked.find(([s]) => /country_code AS code/.test(s))!
    expect(sql).toMatch(/es\.entity_id = \?/)
    expect(params[0]).toBe('e503847e4ee3f485')
    const since = params[1] as Date
    expect(Math.round((Date.now() - since.getTime()) / 86_400_000)).toBe(COUNTRY_DAYS)
    expect(params[2]).toBe(COUNTRIES_SHOWN)
    vi.mocked(longQuery).mockReset()
  })

  it('a countries count that gives up leaves them empty without marking the profile partial', async () => {
    vi.mocked(db.raw).mockImplementation((async () => ENTITY) as never)
    vi.mocked(longQuery).mockImplementation((async (_s: number, run: (trx: unknown) => Promise<unknown>) => run({
      raw: async (sql: string) => {
        if (/country_code AS code/.test(sql)) throw new Error('canceling statement due to statement timeout')
        return { rows: [] }
      },
    })) as never)
    const { profile, partial } = await buildProfile('e503847e4ee3f485', QUICK)
    expect(profile?.countries).toEqual([])
    expect(partial).toBe(false)
    vi.mocked(longQuery).mockReset()
  })
})
