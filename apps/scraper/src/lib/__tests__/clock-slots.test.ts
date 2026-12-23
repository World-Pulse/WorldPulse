/**
 * Dec 15, 2026: the collector's repeating jobs at set clock times (lib/clock-slots.ts) instead of counting from the
 * collector's last start, so they never fire together and each runs once in the quiet 3-6 PM New York hours.
 */
import { describe, it, expect } from 'vitest'
import { COLLECTOR_SLOTS, checkSlot, everyAtClock, nextSlotTime, slotMinutesOfDay, type ClockSlot } from '../clock-slots'

const at = (iso: string) => new Date(iso)
const iso = (d: Date) => d.toISOString()

describe('nextSlotTime', () => {
  const join: ClockSlot = { everyHours: 3, atHourUtc: 0, atMinute: 25 }
  it('gives the next time strictly after the moment', () => {
    expect(iso(nextSlotTime(join, at('2026-12-15T16:30:00Z')))).toBe('2026-12-15T18:25:00.000Z')
    expect(iso(nextSlotTime(join, at('2026-12-15T18:25:00Z')))).toBe('2026-12-15T21:25:00.000Z')
    expect(iso(nextSlotTime(join, at('2026-12-15T18:24:59.999Z')))).toBe('2026-12-15T18:25:00.000Z')
  })
  it('crosses midnight', () => {
    expect(iso(nextSlotTime(join, at('2026-12-15T23:30:00Z')))).toBe('2026-12-16T00:25:00.000Z')
    expect(iso(nextSlotTime(join, at('2026-12-31T22:00:00Z')))).toBe('2027-01-01T00:25:00.000Z')
  })
  it('handles a first hour after midnight and moments before it', () => {
    const rep: ClockSlot = { everyHours: 6, atHourUtc: 2, atMinute: 5 }
    expect(iso(nextSlotTime(rep, at('2026-12-15T00:10:00Z')))).toBe('2026-12-15T02:05:00.000Z')
    expect(iso(nextSlotTime(rep, at('2026-12-15T15:00:00Z')))).toBe('2026-12-15T20:05:00.000Z')
    expect(iso(nextSlotTime(rep, at('2026-12-15T21:00:00Z')))).toBe('2026-12-16T02:05:00.000Z')
  })
  it('is the same whatever the start: the old timers moved with every restart', () => {
    const co: ClockSlot = { everyHours: 4, atHourUtc: 0, atMinute: 45 }
    for (const start of ['2026-12-15T07:14:29Z', '2026-12-15T16:02:00Z', '2026-12-15T16:44:59Z']) {
      expect(iso(nextSlotTime(co, at(start))).slice(11, 16)).toMatch(/^(00|04|08|12|16|20):45$/)
    }
  })
})

describe('checkSlot', () => {
  it('refuses slots that cannot repeat at the same times each day', () => {
    expect(() => checkSlot({ everyHours: 5, atHourUtc: 0, atMinute: 0 })).toThrow(/divide 24/)
    expect(() => checkSlot({ everyHours: 3, atHourUtc: 3, atMinute: 0 })).toThrow(/atHourUtc/)
    expect(() => checkSlot({ everyHours: 3, atHourUtc: 0, atMinute: 60 })).toThrow(/atMinute/)
    expect(() => checkSlot({ everyHours: 0, atHourUtc: 0, atMinute: 0 })).toThrow()
  })
})

describe('COLLECTOR_SLOTS', () => {
  const slots = Object.entries(COLLECTOR_SLOTS) as [string, ClockSlot][]
  const all = slots.flatMap(([job, slot]) => slotMinutesOfDay(slot).map(m => ({ job, m })))
  const gap = (a: number, b: number) => { const d = Math.abs(a - b) % 1440; return Math.min(d, 1440 - d) }

  it('keeps how often each job runs: every 3, 4 and 6 hours, as before', () => {
    expect(COLLECTOR_SLOTS.joinAcrossLanguages.everyHours).toBe(3)
    expect(COLLECTOR_SLOTS.coOccurrence.everyHours).toBe(4)
    expect(COLLECTOR_SLOTS.sourceReputation.everyHours).toBe(6)
    expect(all).toHaveLength(8 + 6 + 4)
  })
  it('never runs two of them within 15 minutes of each other', () => {
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        if (all[i].job !== all[j].job) expect(gap(all[i].m, all[j].m), `${all[i].job} / ${all[j].job}`).toBeGreaterThanOrEqual(15)
      }
    }
  })
  it('stays 15 minutes or more from the database copy (21:10 UTC) and the daily video (10:30 UTC)', () => {
    for (const { job, m } of all) {
      expect(gap(m, 21 * 60 + 10), job).toBeGreaterThanOrEqual(15)
      expect(gap(m, 10 * 60 + 30), job).toBeGreaterThanOrEqual(15)
    }
  })
  it('runs each job once between 20:00 and 23:00 UTC, 3-6 PM New York in winter', () => {
    for (const [job, slot] of slots) {
      expect(slotMinutesOfDay(slot).filter(m => m >= 20 * 60 && m < 23 * 60), job).toHaveLength(1)
    }
  })
})

