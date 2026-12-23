import { describe, it, expect, vi, beforeEach } from 'vitest'

// ─── A query-builder stand-in that records what was asked ───────────────────

const calls: Array<[string, unknown[]]> = []
let groupRows: Array<{ country_code: unknown; n: unknown }> = []
let rawRows: Array<{ row_id: unknown; n: unknown }> = []

function query() {
  const q: Record<string, unknown> = {}
  for (const m of ['whereNotNull', 'select', 'count', 'groupBy', 'where', 'whereIn', 'orWhereRaw', 'whereRaw']) {
    q[m] = (...args: unknown[]) => {
      calls.push([m, args])
      // a grouped where: run the callback with this builder as `this`, as knex does
      if (m === 'where' && typeof args[0] === 'function') (args[0] as (this: unknown) => void).call(q)
      return q
    }
  }
  q.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(groupRows).then(resolve, reject)
  return q
}

const dbFn = Object.assign(vi.fn((table: string) => { calls.push(['table', [table]]); return query() }), {
  raw: vi.fn(async (sql: string, bindings: unknown[]) => { calls.push(['raw', [sql, bindings]]); return { rows: rawRows } }),
})
vi.mock('../../db/postgres', () => ({ get db() { return dbFn } }))

// Redis, shared by the API's processes (lib/swr-cache.ts)
const redisStore = new Map<string, string>()
const redisMock = {
  get: vi.fn(async (k: string) => redisStore.get(k) ?? null),
  setex: vi.fn(async (k: string, _ttl: number, v: string) => { redisStore.set(k, v); return 'OK' }),
  set: vi.fn(async (k: string, v: string) => { if (redisStore.has(k)) return null; redisStore.set(k, v); return 'OK' }),
  del: vi.fn(async (k: string) => { redisStore.delete(k); return 1 }),
}
vi.mock('../../db/redis', () => ({ get redis() { return redisMock } }))

import {
  anyOf, countryMention, countMentions, countByCountry, reportsMentioning, reportsByCountry, whereMentions,
  warmCountsSoon, COUNT_OPTS, LIST_TTL_WITHOUT_COUNTS,
} from '../mention-counts'

/** The patterns as JavaScript sees them: Postgres's \m and \M (start and end of a word) become lookarounds */
function js(re: string, flags: string): RegExp {
  return new RegExp(re.replace(/\\m/g, '(?<![\\p{L}\\p{N}_])(?=[\\p{L}\\p{N}_])').replace(/\\M/g, '(?<=[\\p{L}\\p{N}_])(?![\\p{L}\\p{N}_])'), flags + 'u')
}

const settle = () => new Promise(r => setTimeout(r, 0))

beforeEach(() => {
  calls.length = 0
  dbFn.mockClear()
  dbFn.raw.mockClear()
  redisStore.clear()
  groupRows = [{ country_code: 'us', n: '211788' }, { country_code: 'IN', n: 130535 }, { country_code: null, n: 9 }]
  rawRows = [{ row_id: 'IN', n: 12 }, { row_id: 'US', n: '7' }]
})

describe('anyOf', () => {
  it('matches names at the start of a word and captures them, longest first', () => {
    expect(anyOf(['India', 'South Korea', 'India', ' '], false)).toBe('(\\mSouth Korea|\\mIndia)')
  })

  it('anchors both ends of whole words, but not a side that is punctuation', () => {
    expect(anyOf(['US', 'U.S.', 'UAE'], true)).toBe('(\\mU\\.S\\.|\\mUAE\\M|\\mUS\\M)')
  })

  it('escapes what a regular expression would read as syntax', () => {
    expect(anyOf(['Congo (DRC)', 'a+b'], false)).toBe('(\\mCongo \\(DRC\\)|\\ma\\+b)')
  })

  it('is null with nothing to match', () => {
    expect(anyOf([], false)).toBeNull()
    expect(anyOf(['  '], true)).toBeNull()
  })

  it('counts names the way the old searches meant: Russian for Russia, not war for Argentina or us for the US', () => {
    const names = js(anyOf(['Russia', 'Argentina', 'India', 'Mali', 'Estonia'], false)!, 'gi')
    const abbreviations = js(anyOf(['US', 'U.S.', 'UK'], true)!, 'g')
    const hits = (t: string) => [...t.matchAll(names)].map(m => m[1].toLowerCase()).concat([...t.matchAll(abbreviations)].map(m => m[1]))
    expect(hits('Russian hackers hit Estonian banks')).toEqual(['russia', 'estonia'])
    expect(hits('INDIA BLOCKS SITES')).toEqual(['india'])
    expect(hits('War in the cloud: are we ready')).toEqual([])
    expect(hits('Somalia drought deepens')).toEqual([])
    expect(hits('Join us in Berlin')).toEqual([])
    expect(hits('US sanctions chip firms as U.S. and UK sign pact')).toEqual(['US', 'U.S.', 'UK'])
    expect(hits('USB stick found')).toEqual([])
  })
})

describe('countryMention', () => {
  it('looks for the name and never the bare two-letter code', () => {
    expect(countryMention('in', 'India')).toEqual({ id: 'IN', names: ['India'], abbreviations: [] })
    expect(countryMention('AR', 'Argentina').abbreviations).toEqual([])
  })

  it('adds the abbreviations and other names headlines use', () => {
    expect(countryMention('US', 'United States')).toEqual({ id: 'US', names: ['United States'], abbreviations: ['US', 'USA', 'U.S.'] })
    expect(countryMention('GB', 'United Kingdom')).toEqual({ id: 'GB', names: ['United Kingdom', 'Britain'], abbreviations: ['UK', 'U.K.'] })
    expect(countryMention('AE', 'United Arab Emirates').abbreviations).toEqual(['UAE'])
  })
})

