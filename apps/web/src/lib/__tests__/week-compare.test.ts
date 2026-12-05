/**
 * Benchmarks (Dec 1, 2026): a week against the week before, in words (lib/week-compare.ts), and a story's place in
 * its week (lib/week-rank.ts).
 */
import { describe, it, expect, vi } from 'vitest'
import { changeOf, compareLine, countryChange, COMPARE_FROM } from '../week-compare'
import { finishedWeekToRank, rankIn, within } from '../week-rank'
import { weekPost, SHORT_MAX } from '../post-text'

describe('changeOf', () => {
  it('rounds to whole percent, up or down', () => {
    expect(changeOf(9240, 8712)).toEqual({ pct: 6, dir: 'up' })
    expect(changeOf(640, 660)).toEqual({ pct: 3, dir: 'down' })
    expect(changeOf(300, 100)).toEqual({ pct: 200, dir: 'up' })
  })
  it('calls under 3% about the same, and says nothing on too few the week before', () => {
    expect(changeOf(200, 197)).toEqual({ pct: 0, dir: 'same' })
    expect(changeOf(31, COMPARE_FROM - 1)).toBeNull()
    expect(changeOf(31, undefined)).toBeNull()
    expect(changeOf(Number.NaN, 100)).toBeNull()
  })
})

describe('compareLine', () => {
  it('reads as a sentence for the week under way and for a finished week', () => {
    expect(compareLine({ week: '2026-W48', samePoint: true, stories: 9240, before: 8712 }))
      .toBe('9,240 verified stories so far this week, 6% more than by this point last week (8,712).')
    expect(compareLine({ week: '2026-W41', samePoint: false, stories: 34120, before: 35180 }))
      .toBe('34,120 verified stories that week, 3% fewer than the week before (35,180).')
    expect(compareLine({ week: '2026-W48', samePoint: true, stories: 1000, before: 990 }))
      .toBe('1,000 verified stories so far this week, about the same as by this point last week (990).')
  })
  it('gives the count alone when there is too little to compare', () => {
    expect(compareLine({ week: '2026-W48', samePoint: true, stories: 40, before: 5 })).toBe('40 verified stories so far this week.')
    expect(compareLine({ week: '2026-W48', samePoint: true, stories: 1, before: 0 })).toBe('1 verified story so far this week.')
  })
})

describe('countryChange', () => {
  it('gives a mark and the same in words', () => {
    expect(countryChange(812, 725, true)).toEqual({ mark: '▲12%', words: '812 verified stories, 12% more than by this point last week (725)' })
    expect(countryChange(640, 660, false)).toEqual({ mark: '▼3%', words: '640 verified stories, 3% fewer than the week before (660)' })
    expect(countryChange(31, 12, true)).toBeNull()
  })
})

describe('the weekly post', () => {
  const week = {
    start: '2026-11-30T00:00:00.000Z', underWay: true, generatedAt: '2026-12-01T16:00:00.000Z',
    stories: [{ title: 'Ceasefire talks resume in Doha after a week of strikes on the capital and its port', outletCount: 77, verifiedAt: '2026-12-01T09:00:00Z' }],
    compare: { week: '2026-W48', samePoint: true, stories: 9240, before: 8712 },
  }
  it('says the comparison, from the same answer as its picture', () => {
    const p = weekPost(week, '/week')
    expect(p.body).toContain('9,240 verified stories so far this week, 6% more than by this point last week (8,712).')
    expect(p.short).toContain('ranked by independent outlets. 9,240 verified stories so far this week, 6% more than by this point last week (8,712).')
    expect(p.short!.length).toBeLessThanOrEqual(SHORT_MAX)
  })
  it('is as before for a week kept without a comparison', () => {
    const p = weekPost({ ...week, compare: null }, '/week')
    expect(p.body).not.toContain('verified stories so far')
    expect(p.short).toBeUndefined()
  })
})

describe('a story in its week', () => {
  const now = new Date('2026-12-01T16:00:00Z')  // Tuesday of 2026-W49
  it('looks in its own week only when that is one of the last 4 finished', () => {
    expect(finishedWeekToRank('2026-11-25T10:00:00Z', now)).toBe('2026-W48')
    expect(finishedWeekToRank('2026-11-03T10:00:00Z', now)).toBe('2026-W45')
    expect(finishedWeekToRank('2026-10-27T10:00:00Z', now)).toBeNull()  // W44: five weeks back, not kept made
    expect(finishedWeekToRank('2026-11-30T10:00:00Z', now)).toBeNull()  // the week under way is looked in anyway
    expect(finishedWeekToRank('2026-12-09T10:00:00Z', now)).toBeNull()
    expect(finishedWeekToRank(null, now)).toBeNull()
  })
  const stories = [{ id: 'story-a', leadId: 'sig-a' }, { id: 'sig-b', leadId: 'sig-b' }, { id: 'story-c', leadId: 'sig-c1' }]
  it('finds it by its story id, its own id or its lead', () => {
    const w = { week: '2026-W49', start: '2026-11-30T00:00:00.000Z', underWay: true, stories }
    expect(rankIn(w, ['story-c', 'sig-c9'])).toEqual({ rank: 3, href: '/week', label: 'No. 3 this week' })
    expect(rankIn(w, [null, 'sig-b'])).toEqual({ rank: 2, href: '/week', label: 'No. 2 this week' })
    expect(rankIn(w, [undefined, 'sig-a'])).toEqual({ rank: 1, href: '/week', label: 'No. 1 this week' })
    expect(rankIn(w, ['story-z', 'sig-z'])).toBeNull()
    expect(rankIn(null, ['story-a'])).toBeNull()
  })
  it("names a finished week's dates", () => {
    const w = { week: '2026-W48', start: '2026-11-23T00:00:00.000Z', underWay: false, stories }
    expect(rankIn(w, ['story-a'])).toEqual({ rank: 1, href: '/week/2026-W48', label: 'No. 1 in the week of Nov 23–29, 2026' })
  })
})

describe('a story page waits for its rank only so long', () => {
  it('takes the rank when it comes in time, and goes on without it after the wait', async () => {
    vi.useFakeTimers()
    try {
      const quick = within(Promise.resolve({ rank: 2 }), 2_500)
      await expect(quick).resolves.toEqual({ rank: 2 })
      let answer: (v: { rank: number }) => void = () => {}
      const slow = within(new Promise<{ rank: number }>(r => { answer = r }), 2_500)
      vi.advanceTimersByTime(2_600)
      await expect(slow).resolves.toBeNull()
      answer({ rank: 1 })
      await expect(within(Promise.reject(new Error('API down')), 2_500)).resolves.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
