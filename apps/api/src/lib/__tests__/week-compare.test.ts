/**
 * Benchmarks (Dec 1, 2026): a week's verified stories against the week before's (lib/week-compare.ts).
 */
import { describe, it, expect } from 'vitest'
import { beforeWindow, busiest, compareSentence, parseWeekCounts, weekCountsSql } from '../week-compare'

describe('the week before', () => {
  it('is the same span, 7 days earlier', () => {
    const start = new Date('2026-11-30T00:00:00Z'), until = new Date('2026-12-01T16:30:00Z')
    const { lo, hi } = beforeWindow(start, until)
    expect(lo.toISOString()).toBe('2026-11-23T00:00:00.000Z')
    expect(hi.toISOString()).toBe('2026-11-24T16:30:00.000Z')
  })

  it("counts only what was verified by then, when asked", () => {
    expect(weekCountsSql('COALESCE(story_id, id)', true)).toMatch(/AND COALESCE\(verified_at, created_at\) < \?/)
    expect(weekCountsSql('COALESCE(story_id, id)', false)).not.toMatch(/verified_at/)
    expect(weekCountsSql('id', false)).toMatch(/count\(DISTINCT id\)/)
    expect(weekCountsSql('id', false)).toMatch(/GROUP BY GROUPING SETS \(\(country_code\), \(\)\)/)
  })
})

describe('parseWeekCounts', () => {
  it('reads the total row and the countries, leaving out codes that are not two capital letters', () => {
    const c = parseWeekCounts({ rows: [
      { code: 'UA', whole: 0, stories: 812 },
      { code: null, whole: 0, stories: 4000 },     // stories with no country
      { code: 'XKX', whole: 0, stories: 3 },
      { code: null, whole: 1, stories: 9240 },      // the total
      { code: 'US', whole: '0', stories: '640' },   // as some drivers give them
    ] })
    expect(c.total).toBe(9240)
    expect([...c.byCountry]).toEqual([['UA', 812], ['US', 640]])
  })

  it('has no total when the database gave none, and survives nothing at all', () => {
    expect(parseWeekCounts({ rows: [{ code: 'UA', whole: 0, stories: 1 }] }).total).toBeNull()
    expect(parseWeekCounts(null)).toEqual({ total: null, byCountry: new Map() })
  })

  it('lists the busiest first, ties by code', () => {
    expect(busiest(new Map([['US', 5], ['UA', 9], ['FR', 5]]))).toEqual([['UA', 9], ['FR', 5], ['US', 5]])
  })
})

describe('compareSentence (the AI tools say it as the week page does)', () => {
  it('reads as the page reads', () => {
    expect(compareSentence({ week: '2026-W48', samePoint: true, stories: 9240, before: 8712 }))
      .toBe('9,240 verified stories so far this week, 6% more than by this point last week (8,712).')
    expect(compareSentence({ week: '2026-W41', samePoint: false, stories: 34120, before: 35180 }))
      .toBe('34,120 verified stories that week, 3% fewer than the week before (35,180).')
    expect(compareSentence({ week: '2026-W48', samePoint: true, stories: 1000, before: 990 }))
      .toBe('1,000 verified stories so far this week, about the same as by this point last week (990).')
    expect(compareSentence({ week: '2026-W48', samePoint: true, stories: 40, before: 5 })).toBe('40 verified stories so far this week.')
  })
})