describe('countMentions', () => {
  it('counts every row in one query, matching names in any case and abbreviations in exact case', async () => {
    const counts = await countMentions(['technology'], [countryMention('IN', 'India'), countryMention('US', 'United States')], 30)
    expect(counts).toEqual({ IN: 12, US: 7 })
    expect(dbFn.raw).toHaveBeenCalledTimes(1)
    const [sql, bindings] = dbFn.raw.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain("category = ANY(?::category[])")
    expect(sql).toContain("make_interval(days => ?)")
    expect(sql).toContain("regexp_matches(r.title, ?, 'gi')")
    expect(sql).toContain("regexp_matches(r.title, ?, 'g')")
    expect(bindings).toEqual([
      ['technology'], 30,
      '(\\mUnited States|\\mIndia)',
      '(\\mU\\.S\\.|\\mUSA\\M|\\mUS\\M)',
      ['india', 'united states', 'US', 'USA', 'U.S.'],
      ['IN', 'US', 'US', 'US', 'US'],
      [false, false, true, true, true],
    ])
  })

  it('makes one pass when no row has an abbreviation', async () => {
    await countMentions(['politics', 'elections'], [countryMention('DE', 'Germany')], 30)
    const [sql, bindings] = dbFn.raw.mock.calls[0] as [string, unknown[]]
    expect(sql).not.toContain('UNION ALL')
    expect(bindings).toEqual([['politics', 'elections'], 30, '(\\mGermany)', ['germany'], ['DE'], [false]])
  })

  it('asks nothing when there is nothing to look for', async () => {
    expect(await countMentions(['technology'], [{ id: 'X', names: [' '] }])).toEqual({})
    expect(dbFn.raw).not.toHaveBeenCalled()
  })
})

describe('countByCountry', () => {
  it('counts every report by country code in one grouped query', async () => {
    expect(await countByCountry()).toEqual({ US: 211788, IN: 130535 })
    expect(dbFn).toHaveBeenCalledTimes(1)
    expect(calls).toContainEqual(['groupBy', ['country_code']])
  })
})

describe('kept ready (stale while revalidate)', () => {
  it('answers at once with nothing made yet, makes the counts behind, then serves them without asking again', async () => {
    const rows = [countryMention('IN', 'India')]
    expect(await reportsMentioning('digital-rights', ['technology'], rows)).toBeNull()
    await settle(); await settle()
    expect(dbFn.raw).toHaveBeenCalledTimes(1)
    expect(await reportsMentioning('digital-rights', ['technology'], rows)).toEqual({ IN: 12, US: 7 })
    expect(await reportsMentioning('digital-rights', ['technology'], rows)).toEqual({ IN: 12, US: 7 })
    expect(dbFn.raw).toHaveBeenCalledTimes(1)
    // kept fresh an hour, then up to a week while the next is made
    const kept = [...redisMock.setex.mock.calls].find(c => String(c[0]).startsWith('counts:mentions:v1:digital-rights:30'))
    expect(kept?.[1]).toBe(COUNT_OPTS.freshSeconds + COUNT_OPTS.staleSeconds)
  })

  it('keeps each list apart', async () => {
    await reportsMentioning('digital-rights', ['technology'], [countryMention('IN', 'India')])
    await reportsMentioning('governance', ['politics'], [countryMention('IN', 'India')])
    await settle(); await settle()
    expect(dbFn.raw).toHaveBeenCalledTimes(2)
  })

  it('serves an old count at once and makes the next behind', async () => {
    redisStore.set('counts:by-country:v1', JSON.stringify({ at: Date.now() - 2 * 3_600_000, value: { US: 1 } }))
    expect(await reportsByCountry()).toEqual({ US: 1 })
    await settle(); await settle()
    expect(dbFn).toHaveBeenCalledTimes(1)
    expect(await reportsByCountry()).toEqual({ US: 211788, IN: 130535 })
  })

  it('a list made before the counts is kept a minute', () => {
    expect(LIST_TTL_WITHOUT_COUNTS).toBe(60)
  })
})

describe('whereMentions', () => {
  it('keeps titles that name the country, in either form', () => {
    const q = query() as unknown as Parameters<typeof whereMentions>[0]
    whereMentions(q, countryMention('US', 'United States'))
    expect(calls).toContainEqual(['orWhereRaw', ['title ~* ?', ['(\\mUnited States)']]])
    expect(calls).toContainEqual(['orWhereRaw', ['title ~ ?', ['(\\mU\\.S\\.|\\mUSA\\M|\\mUS\\M)']]])
  })

  it('keeps nothing when there is nothing to look for', () => {
    const q = query() as unknown as Parameters<typeof whereMentions>[0]
    whereMentions(q, { id: 'X', names: [] })
    expect(calls).toContainEqual(['whereRaw', ['false']])
  })
})

describe('warmCountsSoon', () => {
  it('does nothing in tests', async () => {
    const make = vi.fn(async () => ({}))
    vi.useFakeTimers()
    warmCountsSoon(10, make)
    vi.advanceTimersByTime(1_000)
    vi.useRealTimers()
    expect(make).not.toHaveBeenCalled()
  })
})
