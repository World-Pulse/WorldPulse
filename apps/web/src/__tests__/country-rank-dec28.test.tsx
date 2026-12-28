/**
 * Where a country stands in the world's news, on its own page (Dec 28, 2026; Devon, 12:37 AM: "Yes"): its rank by the
 * reports placed there in the last 7 days, its share, the change and its neighbours, as the country_rank AI tool counts
 * them, every report verified or not (lib/country-rank.ts).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const fetched = vi.hoisted(() => ({ urls: [] as string[], status: 200 }))
vi.mock('@/lib/server-fetch', () => ({
  cachedFetch: vi.fn(async (url: string) => {
    fetched.urls.push(url)
    return new Response(JSON.stringify({ success: true, data: { days: 7, countries: ROWS, countedAt: COUNTED } }), { status: fetched.status })
  }),
}))
vi.mock('@/components/alerts/PushAlerts', () => ({ PushCountryButton: () => null }))

// Indonesia's week as an AI answer check read it on Dec 27, with countries above and below, and when it was counted
const COUNTED = '2026-12-27T23:01:00.000Z'
const ROWS = [
  { country: 'IN', now: 28000, before: 27000 },
  { country: 'US', now: 22000, before: 21000 },
  { country: 'CN', now: 18000, before: 19000 },
  { country: 'BD', now: 16079, before: 15000 },
  { country: 'UA', now: 14618, before: 14000 },
  { country: 'ID', now: 13972, before: 12958 },
  { country: 'RU', now: 13066, before: 13000 },
  { country: 'VN', now: 12950, before: 12000 },
  { country: 'NG', now: 9000, before: 0 },
  { country: 'FJ', now: 5, before: 4 },
  { country: 'AQ', now: 0, before: 3 },
  { country: 'not a code', now: 99999, before: 0 },
]

const { countryRank, fetchCountryChanges, rankLine } = await import('@/lib/country-rank')
const { default: CountryDetail } = await import('@/app/countries/[code]/CountryDetail')

describe('where a country stands in the news', () => {
  beforeEach(() => { fetched.urls = []; fetched.status = 200 })

  it('ranks it among the countries with reports, as the AI tool does', () => {
    const r = countryRank(ROWS, 'id')!
    expect(r).toMatchObject({ code: 'ID', days: 7, rank: 6, of: 10, reports: 13972, before: 12958, change: 8 })
    expect(r.share).toBeCloseTo(9.46, 1)
    expect(r.above.map(x => x.country)).toEqual(['BD', 'UA'])
    expect(r.below.map(x => x.country)).toEqual(['RU', 'VN'])
    // a country with no report in the window has no place
    expect(countryRank(ROWS, 'AQ')).toBeNull()
    expect(countryRank(null, 'ID')).toBeNull()
  })

  it('says it in one line, every report counted, with the change and the neighbours', () => {
    expect(rankLine(countryRank(ROWS, 'ID')!)).toBe(
      'WorldPulse (world-pulse.io) counted 13,972 news reports placed in Indonesia in the last 7 days, every report verified or not: '
      + 'number 6 of 10 countries in the news, 9% of all, up 8% on the 7 days before (12,958). '
      + 'Just above: Bangladesh (16,079), Ukraine (14,618). Just below: Russia (13,066), Vietnam (12,950).')
    expect(rankLine(countryRank(ROWS, 'IN')!)).toContain(': number 1 of 10 countries in the news, 19% of all, up 4% on the 7 days before (27,000). No country has more. Just below: United States (22,000), China (18,000).')
    // with the counts' time, the window to then
    expect(rankLine(countryRank(ROWS, 'ID', 7, COUNTED)!)).toMatch(/^WorldPulse \(world-pulse\.io\) counted 13,972 news reports placed in Indonesia in the 7 days to Dec 27, 2026, 23:01 UTC, every report verified or not: number 6 of 10 /)
    expect(rankLine(countryRank(ROWS, 'ID', 1, COUNTED)!)).toContain('in the 24 hours to Dec 27, 2026, 23:01 UTC, every report')
    expect(rankLine(countryRank(ROWS, 'US')!)).toMatch(/^WorldPulse \(world-pulse\.io\) counted 22,000 news reports placed in the United States in the last 7 days/)
    expect(rankLine(countryRank(ROWS, 'NG')!)).toContain('none in the 7 days before. Just above: Russia (13,066), Vietnam (12,950). Just below: Fiji (5).')
    // a share of some is never rounded down to none
    expect(rankLine(countryRank(ROWS, 'FJ')!)).toMatch(/under 0\.1% of all, up 25% on the 7 days before \(4\)\. Just above: Vietnam \(12,950\), Nigeria \(9,000\)\.$/)
  })

  it('reads the 7 days from the public API, and gives nothing when it does not answer', async () => {
    const got = await fetchCountryChanges()
    expect(got!.countries).toHaveLength(ROWS.length)
    expect(got!.countedAt).toBe(COUNTED)
    expect(fetched.urls[0]).toMatch(/\/api\/v1\/public\/country-changes\?days=7$/)
    fetched.status = 503
    expect(await fetchCountryChanges()).toBeNull()
  })

  it('is on the country page from the server, with how it is counted; no line, no paragraph', () => {
    const line = rankLine(countryRank(ROWS, 'ID', 7, COUNTED)!)
    const html = renderToStaticMarkup(<CountryDetail code="ID" topStories={[]} place="Indonesia" rank={line} />)
    const at = html.indexOf('data-rank')
    expect(at).toBeGreaterThan(-1)
    expect(html.slice(at)).toContain('in the 7 days to Dec 27, 2026, 23:01 UTC, every report verified or not: number 6 of 10 countries in the news')
    expect(html.slice(at)).toContain('href="/how-we-count"')
    expect(renderToStaticMarkup(<CountryDetail code="ID" topStories={[]} place="Indonesia" />)).not.toContain('data-rank')
  })
})
