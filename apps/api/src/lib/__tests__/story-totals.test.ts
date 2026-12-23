/**
 * Dec 8, 2026: running story totals (lib/story-totals.ts), kept side by side with the live counts of
 * GET /stories/outlets before they take over. These tests run without a database; with STORY_TOTALS_TEST_DB set to
 * an empty PostgreSQL 16 database, the block at the end makes a signals table there and checks that the kept totals
 * equal the live counts after every kind of change a report goes through.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  sql: [] as Array<{ sql: string; bindings?: unknown[] }>,
  totals: [] as Array<Record<string, unknown>>,
  trigger: null as string | null,
  redis: [] as unknown[][],
  failRaw: false,
  served: [] as Array<Record<string, unknown>>,
  liveRows: [] as Array<Record<string, unknown>>,
}))

vi.mock('../../db/postgres', async () => {
  if (process.env.STORY_TOTALS_TEST_DB) {
    process.env.DATABASE_URL = process.env.STORY_TOTALS_TEST_DB
    return await vi.importActual('../../db/postgres')
  }
  const raw = async (sql: string, bindings?: unknown[]) => {
    h.sql.push({ sql, bindings })
    if (h.failRaw) throw new Error('db down')
    if (/FROM pg_trigger/.test(sql)) return { rows: h.trigger === null ? [] : [{ note: h.trigger }] }
    if (/LEFT JOIN story_totals/.test(sql)) return { rows: h.totals }
    if (/FROM story_totals t\s+WHERE t\.story_key = ANY/.test(sql)) return { rows: h.served }
    if (/SELECT DISTINCT u\.story_key AS id, u\.story_key FROM unnest/.test(sql)) return { rows: h.liveRows }
    return { rows: [] }
  }
  const db = Object.assign(() => ({}), { raw, transaction: async (fn: (trx: unknown) => unknown) => fn({ raw }) })
  return { db }
})
vi.mock('../../db/redis', () => {
  const multi = () => {
    const ops: unknown[][] = []
    const m: Record<string, unknown> = {}
    for (const op of ['hincrby', 'expire', 'lpush', 'ltrim']) m[op] = (...args: unknown[]) => { ops.push([op, ...args]); return m }
    m.exec = async () => { h.redis.push(...ops); return [] }
    return m
  }
  const counters = new Map<string, number>()
  return { redis: { multi, set: async () => 'OK', del: async () => 1, get: async () => null, expire: async () => 1,
    incrby: async (k: string, n: number) => { counters.set(k, (counters.get(k) ?? 0) + n); return counters.get(k) } } }
})
vi.mock('../stories', () => ({ signalsHaveStoryIds: async () => true }))
vi.mock('../logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import {
  differences, verdict, compareWithTotals, ensureStoryTotals, recomputeSql, recomputeChanged, SCHEMA_VERSION, SCHEMA_SQL,
  COMPARE_SHARE, servedTotals, checkServed, noteServed, servingTotals, setServingForTests, SERVE_CHECK_MAX, type TotalsRow,
} from '../story-totals'
import { storyCountsSql, storyKeyCountsSql, storyCountsBindings, type StoryCountRow } from '../story-counts'

const mocked = !process.env.STORY_TOTALS_TEST_DB
const STORY = '11111111-1111-4111-8111-111111111111'
const live = (extra: Partial<StoryCountRow> = {}): StoryCountRow => ({
  id: '22222222-2222-4222-8222-222222222222', story_id: STORY, size: 3, verified: true,
  first_at: new Date('2026-12-08T10:00:00Z'), newest: new Date('2026-12-08T12:00:00Z'),
  outlets: 2, hosts: ['bbc.co.uk', 'reuters.com'], outlets_all: 3, canonical_id: '33333333-3333-4333-8333-333333333333', ...extra,
})
const kept = (extra: Partial<TotalsRow> = {}): TotalsRow => ({
  story_key: STORY, size: 3, verified: true, first_at: '2026-12-08T10:00:00.000Z', newest: '2026-12-08T12:00:00.000Z',
  outlets: 2, hosts: ['reuters.com', 'bbc.co.uk'], outlets_all: 3, canonical_id: '33333333-3333-4333-8333-333333333333',
  counted_at: '2026-12-08T12:01:00Z', pending: false, ...extra,
})
const T = Date.parse('2026-12-08T12:05:00Z')

beforeEach(() => {
  h.sql = []; h.totals = []; h.trigger = null; h.redis = []; h.failRaw = false; h.served = []; h.liveRows = []
  delete process.env.STORY_TOTALS
  delete process.env.STORY_TOTALS_SERVE
  if (mocked) setServingForTests(false)
})

describe.skipIf(!mocked)('a live count against the kept totals', () => {
  it('the same when every field agrees (hosts in any order, times as Date or text)', () => {
    expect(differences(live(), kept())).toEqual([])
    expect(verdict(live(), kept(), T)).toEqual({ verdict: 'same', fields: [] })
  })

  it('names each field that differs', () => {
    const d = differences(live({ outlets: 3, hosts: ['bbc.co.uk', 'reuters.com', 'ap.org'], canonical_id: null }), kept())
    expect(d).toEqual(['outlets', 'hosts', 'canonical_id'])
  })

  it('different while a change to the story waits to be counted, or kept after the live count began: pending', () => {
    expect(verdict(live({ size: 4 }), kept({ pending: true }), T).verdict).toBe('pending')
    expect(verdict(live({ size: 4 }), kept({ counted_at: '2026-12-08T12:05:01Z' }), T).verdict).toBe('pending')
    expect(verdict(live({ size: 4 }), kept(), T).verdict).toBe('differ')
  })

  it('no totals kept: missing', () => {
    expect(verdict(live(), undefined, T).verdict).toBe('missing')
  })
})

describe.skipIf(!mocked)('comparing after each live count', () => {
  it('counts the verdicts by UTC day, keeps the differing ones, and notes the stories not kept yet', async () => {
    const OTHER = '44444444-4444-4444-8444-444444444444'
    h.totals = [
      { ...kept(), kept: true },
      { story_key: OTHER, kept: false, pending: false },
    ]
    const tally = await compareWithTotals([live(), live({ id: 'x', outlets: 9 }), live({ id: 'y', story_id: OTHER })], T, 1)
    expect(tally).toEqual({ same: 1, differ: 1, pending: 0, missing: 1 })
    const noted = h.sql.find(q => /INSERT INTO story_changes/.test(q.sql))
    expect(noted?.sql).toMatch(/\(story_key, asked\) SELECT k, true/)
    expect(noted?.bindings).toEqual([[OTHER]])
    const day = `story-totals:compare:${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`
    expect(h.redis).toEqual(expect.arrayContaining([['hincrby', day, 'same', 1], ['hincrby', day, 'differ', 1], ['hincrby', day, 'missing', 1]]))
    const pushed = h.redis.find(op => op[0] === 'lpush')
    expect(JSON.parse(String(pushed?.[2]))).toMatchObject({ story: STORY, fields: ['outlets'] })
  })

  it('never throws: a database that fails costs only the comparison', async () => {
    h.failRaw = true
    expect(await compareWithTotals([live()], T, 1)).toBeNull()
  })

  it('off with STORY_TOTALS=off', async () => {
    process.env.STORY_TOTALS = 'off'
    expect(await compareWithTotals([live()], T, 1)).toBeNull()
    expect(h.sql).toHaveLength(0)
  })

  it('only a share of the live counts is compared', async () => {
    h.totals = [{ ...kept(), kept: true }]
    let compared = 0
    for (let i = 0; i < 2000; i++) if (await compareWithTotals([live()], T, COMPARE_SHARE)) compared++
    expect(compared).toBeGreaterThan(120)
    expect(compared).toBeLessThan(290)
  })

  it('never after a route answer in tests unless a share is given', async () => {
    h.totals = [{ ...kept(), kept: true }]
    for (let i = 0; i < 200; i++) expect(await compareWithTotals([live()], T)).toBeNull()
    expect(h.sql).toHaveLength(0)
  })

  it('at most 60 stories a minute noted as asked', async () => {
    const many = Array.from({ length: 70 }, (_, i) => live({ id: `r${i}`, story_id: `55555555-5555-4555-8555-${String(i).padStart(12, '0')}` }))
    h.totals = many.map(r => ({ story_key: r.story_id, kept: false, pending: false }))
    await compareWithTotals(many, T, 1)
    const noted = h.sql.filter(q => /INSERT INTO story_changes/.test(q.sql)).flatMap(q => q.bindings?.[0] as string[])
    expect(noted.length).toBeLessThanOrEqual(60)
  })
})

describe.skipIf(!mocked)('setting up', () => {
  it('a trigger already at this version: signals left alone', async () => {
    h.trigger = SCHEMA_VERSION
    expect(await ensureStoryTotals()).toBe(true)
    expect(h.sql.filter(q => /CREATE|COMMENT|DROP/.test(q.sql))).toHaveLength(0)
  })

  it('no trigger yet: the tables, function and trigger, with a 5-second lock wait, then its version', async () => {
    expect(await ensureStoryTotals()).toBe(true)
    const run = h.sql.map(q => q.sql)
    expect(run[1]).toMatch(/lock_timeout = '5s'/)
    expect(run).toEqual(expect.arrayContaining(SCHEMA_SQL))
    expect(run[run.length - 1]).toContain(SCHEMA_VERSION)
  })

  it('STORY_TOTALS=off drops the trigger', async () => {
    process.env.STORY_TOTALS = 'off'
    h.trigger = SCHEMA_VERSION
    expect(await ensureStoryTotals()).toBe(false)
    expect(h.sql.some(q => /DROP TRIGGER IF EXISTS signals_story_changes ON signals/.test(q.sql))).toBe(true)
  })

  it('the trigger notes inserts, deletes and changes to the columns the counts read, without a per-row exception block', () => {
    const trigger = SCHEMA_SQL.find(s => /CREATE OR REPLACE TRIGGER/.test(s))!
    expect(trigger).toMatch(/AFTER INSERT OR DELETE OR UPDATE OF story_id, status, original_urls, created_at, title ON signals/)
    expect(SCHEMA_SQL.join('\n')).not.toMatch(/EXCEPTION/)
  })

  it('the job\'s SQL has one binding before the counts\' own', () => {
    for (const all of [false, true]) {
      const marks = (recomputeSql(true, all).match(/\?/g) ?? []).length
      expect(marks).toBe(1 + storyCountsBindings().length)
    }
  })

  it('side by side, a run counts only the stories kept or asked; with STORY_TOTALS=all, every noted one', () => {
    expect(recomputeSql(true)).toMatch(/WHERE asked OR EXISTS \(SELECT 1 FROM story_totals t WHERE t.story_key = taken.story_key\)/)
    expect(recomputeSql(true, true)).not.toMatch(/WHERE asked OR/)
  })
})

describe.skipIf(!mocked)('phase 2: served from the kept totals (Dec 18, 2026)', () => {
  const OTHER = '44444444-4444-4444-8444-444444444444'
  const row = (key: string) => ({ id: key, story_id: key, size: 3, verified: true, first_at: '2026-12-08T10:00:00Z',
    newest: '2026-12-08T12:00:00Z', outlets: 2, hosts: ['bbc.co.uk', 'reuters.com'], outlets_all: 3, canonical_id: null })

  it('serves the kept totals with no change waiting, by key, only where this process set them up', async () => {
    h.trigger = SCHEMA_VERSION
    h.served = [row(STORY)]
    // not set up in this process (the deploy's bridge copy, or a start that couldn't set them up): nothing served
    expect(servingTotals()).toBe(false)
    expect((await servedTotals([STORY, OTHER])).size).toBe(0)
    expect(h.sql).toHaveLength(0)
    // set up: the trigger looked at, then the up-to-date totals of the stories asked
    expect(await ensureStoryTotals()).toBe(true)
    expect(servingTotals()).toBe(true)
    const served = await servedTotals([STORY, OTHER])
    expect([...served.keys()]).toEqual([STORY])
    expect(served.get(STORY)).toMatchObject({ story_id: STORY, outlets: 2, outlets_all: 3 })
    const sql = h.sql.find(q => /FROM story_totals t/.test(q.sql))!
    expect(sql.sql).toMatch(/NOT EXISTS \(SELECT 1 FROM story_changes c WHERE c\.story_key = t\.story_key\)/)
    expect(sql.bindings).toEqual([[STORY, OTHER]])
    expect(h.sql.filter(q => /tgenabled <> 'D'/.test(q.sql))).toHaveLength(1)
    // the trigger is looked at once a minute, not at every answer
    await servedTotals([STORY])
    expect(h.sql.filter(q => /tgenabled <> 'D'/.test(q.sql))).toHaveLength(1)
  })

  it('serves none with STORY_TOTALS_SERVE=off or STORY_TOTALS=off, without the trigger, or when the database fails', async () => {
    h.served = [row(STORY)]
    setServingForTests(true)
    h.trigger = SCHEMA_VERSION
    process.env.STORY_TOTALS_SERVE = 'off'
    expect((await servedTotals([STORY])).size).toBe(0)
    delete process.env.STORY_TOTALS_SERVE
    process.env.STORY_TOTALS = 'off'
    expect((await servedTotals([STORY])).size).toBe(0)
    delete process.env.STORY_TOTALS
    // the trigger gone: the kept totals would fall behind
    h.trigger = null
    setServingForTests(true)
    expect((await servedTotals([STORY])).size).toBe(0)
    // a failing database: none served, nothing thrown (the live count answers)
    h.trigger = SCHEMA_VERSION
    setServingForTests(true)
    h.failRaw = true
    await expect(servedTotals([STORY])).resolves.toEqual(new Map())
  })

  it('a random few of the served stories counted live again after the answer and compared', async () => {
    const keys = Array.from({ length: 25 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    expect(await checkServed(keys, true)).toBeNull()          // never after an answer in tests unless a share is given
    expect(h.sql).toHaveLength(0)
    h.liveRows = [live()]
    h.totals = [{ ...kept(), kept: true }]
    expect(await checkServed(keys, true, 1)).toMatchObject({ same: 1 })
    const counted = h.sql.find(q => /SELECT DISTINCT u\.story_key AS id, u\.story_key FROM unnest/.test(q.sql))!
    const asked = counted.bindings![0] as string[]
    expect(asked).toHaveLength(SERVE_CHECK_MAX)
    expect(asked.every(k => keys.includes(k))).toBe(true)
    expect(h.sql.some(q => /LEFT JOIN story_totals/.test(q.sql))).toBe(true)   // then compared with the kept totals
    h.failRaw = true
    await expect(checkServed(keys, true, 1)).resolves.toBeNull()
  })

  it('served and live stories tallied by UTC day', () => {
    noteServed(7, 3)
    noteServed(0, 0)
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    expect(h.redis).toEqual(expect.arrayContaining([
      ['hincrby', `story-totals:served:${day}`, 'served', 7], ['hincrby', `story-totals:served:${day}`, 'live', 3],
    ]))
    expect(h.redis.filter(op => op[0] === 'hincrby')).toHaveLength(2)
  })
})

// ─── On a real database (STORY_TOTALS_TEST_DB) ───────────────────────────────

describe.skipIf(mocked)('on a real database: the kept totals equal the live counts', () => {
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const hour = (n: number) => new Date(Date.parse('2026-12-01T00:00:00Z') + n * 3600_000).toISOString()

  it('after inserts, links added, a status change, a join, a move of a story\'s first report, a split and a delete', async () => {
    const { db } = await import('../../db/postgres')
    process.env.STORY_TOTALS = 'all'            // every noted story counted, as when the totals take over
    await db.raw('DROP TABLE IF EXISTS signals, story_totals, story_changes CASCADE')
    await db.raw(`CREATE TABLE signals (id uuid PRIMARY KEY, story_id uuid, status text NOT NULL, original_urls text[],
                    created_at timestamptz NOT NULL, title text, reliability_score real)`)
    await db.raw('CREATE INDEX ON signals (story_id)')
    expect(await ensureStoryTotals()).toBe(true)
    expect(await ensureStoryTotals()).toBe(true)        // a second start leaves it alone

    const add = (id: number, story: number | null, status: string, urls: string[], h: number, title = `Report ${id}`) =>
      db.raw('INSERT INTO signals (id, story_id, status, original_urls, created_at, title) VALUES (?, ?, ?, ?, ?, ?)',
        [uuid(id), story === null ? null : uuid(story), status, urls, hour(h), title])
    // story 1: its first report (1) is its key; 2 and 3 join; 4 is 60 hours later (the window moves)
    await add(1, 1, 'verified', ['https://www.bbc.co.uk/a', 'https://reuters.com/b'], 0, 'Flood in Valencia')
    await add(2, 1, 'pending', ['https://apnews.com/c'], 5)
    await add(3, 1, 'verified', ['https://WWW.Reuters.com/d?x=1'], 10, 'Earthquake in Turkey')   // an event template headline
    await add(4, 1, 'pending', ['https://elpais.com/e'], 60)
    // story 5: on its own (no story id), two outlets
    await add(5, null, 'pending', ['https://lemonde.fr/f', 'https://dw.com/g'], 20)
    // story 6 and its member 7
    await add(6, 6, 'verified', ['https://nhk.or.jp/h'], 30)
    await add(7, 6, 'pending', ['https://japantimes.co.jp/i'], 31)
    // a retracted report in story 1
    await add(8, 1, 'retracted', ['https://fake.example/j'], 40)

    const keys = async () => ((await db.raw(`SELECT DISTINCT COALESCE(story_id, id)::text AS k FROM signals`)).rows as Array<{ k: string }>).map(r => r.k)
    const check = async () => {
      // every noted story counted (a run takes up to 2,000; run until none are left)
      for (let i = 0; i < 5; i++) { const r = await recomputeChanged(); if (!r || r.taken === 0) break }
      const ids = ((await db.raw('SELECT id::text AS id FROM signals')).rows as Array<{ id: string }>).map(r => r.id)
      const liveRows = (await db.raw(storyCountsSql(true), [ids, ...storyCountsBindings()])).rows as StoryCountRow[]
      const totals = (await db.raw(`SELECT t.*, t.canonical_id::text AS canonical_id, false AS pending FROM story_totals t`)).rows as TotalsRow[]
      const byKey = new Map(totals.map(t => [String(t.story_key), t]))
      for (const row of liveRows) {
        const t = byKey.get(String(row.story_id))
        expect(t, `totals for ${row.story_id}`).toBeDefined()
        expect(differences(row, t!), `story ${row.story_id}`).toEqual([])
      }
      // ... and as GET /stories/outlets asks since Dec 15, 2026: by story key, each story once (storyKeyCountsSql)
      const keyRows = (await db.raw(storyKeyCountsSql(true), [await keys(), ...storyCountsBindings()])).rows as StoryCountRow[]
      expect(keyRows.length).toBe(new Set(liveRows.map(r => String(r.story_id))).size)
      for (const row of keyRows) {
        const t = byKey.get(String(row.story_id))
        expect(t, `totals for key ${row.story_id}`).toBeDefined()
        expect(differences(row, t!), `story ${row.story_id} by key`).toEqual([])
      }
      // phase 2 (Dec 18, 2026): with every change counted, each story is served from its kept totals, the same as live
      const served = await servedTotals(await keys())
      expect(served.size).toBe(keyRows.length)
      for (const row of keyRows) {
        const s = served.get(String(row.story_id))
        expect(s, `served ${row.story_id}`).toBeDefined()
        expect(differences(row, { ...s!, story_key: String(s!.story_id), counted_at: null, pending: false } as TotalsRow), `served ${row.story_id}`).toEqual([])
      }
      // nothing kept for a key that is no story's: a story is the reports with one story_id, or a report in none
      const storyKeys = new Set(await keys())
      for (const t of totals) expect(storyKeys.has(String(t.story_key)), `kept ${t.story_key}`).toBe(true)
    }

    await check()
    // links added to a report (another outlet's copy merged in)
    await db.raw(`UPDATE signals SET original_urls = original_urls || ARRAY['https://cnn.com/k'] WHERE id = ?`, [uuid(2)])
    await check()
    // a status change: 2 verified, 3 retracted
    await db.raw(`UPDATE signals SET status = 'verified' WHERE id = ?`, [uuid(2)])
    await db.raw(`UPDATE signals SET status = 'retracted' WHERE id = ?`, [uuid(3)])
    await check()
    // a join: story 6 into story 1
    await db.raw(`UPDATE signals SET story_id = ? WHERE story_id = ?`, [uuid(1), uuid(6)])
    await check()
    // the first report of story 1 moved to story 5's... a new story 9 (the key 1 keeps report 1 by its id)
    await add(9, 9, 'verified', ['https://bbc.com/l'], 70)
    await db.raw(`UPDATE signals SET story_id = ? WHERE id = ?`, [uuid(9), uuid(1)])
    await check()
    // a split: 7 out on its own
    await db.raw(`UPDATE signals SET story_id = NULL WHERE id = ?`, [uuid(7)])
    await check()
    // a headline rewritten (the page for search engines may change) and a delete
    await db.raw(`UPDATE signals SET title = 'Flood in Valencia, toll rises' WHERE id = ?`, [uuid(1)])
    await db.raw(`DELETE FROM signals WHERE id = ?`, [uuid(4)])
    await check()
    // the job's own table empties
    expect(((await db.raw('SELECT count(*)::int AS n FROM story_changes')).rows as Array<{ n: number }>)[0].n).toBe(0)
  }, 60_000)

  it('side by side: a story is counted once asked, and kept up to date after that; the others\' notes let go', async () => {
    const { db } = await import('../../db/postgres')
    delete process.env.STORY_TOTALS
    await db.raw('TRUNCATE story_totals, story_changes')
    await db.raw(`INSERT INTO signals (id, story_id, status, original_urls, created_at, title)
                  VALUES (?, ?, 'verified', ARRAY['https://abc.net.au/x'], ?, 'Bushfire near Perth'),
                         (?, ?, 'pending', ARRAY['https://smh.com.au/y'], ?, 'Bushfire spreads')`,
      [uuid(20), uuid(20), hour(80), uuid(21), uuid(20), hour(81)])
    await recomputeChanged()
    expect((await db.raw('SELECT count(*)::int AS n FROM story_totals')).rows[0].n).toBe(0)   // nobody asked yet
    const countsOf = async () => (await db.raw(storyCountsSql(true), [[uuid(21)], ...storyCountsBindings()])).rows as StoryCountRow[]
    expect(await compareWithTotals(await countsOf(), Date.now(), 1)).toMatchObject({ missing: 1 })
    await recomputeChanged()
    expect(await compareWithTotals(await countsOf(), Date.now(), 1)).toMatchObject({ same: 1 })
    // a change to the asked story: counted at the next run
    expect([...(await servedTotals([uuid(20)])).keys()]).toEqual([uuid(20)])
    await db.raw(`UPDATE signals SET original_urls = original_urls || ARRAY['https://perthnow.com.au/z'] WHERE id = ?`, [uuid(21)])
    expect(await compareWithTotals(await countsOf(), Date.now(), 1)).toMatchObject({ pending: 1 })
    // phase 2: while the change waits, the story isn't served (the live count answers)
    expect((await servedTotals([uuid(20)])).size).toBe(0)
    await recomputeChanged()
    expect(await compareWithTotals(await countsOf(), Date.now(), 1)).toMatchObject({ same: 1 })
    expect((await servedTotals([uuid(20)])).get(uuid(20))).toMatchObject({ outlets: 3, outlets_all: 3 })
    expect(((await db.raw('SELECT count(*)::int AS n FROM story_changes')).rows as Array<{ n: number }>)[0].n).toBe(0)
  }, 60_000)
})
