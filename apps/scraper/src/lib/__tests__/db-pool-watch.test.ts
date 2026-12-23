import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'

const { mockRecordCrash, mockAddFields } = vi.hoisted(() => ({
  mockRecordCrash: vi.fn().mockResolvedValue(undefined),
  mockAddFields:   vi.fn(),
}))
vi.mock('../process-health.js', () => ({
  recordProcessCrash: mockRecordCrash,
  addHeartbeatFields: mockAddFields,
}))

import { watchPool, watchDbPool, restartForStuckPool, STUCK_AFTER_MS, CHECK_EVERY_MS } from '../db-pool-watch.js'

/** A stand-in for Knex's tarn pool: its counts are set by the test, its events emitted by it */
class FakePool extends EventEmitter {
  used = 0
  free = 0
  waiting = 0
  numUsed(): number { return this.used }
  numFree(): number { return this.free }
  numPendingAcquires(): number { return this.waiting }
}

describe('watchPool (Dec 4, 2026)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('stuck: queries wait, every connection held, none given back for 10 minutes: onStuck once', () => {
    const pool = new FakePool()
    const onStuck = vi.fn()
    const watch = watchPool(pool, onStuck)
    pool.used = 10; pool.free = 0; pool.waiting = 4
    vi.advanceTimersByTime(STUCK_AFTER_MS)                   // the clock starts at the first check that finds it
    expect(onStuck).not.toHaveBeenCalled()
    vi.advanceTimersByTime(CHECK_EVERY_MS)
    expect(onStuck).toHaveBeenCalledTimes(1)
    expect(onStuck).toHaveBeenCalledWith({ minutes: 10, used: 10, waiting: 4 })
    vi.advanceTimersByTime(30 * 60_000)
    expect(onStuck).toHaveBeenCalledTimes(1)
    watch.stop()
  })

  it('busy but moving: connections keep coming back, so never stuck, however long it lasts', () => {
    const pool = new FakePool()
    const onStuck = vi.fn()
    const watch = watchPool(pool, onStuck)
    pool.used = 10; pool.free = 0; pool.waiting = 6
    for (let minute = 0; minute < 120; minute++) {
      vi.advanceTimersByTime(60_000)
      if (minute % 2 === 0) pool.emit('release', {})           // a query ends every 2 minutes (the statement limit)
    }
    expect(onStuck).not.toHaveBeenCalled()
    watch.stop()
  })

  it('a burst after a quiet hour is not stuck at once', () => {
    const pool = new FakePool()
    const onStuck = vi.fn()
    const watch = watchPool(pool, onStuck)
    pool.used = 2; pool.free = 2; pool.waiting = 0
    vi.advanceTimersByTime(60 * 60_000)                      // quiet: nothing given back, nothing waiting
    pool.used = 10; pool.free = 0; pool.waiting = 3
    vi.advanceTimersByTime(5 * 60_000)
    expect(onStuck).not.toHaveBeenCalled()
    pool.emit('release', {})
    vi.advanceTimersByTime(9 * 60_000)
    expect(onStuck).not.toHaveBeenCalled()
    watch.stop()
  })

  it('no connection held (the database not taking new ones): no restart', () => {
    const pool = new FakePool()
    const onStuck = vi.fn()
    const watch = watchPool(pool, onStuck)
    pool.used = 0; pool.free = 0; pool.waiting = 5
    vi.advanceTimersByTime(60 * 60_000)
    expect(onStuck).not.toHaveBeenCalled()
    watch.stop()
  })

  it('counts the pool timeouts and keeps the last one\'s time', () => {
    vi.setSystemTime(new Date('2026-12-04T03:00:00Z'))
    const pool = new FakePool()
    const watch = watchPool(pool, vi.fn())
    expect(watch.stats()).toEqual({ timeouts: 0, lastTimeoutAt: null })
    pool.emit('acquireFail', 1, new Error('timeout'))
    vi.setSystemTime(new Date('2026-12-04T03:05:00Z'))
    pool.emit('acquireFail', 2, new Error('timeout'))
    expect(watch.stats()).toEqual({ timeouts: 2, lastTimeoutAt: '2026-12-04T03:05:00.000Z' })
    watch.stop()
  })

  it('a pool that throws when read is skipped, not fatal', () => {
    const pool = new FakePool()
    pool.numPendingAcquires = () => { throw new Error('destroyed') }
    const onStuck = vi.fn()
    const watch = watchPool(pool, onStuck)
    expect(() => vi.advanceTimersByTime(30 * 60_000)).not.toThrow()
    expect(onStuck).not.toHaveBeenCalled()
    watch.stop()
  })
})

describe('watchDbPool', () => {
  beforeEach(() => { mockAddFields.mockClear() })

  it('no pool: nothing watched', () => {
    expect(watchDbPool(undefined)).toBeNull()
    expect(mockAddFields).not.toHaveBeenCalled()
  })

  it('puts the timeouts in the heartbeat once there has been one', () => {
    const pool = new FakePool()
    const watch = watchDbPool(pool)!
    const fields = mockAddFields.mock.calls[0]![0] as () => Record<string, string>
    expect(fields()).toEqual({})
    pool.emit('acquireFail', 1, new Error('timeout'))
    expect(fields()).toMatchObject({ db_pool_timeouts: '1' })
    expect(fields()['db_pool_timeout_last_at']).toMatch(/^\d{4}-\d\d-\d\dT/)
    watch.stop()
  })
})

describe('restartForStuckPool', () => {
  it('records "stuckPool" and exits 1, so Docker starts it again with a fresh pool', async () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    await restartForStuckPool({ minutes: 10, used: 10, waiting: 4 })
    expect(mockRecordCrash).toHaveBeenCalledWith('stuckPool', expect.stringContaining('no connection given back for 10 min'), undefined)
    expect(exitSpy).toHaveBeenCalledWith(1)
    exitSpy.mockRestore()
  })
})
