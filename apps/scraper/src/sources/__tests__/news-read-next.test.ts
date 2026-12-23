/**
 * Feeds read out of turn (Dec 6, 2026): pickReadNext decides which asked feeds the news reader reads now, and
 * owedMinutes how much sooner an out-of-turn read got its new articles than the cycle did (Dec 8: measured at the
 * cycle's next read of the feed).
 */

import { describe, it, expect } from 'vitest'
import {
  pickReadNext, owedMinutes, OWED_KEEP_MS,
  READ_NEXT_MAX, READ_NEXT_GAP_MS, READ_NEXT_QUIET_GAP_MS, READ_NEXT_FRESH_MS, READ_NEXT_STALE_MS,
} from '../news-rss'

const NOW = Date.parse('2026-12-06T22:00:00Z')
const MIN = 60_000
const all = () => true
const none = new Map<string, number>()

describe('pickReadNext', () => {
  it('reads asked feeds, oldest ask first, at most READ_NEXT_MAX a check; the rest wait', () => {
    const asked = Array.from({ length: READ_NEXT_MAX + 2 }, (_, i) => ({ id: `f${i}`, at: NOW - (i + 1) * 10_000 }))
    const pick = pickReadNext(asked, NOW, { canRead: all, cycleReadAt: none, ownReadAt: none })
    // the oldest asks first: f{READ_NEXT_MAX + 1}, then down (2 a check since Dec 14, 2026)
    expect(pick.read).toEqual(Array.from({ length: READ_NEXT_MAX }, (_, i) => `f${READ_NEXT_MAX + 1 - i}`))
    expect(pick.drop).toEqual([])
  })

  it('drops an ask the cycle or an out-of-turn read answered since (it read the feed after the ask)', () => {
    const asked = [{ id: 'a', at: NOW - 5 * MIN }, { id: 'b', at: NOW - 5 * MIN }, { id: 'c', at: NOW - 5 * MIN }]
    const pick = pickReadNext(asked, NOW, {
      canRead: all,
      cycleReadAt: new Map([['a', NOW - 4 * MIN], ['c', NOW - 20 * MIN]]),
      ownReadAt: new Map([['b', NOW - 1 * MIN]]),
    })
    expect(pick.drop.sort()).toEqual(['a', 'b'])
    expect(pick.covered).toBe(2)
    expect(pick.read).toEqual(['c'])
  })

  it('drops asks older than READ_NEXT_STALE_MS and feeds not read out of turn', () => {
    const asked = [{ id: 'old', at: NOW - READ_NEXT_STALE_MS - 1 }, { id: 'parked', at: NOW - MIN }, { id: 'ok', at: NOW - MIN }]
    const pick = pickReadNext(asked, NOW, { canRead: id => id !== 'parked', cycleReadAt: none, ownReadAt: none })
    expect(pick.drop.sort()).toEqual(['old', 'parked'])
    expect(pick.stale).toBe(1)
    expect(pick.read).toEqual(['ok'])
  })

  it('keeps an ask waiting while the feed was just read (before the ask), is quiet, or is being read by the cycle', () => {
    const at = NOW - 30_000
    const asked = [{ id: 'fresh', at }, { id: 'gap', at }, { id: 'quiet', at }, { id: 'busy', at }, { id: 'go', at }]
    const pick = pickReadNext(asked, NOW, {
      canRead: all,
      // read by the cycle a minute before the ask: not answered, but too recent to read again yet
      cycleReadAt: new Map([['fresh', at - MIN]]),
      ownReadAt: new Map([['gap', NOW - READ_NEXT_GAP_MS + MIN], ['quiet', NOW - READ_NEXT_GAP_MS - MIN]]),
      quiet: new Set(['quiet']),
      busy: new Set(['busy']),
    })
    expect(pick.read).toEqual(['go'])
    expect(pick.drop).toEqual([])
    expect(MIN + 30_000).toBeLessThan(READ_NEXT_FRESH_MS)  // 'fresh' was read 1.5 minutes ago
  })

  it('reads a quiet feed again once READ_NEXT_QUIET_GAP_MS has passed, a busy one once the cycle is done with it', () => {
    const asked = [{ id: 'quiet', at: NOW - 10_000 }, { id: 'was-busy', at: NOW - 10_000 }]
    const pick = pickReadNext(asked, NOW, {
      canRead: all, cycleReadAt: none,
      ownReadAt: new Map([['quiet', NOW - READ_NEXT_QUIET_GAP_MS - 1]]),
      quiet: new Set(['quiet']),
    })
    expect(pick.read).toEqual(['quiet', 'was-busy'])
  })

  it('takes each feed once even when it was asked twice', () => {
    const pick = pickReadNext([{ id: 'x', at: NOW - 20_000 }, { id: 'x', at: NOW - 10_000 }], NOW, { canRead: all, cycleReadAt: none, ownReadAt: none })
    expect(pick.read).toEqual(['x'])
  })
})

describe('owedMinutes', () => {
  const H = '2026120621'
  it('counts each find from its out-of-turn read to the cycle\'s next read of the feed', () => {
    const owed = [{ at: NOW - 45 * MIN, found: 2, hour: H }, { at: NOW - 10 * MIN, found: 1, hour: H }]
    expect(owedMinutes(owed, NOW)).toEqual(new Map([[H, 100]]))
  })
  it('counts a cycle running behind in full (the guess it replaced gave 0 there)', () => {
    expect(owedMinutes([{ at: NOW - 50 * MIN, found: 3, hour: H }], NOW).get(H)).toBe(150)
  })
  it('keeps hours apart, and leaves out empty finds and finds older than OWED_KEEP_MS', () => {
    const got = owedMinutes([
      { at: NOW - 70 * MIN, found: 1, hour: '2026120620' },
      { at: NOW - 5 * MIN, found: 2, hour: H },
      { at: NOW - 3 * MIN, found: 0, hour: H },
      { at: NOW - OWED_KEEP_MS - MIN, found: 9, hour: '2026120618' },
    ], NOW)
    expect(got).toEqual(new Map([['2026120620', 70], [H, 10]]))
  })
  it('is about nothing when the cycle read the feed right after', () => {
    expect(owedMinutes([{ at: NOW - 10_000, found: 2, hour: H }], NOW).get(H)).toBe(0)
  })
})
