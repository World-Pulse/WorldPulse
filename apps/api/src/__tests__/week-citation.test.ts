/**
 * WorldPulse Week's line to cite and its finding in words (Dec 13, 2026; Devon, 10:57 AM: "Ok on all of these
 * proceed", items 6 and 8; lib/week-citation.ts).
 */
import { describe, it, expect } from 'vitest'
import { weekCitation, weekFinding, WEEK_CREDIT } from '../lib/week-citation'

const UNDER_WAY = {
  week: '2026-W50', start: '2026-12-07T00:00:00.000Z', end: '2026-12-14T00:00:00.000Z', underWay: true,
  generatedAt: '2026-12-13T15:51:23.420Z',
  stories: [
    { title: 'Trump confident Putin will \'stop\' escalating Ukraine war', outletCount: 375, countries: 88 },
    { title: 'Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800', outletCount: 527, countries: 107 },
  ],
  compare: { week: '2026-W49', samePoint: true, stories: 59110, before: 38156 },
}
const FINISHED = {
  week: '2026-W49', start: '2026-11-30T00:00:00.000Z', end: '2026-12-07T00:00:00.000Z', underWay: false,
  generatedAt: '2026-12-07T00:41:00.000Z',
  stories: [{ title: 'A story', outletCount: 1, countries: 1 }],
  compare: { week: '2026-W48', samePoint: false, stories: 41000, before: 40500 },
}

describe('weekCitation', () => {
  it('the week under way: its one address, its days so far and when it was counted', () => {
    const c = weekCitation(UNDER_WAY)
    expect(c.text).toBe('WorldPulse, "WorldPulse Week 2026-W50 (so far)" (Dec 7–13, 2026, as of Dec 13, 2026, 15:51 UTC), https://world-pulse.io/week.')
    expect(c).toMatchObject({ source: 'WorldPulse', url: 'https://world-pulse.io/week', start: '2026-12-07T00:00:00.000Z', end: '2026-12-13T15:51:23.420Z',
      data: 'https://api.world-pulse.io/api/v1/stories/week', method: 'https://world-pulse.io/how-we-count', terms: 'https://world-pulse.io/terms' })
    expect(c.credit).toBe(WEEK_CREDIT)
    // asks, never demands (the license and "required" wait for the attorney)
    expect(WEEK_CREDIT).not.toMatch(/required|must|license/i)
  })

  it('a finished week: its dated page and its days, Monday to Sunday', () => {
    const c = weekCitation(FINISHED)
    expect(c.text).toBe('WorldPulse, "WorldPulse Week 2026-W49" (Nov 30 – Dec 6, 2026), https://world-pulse.io/week/2026-W49.')
    expect(c).toMatchObject({ url: 'https://world-pulse.io/week/2026-W49', end: '2026-12-07T00:00:00.000Z', data: 'https://api.world-pulse.io/api/v1/stories/week?week=2026-W49' })
  })
})

describe('weekFinding', () => {
  it('names WorldPulse, the count against last week, and the widest story by its count, not its place in the list', () => {
    expect(weekFinding(UNDER_WAY)).toBe(
      'WorldPulse (world-pulse.io) counted 59,110 verified stories so far in week 2026-W50 (Dec 7–13, 2026), 55% more than by this point last week (38,156). '
      + 'The most widely reported: “Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800”, by 527 news outlets in 107 countries this week.')
  })

  it('a finished week against the whole week before; about the same within 3%; one outlet in one country said plainly', () => {
    expect(weekFinding(FINISHED)).toBe(
      'WorldPulse (world-pulse.io) counted 41,000 verified stories in week 2026-W49 (Nov 30 – Dec 6, 2026), about the same as the week before (40,500). '
      + 'The most widely reported: “A story”, by 1 news outlet that week.')
    expect(weekFinding({ ...FINISHED, compare: { ...FINISHED.compare, stories: 30000, before: 40000 } })).toContain('25% fewer than the week before (40,000).')
  })

  it('no comparison under 20 the week before; without a count, the widest story alone; nothing to say, null', () => {
    expect(weekFinding({ ...UNDER_WAY, compare: { samePoint: true, stories: 30, before: 5 } })).toMatch(/^WorldPulse \(world-pulse\.io\) counted 30 verified stories so far in week 2026-W50 \(Dec 7–13, 2026\)\. The most/)
    expect(weekFinding({ ...UNDER_WAY, compare: null })).toBe(
      'The most widely reported story WorldPulse (world-pulse.io) counted so far in week 2026-W50 (Dec 7–13, 2026): “Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800”, by 527 news outlets in 107 countries this week.')
    expect(weekFinding({ ...UNDER_WAY, compare: null, stories: [] })).toBeNull()
  })
})
