import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

// A crisis country's coverage line on its page (Dec 13, 2026; Gemini, asked why it hadn't used WorldPulse for Sudan,
// said the country pages load in the browser: only their top stories were in the first HTML, not their numbers). The
// figures are the live last-7-days report's of Dec 13, 2026 (Week 48's for the near tie).

vi.mock('@/lib/server-fetch', () => ({ cachedFetch: vi.fn() }))
vi.mock('@/components/alerts/PushAlerts', () => ({ PushCountryButton: () => null }))

const { crisisFinding, ordinal } = await import('@/lib/coverage-gap')
const { default: CountryDetail } = await import('@/app/countries/[code]/CountryDetail')
type CoverageGapData = import('@/lib/coverage-gap').CoverageGapData
type GapCrisis = import('@/lib/coverage-gap').GapCrisis

const crisis = (rank: number, code: string, name: string, displaced: number, outlets: number, peoplePerOutlet: number): GapCrisis => ({
  rank, code, name, displaced, inside: 0, abroad: 0, outlets, articles: outlets * 2, peoplePerOutlet, sites: [], stories: [],
})
const between = Array.from({ length: 15 }, (_, i) => crisis(i + 3, `X${i}`, `Between ${i}`, 2_000_000, 40 + i, 50_000 - i))
const rolling: CoverageGapData = {
  window: 'last7days', week: null, start: '2026-12-06T04:21:14.331Z', end: '2026-12-13T04:21:14.331Z', minDisplaced: 1_000_000, unhcrYear: 2025,
  crises: [
    crisis(1, 'SD', 'Sudan', 12_900_343, 125, 103_203),
    crisis(2, 'CF', 'Central African Republic', 1_184_301, 16, 74_019),
    ...between,
    crisis(18, 'UA', 'Ukraine', 8_962_714, 1_094, 8_193),
  ],
  mostCovered: [], totals: { articles: 1, outlets: 1, countries: 1, crisisArticles: 1, crisisShare: 0.1, crisisDisplaced: 1 }, generatedAt: '2026-12-13T04:21:38.904Z',
}

describe("a crisis country's coverage line", () => {
  it('WorldPulse named with its address, the outlets and people per outlet, UNHCR for its figures, where it stands', () => {
    expect(crisisFinding(rolling, 'sd')).toBe(
      'WorldPulse (world-pulse.io) counted 125 news outlets reporting on Sudan in the last 7 days (Dec 6–13, 2026), counting every report, '
      + 'verified or not, one for every 103,203 '
      + "of its 12.9 million displaced people (UNHCR's 2025 figures): the least coverage for the number of people displaced of the 18 "
      + 'countries where at least a million people are displaced.')
    expect(crisisFinding(rolling, 'UA')).toMatch(/one for every 8,193 of its 9\.0 million displaced people \(UNHCR's 2025 figures\): the most coverage for the number of people displaced of the 18 countries/)
    expect(crisisFinding(rolling, 'CF')).toMatch(/: the 2nd-least coverage for the number of people displaced of the 18 countries/)
    expect(crisisFinding(rolling, 'X9')).toMatch(/: the 12th-least coverage/)
  })

  it('a near tie at the top is said as one (the report names both), and a country no outlet covered is said so', () => {
    const w48: CoverageGapData = {
      ...rolling, window: 'week', week: '2026-W48', start: '2026-11-23T00:00:00.000Z', end: '2026-11-30T00:00:00.000Z',
      crises: [crisis(1, 'SD', 'Sudan', 12_900_343, 108, 119_448), crisis(2, 'SS', 'South Sudan', 3_788_010, 32, 118_375), ...between, crisis(18, 'IQ', 'Iraq', 1_364_892, 162, 8_425)],
    }
    expect(crisisFinding(w48, 'SS')).toBe(
      'WorldPulse (world-pulse.io) counted 32 news outlets reporting on South Sudan in the week of Nov 23–29, 2026, counting every report, '
      + 'verified or not, one for every 118,375 '
      + "of its 3.8 million displaced people (UNHCR's 2025 figures): nearly tied with Sudan for the least coverage for the number of "
      + 'people displaced of the 18 countries where at least a million people are displaced.')
    expect(crisisFinding(w48, 'SD')).toMatch(/: nearly tied with South Sudan for the least coverage/)
    const none = { ...rolling, crises: [crisis(1, 'SY', 'Syria', 10_562_346, 0, 10_562_346), ...rolling.crises.slice(1)] }
    expect(crisisFinding(none, 'SY')).toMatch(/^WorldPulse \(world-pulse\.io\) counted no news outlets reporting on Syria in the last 7 days \(Dec 6–13, 2026\), counting every report, verified or not, though 10\.6 million of its people are displaced/)
  })

  it('none for a country not among the crises', () => {
    expect(crisisFinding(rolling, 'FR')).toBeNull()
  })

  it('ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th'])
  })

  it("is in the page's first HTML, before the top stories, with the report's link; none when the server gives none", () => {
    const text = crisisFinding(rolling, 'SD')!
    const html = renderToStaticMarkup(<CountryDetail code="SD" topStories={[{ id: 's1', title: 'UN extends Sudan sanctions', outlets: 4, verified: true } as never]} coverage={text} />)
    const at = html.indexOf('data-coverage="true">WorldPulse (world-pulse.io) counted 125 news outlets reporting on Sudan')
    expect(at).toBeGreaterThan(-1)
    expect(html).toContain('<a class="text-wp-amber underline whitespace-nowrap" href="/under-reported">Under-reported crises</a>')
    const story = html.indexOf('UN extends Sudan sanctions')
    if (story > -1) expect(at).toBeLessThan(story)
    expect(renderToStaticMarkup(<CountryDetail code="FR" topStories={[]} />)).not.toContain('data-coverage')
  })
})
