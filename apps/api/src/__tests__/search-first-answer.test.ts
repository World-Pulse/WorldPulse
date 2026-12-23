/**
 * The main search's reports (plan V3g, Oct 21, 2026): Meilisearch first, then
 * Postgres too, the first answer winning. Live that day, broad searches
 * ("ukraine", "sudan") came back from Postgres every time ("partial", no
 * category or severity counts) because Meilisearch had only 150 ms.
 * Times here are short stand-ins: alone 20 ms, 200 ms in all.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../db/postgres', () => ({ db: vi.fn() }))
vi.mock('../db/redis', () => ({ redis: {} }))
vi.mock('../lib/search', () => ({ meili: {}, setupSearchIndexes: vi.fn(), indexSignal: vi.fn(), indexPost: vi.fn() }))

import { firstAnswer, searchDates, MEILI_ALONE_MS, MEILI_MAX_MS } from '../routes/search'

const after = <T>(ms: number, value: T) => new Promise<T>(resolve => setTimeout(() => resolve(value), ms))
const never = () => new Promise<never>(() => {})

describe('the first answer wins', () => {
  it('a quick Meilisearch answers alone; Postgres is never asked', async () => {
    const pg = vi.fn(() => after(10, 'pg'))
    expect(await firstAnswer(after(5, 'meili'), pg, 20, 200)).toEqual({ from: 'meili', value: 'meili' })
    expect(pg).not.toHaveBeenCalled()
  })

  it('a slow Meilisearch still wins when it answers before Postgres (with its counts)', async () => {
    const pg = vi.fn(() => after(150, 'pg'))
    expect(await firstAnswer(after(60, 'meili'), pg, 20, 200)).toEqual({ from: 'meili', value: 'meili' })
    expect(pg).toHaveBeenCalledOnce()
  })

  it('Postgres wins when it answers first', async () => {
    expect(await firstAnswer(after(120, 'meili'), () => after(30, 'pg'), 20, 200)).toEqual({ from: 'postgres', value: 'pg' })
  })

  it('past the limit, Meilisearch is dropped and Postgres answers, however long it takes', async () => {
    const started = Date.now()
    expect(await firstAnswer(never(), () => after(300, 'pg'), 20, 200)).toEqual({ from: 'postgres', value: 'pg' })
    expect(Date.now() - started).toBeGreaterThanOrEqual(300)
  })

  it('when Meilisearch fails, Postgres answers at once', async () => {
    const started = Date.now()
    expect(await firstAnswer(Promise.reject(new Error('down')), () => after(5, 'pg'), 20, 200)).toEqual({ from: 'postgres', value: 'pg' })
    expect(Date.now() - started).toBeLessThan(20)
  })

  it('Meilisearch has 500 ms alone and 1.5 s in all (Dec 7, 2026; 150 ms alone until then)', () => {
    expect([MEILI_ALONE_MS, MEILI_MAX_MS]).toEqual([500, 1500])
  })
})

// Dec 7, 2026: a Postgres part that failed at once (an invalid "to") came back empty and won, "partial"
describe('an empty or failed Postgres answer waits for Meilisearch', () => {
  it('an empty Postgres answer does not beat a later Meilisearch one', async () => {
    expect(await firstAnswer(after(80, 'meili'), () => after(25, [] as string[]), 20, 200)).toEqual({ from: 'meili', value: 'meili' })
  })

  it('a failed Postgres answer does not beat a later Meilisearch one', async () => {
    expect(await firstAnswer(after(80, 'meili'), () => Promise.reject(new Error('timeout')), 20, 200)).toEqual({ from: 'meili', value: 'meili' })
  })

  it('Postgres with rows still wins when it answers first', async () => {
    expect(await firstAnswer(after(120, 'meili'), () => after(30, ['row']), 20, 200)).toEqual({ from: 'postgres', value: ['row'] })
  })

  it('past the limit, the empty Postgres answer is used', async () => {
    expect(await firstAnswer(never(), () => after(25, [] as string[]), 20, 200)).toEqual({ from: 'postgres', value: [] })
  })

  it('both failing is an error (the route then shows no reports)', async () => {
    await expect(firstAnswer(Promise.reject(new Error('down')), () => Promise.reject(new Error('down')), 20, 200)).rejects.toThrow()
    await expect(firstAnswer(never(), () => Promise.reject(new Error('down')), 20, 100)).rejects.toThrow()
  })
})

describe("a search's from and to", () => {
  it('a day: from at its start, to at its end', () => {
    const d = searchDates('2026-12-05', '2026-12-06')
    expect(d).toEqual({ from: new Date('2026-12-05T00:00:00.000Z'), to: new Date('2026-12-06T23:59:59.999Z') })
  })

  it('a moment, as given (until Dec 7 a moment in "to" was an invalid date)', () => {
    const d = searchDates('2026-12-05T10:00:00Z', '2026-12-06T00:00:00Z')
    expect(d).toEqual({ from: new Date('2026-12-05T10:00:00Z'), to: new Date('2026-12-06T00:00:00Z') })
  })

  it('neither, or one of them', () => {
    expect(searchDates()).toEqual({})
    expect(searchDates(undefined, '2026-12-06')).toEqual({ to: new Date('2026-12-06T23:59:59.999Z') })
  })

  it('nonsense, or from after to, is a mistake to say so about', () => {
    expect(searchDates('yesterday')).toHaveProperty('error')
    expect(searchDates('2026-12-05', 'soon')).toHaveProperty('error')
    expect(searchDates('2026-12-06', '2026-12-05')).toHaveProperty('error')
  })
})
