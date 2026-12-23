/**
 * Repeating jobs at set clock times (Dec 15, 2026; Devon, 10:36 AM New York: "Ok to proceed with updating the
 * schedule").
 *
 * Until then the collector's repeating jobs ran on setInterval, so their times counted from the collector's last
 * start: every deploy moved them, and the 3-, 4- and 6-hourly jobs all fired together every 12 hours after a start
 * (2:14 PM and 2:14 AM New York on Dec 15, after the 2:14 AM start; two of them at 8:14 AM, six minutes before that
 * morning's spike). A ClockSlot ties a job to set UTC hours and a minute of its own, the same every day whatever the
 * start time, so the jobs never fire together and each runs once in the quiet 3-6 PM New York hours (load per
 * processor 1.37-1.51 over Dec 8-14, against 2.06-2.31 at 4-6 AM). Only when a job runs changes: what it does, how
 * often it runs and its start-up run stay as they were.
 */

export interface ClockSlot {
  /** Hours between runs; divides 24, so the times are the same every day */
  everyHours: number
  /** The day's first UTC hour it runs at (0 to everyHours - 1); then every everyHours hours */
  atHourUtc: number
  /** The minute past those hours */
  atMinute: number
}

const HOUR_MS = 3_600_000
const MINUTE_MS = 60_000

/**
 * The collector's repeating jobs (index.ts). UTC; New York is 5 hours behind in winter (4 in summer time, when each
 * runs an hour later there). None within 15 minutes of another, of the database copy (21:10 UTC, scripts/db-backup.sh)
 * or of the daily video (10:30 UTC, the recorder); each once between 20:00 and 23:00 UTC (3-6 PM New York in winter).
 */
export const COLLECTOR_SLOTS = {
  /** Stories told in two languages joined, by words then by meaning, and drifted stories split (every 3 hours):
   *  00:25, 03:25 ... 21:25 UTC = 7:25 PM, 10:25 PM, 1:25 AM, 4:25 AM, 7:25 AM, 10:25 AM, 1:25 PM, 4:25 PM New York */
  joinAcrossLanguages: { everyHours: 3, atHourUtc: 0, atMinute: 25 },
  /** Names that share reports linked (every 4 hours): 00:45, 04:45 ... 20:45 UTC = 7:45 and 11:45 PM, 3:45, 7:45 and
   *  11:45 AM, 3:45 PM New York */
  coOccurrence: { everyHours: 4, atHourUtc: 0, atMinute: 45 },
  /** Each source's reputation recomputed (every 6 hours): 02:05, 08:05, 14:05, 20:05 UTC = 9:05 PM, 3:05 AM,
   *  9:05 AM, 3:05 PM New York */
  sourceReputation: { everyHours: 6, atHourUtc: 2, atMinute: 5 },
} as const satisfies Record<string, ClockSlot>

/** Throws when a slot can't repeat at the same times every day */
export function checkSlot(slot: ClockSlot): void {
  const { everyHours, atHourUtc, atMinute } = slot
  if (!Number.isInteger(everyHours) || everyHours < 1 || everyHours > 24 || 24 % everyHours !== 0) {
    throw new Error(`clock slot: everyHours ${everyHours} must divide 24`)
  }
  if (!Number.isInteger(atHourUtc) || atHourUtc < 0 || atHourUtc >= everyHours) {
    throw new Error(`clock slot: atHourUtc ${atHourUtc} must be 0 to ${everyHours - 1}`)
  }
  if (!Number.isInteger(atMinute) || atMinute < 0 || atMinute > 59) {
    throw new Error(`clock slot: atMinute ${atMinute} must be 0 to 59`)
  }
}

/** The slot's first time strictly after `after` */
export function nextSlotTime(slot: ClockSlot, after: Date): Date {
  checkSlot(slot)
  const t = after.getTime()
  const dayStart = new Date(t)
  dayStart.setUTCHours(0, 0, 0, 0)
  const first = dayStart.getTime() + slot.atHourUtc * HOUR_MS + slot.atMinute * MINUTE_MS
  const step = slot.everyHours * HOUR_MS
  return new Date(first + (Math.floor((t - first) / step) + 1) * step)
}

/** The slot's times in one UTC day, as minutes after midnight */
export function slotMinutesOfDay(slot: ClockSlot): number[] {
  checkSlot(slot)
  const out: number[] = []
  for (let h = slot.atHourUtc; h < 24; h += slot.everyHours) out.push(h * 60 + slot.atMinute)
  return out
}

export interface ClockTimerOptions {
  /** Told of a job that throws or whose promise fails (the collector's jobs log their own failures) */
  onError?: (err: unknown) => void
  /** For tests */
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

/**
 * Runs `job` at each of the slot's times from now on and returns a function that stops it. After each run the next
 * time is worked out from the clock again, so the runs never drift; a timer that wakes early waits for its time, and
 * one that wakes late (the process busy, the clock moved) runs once and goes on from the next time.
 */
export function everyAtClock(slot: ClockSlot, job: () => unknown, opts: ClockTimerOptions = {}): () => void {
  checkSlot(slot)
  const now = opts.now ?? Date.now
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => {
    const handle = setTimeout(fn, ms)
    handle.unref?.()
    return handle
  })
  const clearTimer = opts.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const onError = opts.onError ?? ((err: unknown) => console.error('[clock-slots] job failed', err))
  let stopped = false
  let handle: unknown = null
  let target = nextSlotTime(slot, new Date(now()))

  const arm = () => { handle = setTimer(fire, Math.max(0, target.getTime() - now())) }
  function fire() {
    if (stopped) return
    if (now() < target.getTime() - 1000) { arm(); return }
    target = nextSlotTime(slot, new Date(Math.max(now(), target.getTime())))
    arm()
    try {
      const result = job()
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        (result as PromiseLike<unknown>).then(undefined, onError)
      }
    } catch (err) {
      onError(err)
    }
  }

  arm()
  return () => {
    stopped = true
    if (handle !== null) clearTimer(handle)
  }
}
