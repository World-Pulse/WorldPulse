/**
 * Continuous reading and slow feeds read less often (Dec 24, 2026; claude/collector-speed-tests-dec24.md).
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { readContinuously, feedPace, slowFeedDue, SLOW_FEED_GAP_MS, readerTimingSummary } = await import('../news-rss')

const NOW = Date.parse('2026-12-24T19:00:00Z')
const ago = (h: number) => new Date(NOW - h * 3_600_000).toUTCString()

describe('continuous reading', () => {
  it('reads every item once, never more than the readers at a time', async () => {
    let active = 0, most = 0
    const done: number[] = []
    await readContinuously(Array.from({ length: 40 }, (_, i) => i), 6, async (i) => {
      active++; most = Math.max(most, active)
      await new Promise(r => setTimeout(r, (i * 7) % 5))
      done.push(i); active--
    })
    expect(done.sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i))
    expect(most).toBe(6)
  })

  it("doesn't wait for a slow item: the others carry on past it", async () => {
    vi.useFakeTimers()
    const finished: Array<[number, number]> = []
    const t0 = Date.now()
    const p = readContinuously([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 6, async (i) => {
      await new Promise(r => setTimeout(r, i === 0 ? 100_000 : 1_000))
      finished.push([i, Date.now() - t0])
    })
    await vi.advanceTimersByTimeAsync(3_500)
    // in rounds, items 6-11 would wait 100 s for item 0; here five readers finish them within 3 s
    expect(finished.filter(([i]) => i >= 6).length).toBe(6)
    await vi.advanceTimersByTimeAsync(100_000)
    await p
    vi.useRealTimers()
  })

  it('stops taking new items once told to stop', async () => {
    let n = 0
    await readContinuously(Array.from({ length: 30 }, (_, i) => i), 3, async () => { n++ }, () => n >= 5)
    expect(n).toBeLessThan(8)
  })
})

describe("a feed's pace", () => {
  it("counts the last day's items", () => {
    expect(feedPace([ago(1), ago(5), ago(20), ago(30), ago(50)], NOW)).toBe(3)
  })
  it('scales a short list over the hours it spans', () => {
    expect(feedPace([ago(1), ago(2), ago(3), ago(4)], NOW)).toBe(24)
  })
  it('knows nothing from fewer than two dated items', () => {
    expect(feedPace([ago(1)], NOW)).toBeNull()
    expect(feedPace([undefined, 'not a date'], NOW)).toBeNull()
  })
})

describe('slow feeds read every two hours', () => {
  it('reads a feed posting 4 or more a day, or of unknown pace, every pass', () => {
    expect(slowFeedDue(4, ago(0.1), NOW)).toBe(true)
    expect(slowFeedDue(null, ago(0.1), NOW)).toBe(true)
    expect(slowFeedDue(NaN, ago(0.1), NOW)).toBe(true)
  })
  it('leaves a slow feed read within two hours, and reads it again after', () => {
    expect(slowFeedDue(1, new Date(NOW - SLOW_FEED_GAP_MS + 60_000).toISOString(), NOW)).toBe(false)
    expect(slowFeedDue(1, new Date(NOW - SLOW_FEED_GAP_MS).toISOString(), NOW)).toBe(true)
    expect(slowFeedDue(1, undefined, NOW)).toBe(true)
  })
})

describe('the timing log', () => {
  it('reports the thread delay, the last cycle and slow feeds skipped', () => {
    const s = readerTimingSummary() as Record<string, any>
    expect(s).toHaveProperty('loop_delay_ms')
    expect(s.loop_delay_ms).toMatchObject({ mean: expect.any(Number), p99: expect.any(Number), max: expect.any(Number) })
    expect(s).toHaveProperty('last_cycle', null)
    expect(s).toHaveProperty('slow_skipped', 0)
  })
})
