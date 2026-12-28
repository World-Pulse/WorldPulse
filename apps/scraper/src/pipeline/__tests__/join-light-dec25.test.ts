/**
 * The hourly light joining pass (Dec 25, 2026; pipeline/join-light.ts, option 1 of the join-frequency test).
 */
import { describe, it, expect, vi } from 'vitest'

const store = new Map<string, string>()
vi.mock('../../lib/redis', () => ({ redis: { setex: vi.fn(async (k: string, _t: number, v: string) => { store.set(k, v); return 'OK' }) } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})
vi.mock('../correlate', () => ({ joinStoriesAcrossLanguages: vi.fn() }))
vi.mock('../join-meaning', () => ({ joinStoriesByMeaning: vi.fn() }))

const { lightDue, runLightJoin, LIGHT_JOIN_HOURS, LIGHT_JOIN_MIN, LIGHT_WORDS_KEY, LIGHT_MEANING_KEY, LIGHT_LAST_KEY } = await import('../join-light')

const at = (h: number) => new Date(Date.UTC(2026, 11, 26, h, 25))

describe('when the light pass runs', () => {
  it('runs in the hours between the full runs (every 3 hours from 0 UTC), not in a full run\'s hour', () => {
    const due = Array.from({ length: 24 }, (_, h) => h).filter(h => lightDue(at(h), 3, 0))
    expect(due).not.toContain(0)
    expect(due).not.toContain(3)
    expect(due).not.toContain(21)
    expect(due).toContain(1)
    expect(due).toContain(2)
  })
  it('skips the daily video\'s hour (10 UTC)', () => {
    expect(lightDue(at(10), 3, 0)).toBe(false)
    expect(lightDue(at(11), 3, 0)).toBe(true)
  })
  it('has no end date, unlike the test', () => {
    expect(lightDue(new Date(Date.UTC(2027, 5, 1, 1, 25)), 3, 0)).toBe(true)
  })
})

describe('a light run', () => {
  it('runs both passes over 12 hours, the meaning pass at the stricter bar, each with its own record', async () => {
    const words = vi.fn(async () => 3)
    const meaning = vi.fn(async () => ({ proposed: 9, joined: 7 }))
    const r = await runLightJoin({ words, meaning })
    expect(words).toHaveBeenCalledWith(LIGHT_JOIN_HOURS, LIGHT_WORDS_KEY)
    expect(meaning).toHaveBeenCalledWith({ hours: 12, min: 0.85, recordKey: LIGHT_MEANING_KEY })
    expect(LIGHT_JOIN_MIN).toBeGreaterThan(0.75)
    expect(r).toMatchObject({ words: 3, proposed: 9, joined: 7 })
    expect(JSON.parse(store.get(LIGHT_LAST_KEY)!)).toMatchObject({ hours: 12, min: 0.85, words: 3, proposed: 9, joined: 7 })
  })
  it('still runs the meaning pass when the words pass fails', async () => {
    const meaning = vi.fn(async () => ({ proposed: 1, joined: 1 }))
    const r = await runLightJoin({ words: async () => { throw new Error('db') }, meaning })
    expect(meaning).toHaveBeenCalled()
    expect(r).toMatchObject({ words: 0, joined: 1 })
  })
})
