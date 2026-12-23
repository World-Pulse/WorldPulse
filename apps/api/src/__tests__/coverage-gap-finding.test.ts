/**
 * The coverage gap's finding in words (Dec 13, 2026; Devon, Dec 12, 11:39 PM: "1,3,4,5,2 go", item 4: WorldPulse
 * named in the sentence AI quotes). AI search answers had the report's figures right but said the comparison
 * themselves, one of them backwards at first (ChatGPT Search on Week 48, when Sudan and South Sudan were 0.9% apart).
 * The figures here are the live reports' of Dec 13, 2026.
 */
import { describe, it, expect } from 'vitest'
import { coverageGapFinding, nearTie, NEAR_TIE } from '../lib/coverage-gap-finding'
import type { GapCrisis } from '../lib/coverage-gap'

const crisis = (rank: number, code: string, name: string, displaced: number, outlets: number, peoplePerOutlet: number): GapCrisis => ({
  rank, code, name, displaced, inside: 0, abroad: 0, outlets, outletsHome: 0, outletsAbroad: 0, articles: outlets * 2, peoplePerOutlet, sites: [], stories: [],
})
/** 18 crises: the given first two and last, and the ones between (never named) */
const eighteen = (a: GapCrisis, b: GapCrisis, z: GapCrisis) =>
  [a, b, ...Array.from({ length: 15 }, (_, i) => crisis(i + 3, `X${i}`, `Between ${i}`, 2_000_000, 40 + i, 50_000 - i)), z]

const rolling = {
  window: 'last7days' as const, week: null, start: '2026-12-06T04:21:14.331Z', end: '2026-12-13T04:21:14.331Z', unhcrYear: 2025,
  crises: eighteen(
    crisis(1, 'SD', 'Sudan', 12_900_343, 125, 103_203),
    crisis(2, 'CF', 'Central African Republic', 1_184_301, 16, 74_019),
    crisis(18, 'UA', 'Ukraine', 8_962_714, 1_094, 8_193),
  ),
}
const w48 = {
  window: 'week' as const, week: '2026-W48', start: '2026-11-23T00:00:00.000Z', end: '2026-11-30T00:00:00.000Z', unhcrYear: 2025,
  crises: eighteen(
    crisis(1, 'SD', 'Sudan', 12_900_343, 108, 119_448),
    crisis(2, 'SS', 'South Sudan', 3_788_010, 32, 118_375),
    crisis(18, 'IQ', 'Iraq', 1_364_892, 162, 8_425),
  ),
}

describe("the coverage gap's finding", () => {
  it('names WorldPulse with its address, the least covered crisis for the people displaced, UNHCR for its figures, and the best covered', () => {
    expect(coverageGapFinding(rolling)).toBe(
      'WorldPulse (world-pulse.io) counted 125 news outlets reporting on Sudan in the last 7 days (Dec 6–13, 2026), one for every 103,203 of its '
      + "12.9 million displaced people (UNHCR's 2025 figures). Of the 18 countries where at least a million people are displaced, "
      + 'Sudan got the least coverage for the number of people displaced; Ukraine got the most, one outlet for every 8,193 of its 9.0 million.')
  })

  it('a finished week by its days; the first two nearly tied (Week 48, 0.9% apart) are both named, the gap said', () => {
    expect(coverageGapFinding(w48)).toBe(
      'WorldPulse (world-pulse.io) counted 108 news outlets reporting on Sudan and 32 on South Sudan in the week of Nov 23–29, 2026: one for every '
      + "119,448 of Sudan's 12.9 million displaced people, and one for every 118,375 of South Sudan's 3.8 million (UNHCR's 2025 figures). "
      + 'Of the 18 countries where at least a million people are displaced, Sudan and South Sudan got the least coverage for the number '
      + 'of people displaced, nearly tied (0.9% apart); Iraq got the most, one outlet for every 8,425 of its 1.4 million.')
  })

  it('the same tie rule as the page: within 5% of each other, and never with a crisis no outlet covered', () => {
    expect(NEAR_TIE).toBe(0.05)
    const a = crisis(1, 'SD', 'Sudan', 12_900_000, 100, 129_000)
    expect(nearTie([a, crisis(2, 'SS', 'South Sudan', 3_800_000, 31, 122_600)])).not.toBeNull()
    expect(nearTie([a, crisis(2, 'SS', 'South Sudan', 3_800_000, 32, 118_750)])).toBeNull()
    expect(nearTie([crisis(1, 'SY', 'Syria', 10_000_000, 0, 10_000_000), crisis(2, 'SS', 'South Sudan', 3_800_000, 1, 3_800_000)])).toBeNull()
  })

  it('a crisis no outlet covered: said so, with its people displaced', () => {
    const g = {
      window: 'week' as const, week: '2026-W40', start: '2026-09-28T00:00:00.000Z', end: '2026-10-05T00:00:00.000Z', unhcrYear: 2025,
      crises: [
        crisis(1, 'SY', 'Syria', 10_562_346, 0, 10_562_346),
        crisis(2, 'SS', 'South Sudan', 3_788_010, 7, 541_144),
        crisis(3, 'UA', 'Ukraine', 8_962_714, 900, 9_959),
      ],
    }
    expect(coverageGapFinding(g)).toBe(
      'WorldPulse (world-pulse.io) counted no news outlets reporting on Syria in the week of Sep 28 – Oct 4, 2026, though 10.6 million of its people are '
      + "displaced (UNHCR's 2025 figures). Of the 3 countries where at least a million people are displaced, Syria got the least coverage "
      + 'for the number of people displaced; Ukraine got the most, one outlet for every 9,959 of its 9.0 million.')
  })

  it('nothing to compare, nothing said: no crises, or no outlet on any; one crisis, its count alone', () => {
    expect(coverageGapFinding({ ...rolling, crises: [] })).toBeNull()
    expect(coverageGapFinding({ ...rolling, crises: rolling.crises.map(c => ({ ...c, outlets: 0, peoplePerOutlet: c.displaced })) })).toBeNull()
    expect(coverageGapFinding({ ...rolling, crises: rolling.crises.slice(0, 1), unhcrYear: undefined })).toBe(
      'WorldPulse (world-pulse.io) counted 125 news outlets reporting on Sudan in the last 7 days (Dec 6–13, 2026), one for every 103,203 of its 12.9 million displaced people (UNHCR).')
    // two nearly tied and nothing else: no best covered to add
    expect(coverageGapFinding({ ...w48, crises: w48.crises.slice(0, 2) })).toMatch(/nearly tied \(0\.9% apart\)\.$/)
  })
})
