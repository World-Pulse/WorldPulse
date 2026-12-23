/**
 * The health check's count of located reports (Nov 30, 2026): counted in the background, at most once every
 * 5 minutes per process, so a busy database never holds a health check (it took 6 to 7 seconds) and a count too slow
 * to finish isn't started again by every check.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ counts: 0, fail: false, setex: [] as unknown[][] }))

function builder() {
  const b: Record<string, unknown> = {}
  for (const m of ['whereNotNull', 'whereIn', 'where', 'count']) b[m] = () => b
  b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => {
    h.counts++
    return (h.fail ? Promise.reject(new Error('canceling statement due to statement timeout')) : Promise.resolve([{ count: '27' }])).then(ok, bad)
  }
  return b
}

vi.mock('../db/postgres', () => ({ db: Object.assign(() => builder(), { raw: (s: string) => s }) }))
vi.mock('../db/redis', () => ({ redis: { setex: vi.fn(async (...a: unknown[]) => { h.setex.push(a); return 'OK' }) } }))
vi.mock('kafkajs', () => ({ Kafka: vi.fn() }))

const { countMapSignals, forgetMapCount, MAP_COUNT_EVERY_MS } = await import('../routes/health')

beforeEach(() => { h.counts = 0; h.fail = false; h.setex = []; forgetMapCount() })

describe("the health check's map count", () => {
  it('counts and keeps the count for 5 minutes', async () => {
    await countMapSignals(1_000_000)
    expect(h.counts).toBe(1)
    expect(h.setex).toHaveLength(1)
    expect(h.setex[0]![0]).toBe('signals:map:health:24h')
    expect(JSON.parse(String(h.setex[0]![2]))).toMatchObject({ map_signals_with_geo_24h: 27, geo_coverage_status: 'healthy' })
  })

  it('a count too slow to finish is tried again only after 5 minutes, and never throws', async () => {
    h.fail = true
    await expect(countMapSignals(1_000_000)).resolves.toBeUndefined()
    await countMapSignals(1_000_000 + 60_000)
    expect(h.counts).toBe(1)
    expect(h.setex).toHaveLength(0)
    await countMapSignals(1_000_000 + MAP_COUNT_EVERY_MS)
    expect(h.counts).toBe(2)
  })

  it('one count at a time', async () => {
    const a = countMapSignals(1_000_000)
    const b = countMapSignals(1_000_000 + MAP_COUNT_EVERY_MS)
    await Promise.all([a, b])
    expect(h.counts).toBe(1)
  })
})