describe('everyAtClock', () => {
  function harness(startIso: string) {
    let now = at(startIso).getTime()
    const timers: { fn: () => void, due: number }[] = []
    const opts = {
      now: () => now,
      setTimer: (fn: () => void, ms: number) => { const t = { fn, due: now + ms }; timers.push(t); return t },
      clearTimer: (h: unknown) => { const i = timers.indexOf(h as never); if (i >= 0) timers.splice(i, 1) },
    }
    const wakeAt = (whenIso: string) => {
      now = at(whenIso).getTime()
      const t = timers.shift()
      if (!t) throw new Error('no timer armed')
      t.fn()
    }
    return { opts, timers, wakeAt, setNow: (whenIso: string) => { now = at(whenIso).getTime() } }
  }
  const slot: ClockSlot = { everyHours: 3, atHourUtc: 0, atMinute: 25 }

  it('waits for the next set time, runs once, then arms the one after', () => {
    const h = harness('2026-12-15T16:30:00Z')
    let runs = 0
    everyAtClock(slot, () => { runs++ }, h.opts)
    expect(h.timers).toHaveLength(1)
    expect(new Date(h.timers[0].due).toISOString()).toBe('2026-12-15T18:25:00.000Z')
    h.wakeAt('2026-12-15T18:25:00.050Z')
    expect(runs).toBe(1)
    expect(new Date(h.timers[0].due).toISOString()).toBe('2026-12-15T21:25:00.000Z')
  })
  it('a timer that wakes early waits for its time instead of running twice', () => {
    const h = harness('2026-12-15T16:30:00Z')
    let runs = 0
    everyAtClock(slot, () => { runs++ }, h.opts)
    h.wakeAt('2026-12-15T18:24:50Z')
    expect(runs).toBe(0)
    expect(new Date(h.timers[0].due).toISOString()).toBe('2026-12-15T18:25:00.000Z')
    h.wakeAt('2026-12-15T18:25:00Z')
    expect(runs).toBe(1)
    expect(new Date(h.timers[0].due).toISOString()).toBe('2026-12-15T21:25:00.000Z')
  })
  it('a timer that wakes hours late runs once and goes on from the next time', () => {
    const h = harness('2026-12-15T16:30:00Z')
    let runs = 0
    everyAtClock(slot, () => { runs++ }, h.opts)
    h.wakeAt('2026-12-15T22:00:00Z')
    expect(runs).toBe(1)
    expect(new Date(h.timers[0].due).toISOString()).toBe('2026-12-16T00:25:00.000Z')
  })
  it('keeps going when a job throws or its promise fails, and reports it', async () => {
    const h = harness('2026-12-15T16:30:00Z')
    const errors: unknown[] = []
    let n = 0
    everyAtClock(slot, () => { n++; if (n === 1) throw new Error('boom'); return Promise.reject(new Error('late boom')) },
      { ...h.opts, onError: e => errors.push(e) })
    h.wakeAt('2026-12-15T18:25:00Z')
    h.wakeAt('2026-12-15T21:25:00Z')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(n).toBe(2)
    expect(errors.map(e => (e as Error).message)).toEqual(['boom', 'late boom'])
    expect(h.timers).toHaveLength(1)
  })
  it('stops', () => {
    const h = harness('2026-12-15T16:30:00Z')
    const stop = everyAtClock(slot, () => undefined, h.opts)
    stop()
    expect(h.timers).toHaveLength(0)
  })
})
