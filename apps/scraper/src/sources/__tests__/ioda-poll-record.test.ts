/**
 * What each IODA poll did, kept for the status file (Dec 14, 2026): no outage report was stored after Dec 13, 00:50
 * UTC while IODA had three that met every rule (Nigeria twice and Mauritania on Dec 14), and nothing showed why,
 * because a report that wasn't stored was logged at debug as "likely a duplicate".
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const insertAndCorrelate = vi.fn()
const fetchWithResilience = vi.fn()
vi.mock('../../lib/redis', () => ({ redis: {} }))
vi.mock('../../pipeline/insert-signal', () => ({ insertAndCorrelate: (...a: unknown[]) => insertAndCorrelate(...a) }))
vi.mock('../../lib/fetch-with-resilience', () => ({
  fetchWithResilience: (...a: unknown[]) => fetchWithResilience(...a),
  CircuitOpenError: class CircuitOpenError extends Error {},
}))

const { startIodaPoller, describeError, IODA_LAST_KEY, IODA_LAST_OK_KEY, IODA_TIMEOUT_MS, CATCH_UP_MAX_S, lookBackS } = await import('../ioda')
const { CircuitOpenError } = await import('../../lib/fetch-with-resilience')

const now = () => Math.floor(Date.now() / 1000)
const answer = (events: unknown[]) => JSON.stringify({ type: 'outages.events', data: events })
const nigeria = () => ({ location: 'country/NG', location_name: 'Nigeria', start: now() - 3600, duration: 3600, datasource: 'bgp', score: 2928 })

function fakeRedis() {
  const kept = new Map<string, string>()
  return {
    kept,
    get: vi.fn(async (k: string) => kept.get(k) ?? null),
    setex: vi.fn(async (k: string, _s: number, v: string) => { kept.set(k, v); return 'OK' }),
    set: vi.fn(async (k: string, v: string) => { kept.set(k, v); return 'OK' }),
  }
}
const db = { raw: vi.fn(() => 'point') }

async function onePoll(redis: ReturnType<typeof fakeRedis>) {
  const stop = startIodaPoller(db as never, redis as never, null)
  await vi.waitFor(() => expect(redis.kept.has(IODA_LAST_KEY)).toBe(true))
  stop()
  return JSON.parse(redis.kept.get(IODA_LAST_KEY)!)
}

describe('each IODA poll keeps what it did', () => {
  beforeEach(() => { insertAndCorrelate.mockReset(); fetchWithResilience.mockReset() })

  it('a stored report', async () => {
    fetchWithResilience.mockResolvedValue(answer([nigeria()]))
    insertAndCorrelate.mockResolvedValue({ id: 'x' })
    const rec = await onePoll(fakeRedis())
    expect(rec).toMatchObject({ ok: true, events: 1, picked: 1, created: 1, known: 0, merged: 0, failed: 0 })
    expect(rec.error).toBeUndefined()
    expect(typeof rec.ms).toBe('number')
  })

  it("a report the database refused, with the database's code and message, no longer called a duplicate", async () => {
    fetchWithResilience.mockResolvedValue(answer([nigeria()]))
    insertAndCorrelate.mockRejectedValue(Object.assign(new Error('null value in column "x" of relation "signals" violates not-null constraint'), { code: '23502' }))
    const redis = fakeRedis()
    const rec = await onePoll(redis)
    expect(rec).toMatchObject({ ok: false, picked: 1, created: 0, failed: 1, error: { stage: 'store', code: '23502' } })
    expect(rec.error.message).toContain('violates not-null constraint')
    expect(rec.error.message).not.toContain('"')
    // not marked as reported, so the next poll tries it again
    expect([...redis.kept.keys()].some(k => k.startsWith('ioda:event:'))).toBe(false)
  })

  it('an outage already reported, and one the store step merged into a stored report', async () => {
    fetchWithResilience.mockResolvedValue(answer([nigeria()]))
    insertAndCorrelate.mockResolvedValue({ id: null, _skipped: true })
    const rec = await onePoll(fakeRedis())
    expect(rec).toMatchObject({ ok: true, created: 0, merged: 1 })
    const redis = fakeRedis()
    redis.kept.set('ioda:country:NG', '1')
    expect(await onePoll(redis)).toMatchObject({ ok: true, created: 0, known: 1 })
  })

  it('a request IODA answered with an error, and an answer that is not JSON', async () => {
    fetchWithResilience.mockRejectedValue(new Error('IODA answered 403'))
    expect(await onePoll(fakeRedis())).toMatchObject({ ok: false, error: { stage: 'fetch', message: 'IODA answered 403' } })
    fetchWithResilience.mockResolvedValue('<html>busy</html>')
    expect((await onePoll(fakeRedis())).error.stage).toBe('parse')
  })

  it('a poll skipped while the circuit is open', async () => {
    fetchWithResilience.mockRejectedValue(new CircuitOpenError('ioda'))
    expect(await onePoll(fakeRedis())).toMatchObject({ ok: false, error: { stage: 'circuit' } })
  })
})

describe('describeError', () => {
  it('keeps a short code and at most 160 characters, without quotes or angle brackets', () => {
    expect(describeError('store', Object.assign(new Error('a'.repeat(300)), { code: '23505' }))).toEqual({ stage: 'store', code: '23505', message: 'a'.repeat(160) })
    expect(describeError('fetch', Object.assign(new Error('x <b>"y"</b>'), { code: 'not a code!' }))).toEqual({ stage: 'fetch', message: 'x by/b' })
    expect(describeError('poll', 'plain')).toEqual({ stage: 'poll', message: 'plain' })
  })
})

describe('after polls that failed (Dec 14, 2026)', () => {
  beforeEach(() => { insertAndCorrelate.mockReset(); fetchWithResilience.mockReset() })
  const H = 3600

  it('waits a minute for IODA, where 20 s failed polls whose answer came a few seconds late', () => {
    expect(IODA_TIMEOUT_MS).toBe(60_000)
  })

  it('looks back 6 hours while polls keep working, and over the gap after polls that failed, up to 24 hours', () => {
    const now = 1_800_000_000
    expect(lookBackS(now, null, 6 * H)).toBe(6 * H)
    expect(lookBackS(now, now - 600, 6 * H)).toBe(6 * H)           // the last poll, 10 minutes ago
    expect(lookBackS(now, now - 1800, 6 * H)).toBe(6 * H)          // two missed polls
    expect(lookBackS(now, now - 3 * H, 6 * H)).toBe(9 * H)         // 3 hours of failed polls
    expect(lookBackS(now, now - 40 * H, 6 * H)).toBe(CATCH_UP_MAX_S)
    expect(lookBackS(now, now + 60, 6 * H)).toBe(6 * H)            // a clock ahead
  })

  it("reports an outage that began during the gap, once, and keeps the time of the poll that read IODA's answer", async () => {
    const redis = fakeRedis()
    redis.kept.set(IODA_LAST_OK_KEY, String(now() - 5 * H))         // polls failed for 5 hours
    const started = now() - 8 * H                                    // 8 hours ago: past the usual 6
    fetchWithResilience.mockResolvedValue(answer([{ ...nigeria(), start: started, duration: 4 * H }]))
    insertAndCorrelate.mockResolvedValue({ id: 'x' })
    const rec = await onePoll(redis)
    expect(rec).toMatchObject({ ok: true, picked: 1, created: 1, look_back_h: 11 })
    const url = String(fetchWithResilience.mock.calls[0][2])
    expect(Number(new URL(url).searchParams.get('from'))).toBeLessThanOrEqual(now() - 11 * H + 5)
    expect(new URL(url).searchParams.get('limit')).toBe('1000')
    expect(Number(redis.kept.get(IODA_LAST_OK_KEY))).toBeGreaterThan(now() - 60)
    // the next poll, with the gap closed, looks back 6 hours again and doesn't report it twice
    fetchWithResilience.mockResolvedValue(answer([{ ...nigeria(), start: started, duration: 4 * H }]))
    redis.kept.delete(IODA_LAST_KEY)
    const next = await onePoll(redis)
    expect(next).toMatchObject({ ok: true, picked: 0, created: 0 })
    expect(next.look_back_h).toBeUndefined()
  })

  it("doesn't move the time of the last good poll when the poll fails", async () => {
    const redis = fakeRedis()
    redis.kept.set(IODA_LAST_OK_KEY, '1797000000')
    fetchWithResilience.mockRejectedValue(new Error('IODA request timeout'))
    await onePoll(redis)
    expect(redis.kept.get(IODA_LAST_OK_KEY)).toBe('1797000000')
  })
})
