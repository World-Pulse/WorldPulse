/**
 * The split pass pauses for the collector's other work (Dec 25, 2026; pipeline/story-split.ts slicePauser).
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))
vi.mock('../../lib/postgres', () => ({ db: {} }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { slicePauser, SPLIT_SLICE_MS } = await import('../story-split')

describe('the split pass pauses', () => {
  it('only once the slice has run out, then starts a new slice', async () => {
    let t = 1_000
    const pause = vi.fn(async () => undefined)
    const p = slicePauser(50, () => t, pause)
    t += 10; await p()
    expect(pause).not.toHaveBeenCalled()
    t += 45; await p()
    expect(pause).toHaveBeenCalledTimes(1)
    t += 20; await p()
    expect(pause).toHaveBeenCalledTimes(1)
    t += 40; await p()
    expect(pause).toHaveBeenCalledTimes(2)
  })
  it('keeps each hold of the thread short', () => {
    expect(SPLIT_SLICE_MS).toBeLessThanOrEqual(100)
  })
})
