/**
 * Dec 8, 2026: the start-up repairs ran at every start of the scraper (17 on Dec 7), each reading days of reports
 * again with nothing left to change. Now each runs at most once a day, unless its code changed or its last run
 * changed something (lib/daily-repairs.ts).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const h = vi.hoisted(() => ({ hash: new Map<string, string>(), failRead: false, failWrite: false }))

vi.mock('../redis', () => ({
  redis: {
    hget: async (_k: string, f: string) => { if (h.failRead) throw new Error('redis down'); return h.hash.get(f) ?? null },
    hset: async (_k: string, f: string, v: string) => { if (h.failWrite) throw new Error('redis down'); h.hash.set(f, v); return 1 },
    expire: async () => 1,
  },
}))
vi.mock('../logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { runDaily, shouldRun, codeVersion, forgetVersions, DAY_MS, type RepairRecord } from '../daily-repairs'

const HOUR = 3600_000
const now = Date.parse('2026-12-08T16:00:00Z')
const record = (over: Partial<RepairRecord> = {}): RepairRecord =>
  ({ at: new Date(now - 2 * HOUR).toISOString(), code: 'abc', changed: 0, ms: 58_000, ...over })

beforeEach(() => {
  h.hash = new Map()
  h.failRead = false
  h.failWrite = false
})

describe('whether a start-up repair runs', () => {
  it('skipped: ran 2 hours ago with the same code and changed nothing', () => {
    expect(shouldRun(record(), 'abc', now)).toBe(false)
  })

  it('runs: no record yet (the first start, or the record expired)', () => {
    expect(shouldRun(null, 'abc', now)).toBe(true)
  })

  it('runs: a day or more since its last run', () => {
    expect(shouldRun(record({ at: new Date(now - DAY_MS).toISOString() }), 'abc', now)).toBe(true)
    expect(shouldRun(record({ at: new Date(now - DAY_MS + 60_000).toISOString() }), 'abc', now)).toBe(false)
  })

  it('runs: its code changed (a changed repair runs at the next start), or its code is unknown', () => {
    expect(shouldRun(record(), 'def', now)).toBe(true)
    expect(shouldRun(record({ code: 'unknown' }), 'unknown', now)).toBe(true)
  })

  it('runs: its last run changed something (it may have more to do)', () => {
    expect(shouldRun(record({ changed: 3 }), 'abc', now)).toBe(true)
  })

  it('runs: a record it can\'t read the time of, or from the future', () => {
    expect(shouldRun(record({ at: 'yesterday' }), 'abc', now)).toBe(true)
    expect(shouldRun(record({ at: new Date(now + HOUR).toISOString() }), 'abc', now)).toBe(true)
  })
})

describe('a start-up repair at most once a day', () => {
  it('the first start runs it and keeps a record; the next start skips it', async () => {
    const job = vi.fn(async () => 0)
    expect(await runDaily('copy-verifications', 'v1', job)).toBe(0)
    expect(job).toHaveBeenCalledTimes(1)
    const kept = JSON.parse(h.hash.get('copy-verifications')!)
    expect(kept).toMatchObject({ code: 'v1', changed: 0 })
    expect(typeof kept.ms).toBe('number')
    expect(await runDaily('copy-verifications', 'v1', job)).toBeNull()
    expect(job).toHaveBeenCalledTimes(1)
  })

  it('a run that changed rows: the next start runs it again', async () => {
    const job = vi.fn(async () => 12)
    await runDaily('shopping-items', 'v1', job)
    await runDaily('shopping-items', 'v1', job)
    expect(job).toHaveBeenCalledTimes(2)
  })

  it('a new version of its code runs at the next start', async () => {
    const job = vi.fn(async () => 0)
    await runDaily('html-codes', 'v1', job)
    await runDaily('html-codes', 'v2', job)
    expect(job).toHaveBeenCalledTimes(2)
  })

  it('counts what a result changed with the given count; one it can\'t count runs again', async () => {
    await runDaily('news-pins', 'v1', async () => ({ moved: 1, cleared: 0, retitled: 2 }), t => t.moved + t.cleared + t.retitled)
    expect(JSON.parse(h.hash.get('news-pins')!).changed).toBe(3)
    await runDaily('odd', 'v1', async () => 'not a number' as unknown as number)
    expect(JSON.parse(h.hash.get('odd')!).changed).toBe(1)
  })

  it('a failed run keeps no record (the next start tries again)', async () => {
    await expect(runDaily('gdelt-fips', 'v1', async () => { throw new Error('timeout') })).rejects.toThrow('timeout')
    expect(h.hash.has('gdelt-fips')).toBe(false)
  })

  it('without Redis it runs, as at every start before', async () => {
    h.failRead = true
    h.failWrite = true
    const job = vi.fn(async () => 0)
    expect(await runDaily('entity-graph', 'v1', job)).toBe(0)
    expect(await runDaily('entity-graph', 'v1', job)).toBe(0)
    expect(job).toHaveBeenCalledTimes(2)
  })
})

describe('the version of a repair\'s code', () => {
  it('the same files give the same version; a changed file a new one; a missing file "unknown"', () => {
    const dir = mkdtempSync(join(tmpdir(), 'repairs-'))
    const a = join(dir, 'a.js'), b = join(dir, 'b.js')
    writeFileSync(a, 'one'); writeFileSync(b, 'two')
    const v1 = codeVersion([a, b])
    expect(v1).toMatch(/^[0-9a-f]{12}$/)
    expect(codeVersion([a, b])).toBe(v1)
    writeFileSync(b, 'three')
    expect(codeVersion([a, b])).toBe(v1)              // worked out once per start
    forgetVersions()
    expect(codeVersion([a, b])).not.toBe(v1)
    expect(codeVersion([join(dir, 'missing.js')])).toBe('unknown')
  })
})
