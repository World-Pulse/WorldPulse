/**
 * A country's numbers in its page's first HTML (Dec 13, 2026; Devon, 10:57 AM: "Ok on all of these proceed", item 7:
 * "Country pages showing their numbers in the first HTML search engines read. The heading is done; the numbers
 * aren't."): the server page gives the page its counts and one sentence naming WorldPulse with them
 * (lib/country-detail.ts), so the whole page is drawn on the server, not only once the browser has fetched them.
 */
import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import CountryDetail from '@/app/countries/[code]/CountryDetail'
import { countryDetailOf, countryFinding, utcTime, type CountryDetailData } from '@/lib/country-detail'

const DETAIL: CountryDetailData = {
  code: 'ID', name: 'Indonesia', window: '7d', risk_score: 61, risk_label: 'Elevated', risk_color: '#f5a623',
  total_signals: 1234,
  category_breakdown: [
    { category: 'disaster', count: 312, max_severity: 'critical', avg_reliability: 0.71 },
    { category: 'politics', count: 201, max_severity: 'medium', avg_reliability: 0.66 },
  ],
  recent_signals: [{ id: 'sig-9', title: 'Semeru erupts again', summary: null, severity: 'high', category: 'disaster',
    reliability_score: 0.8, source_count: 4, created_at: '2026-12-13T15:40:00.000Z', location_name: 'East Java' }],
  hourly_trend: [{ hour: '2026-12-13T14:00:00.000Z', count: 120 }, { hour: '2026-12-13T15:00:00.000Z', count: 90 }],
  generated_at: '2026-12-13T16:05:31.000Z',
}
const STORIES = [
  { id: 'st-1', leadId: 'sig-1', title: 'Six Indonesian Army Personnel Killed in Helicopter Crash in Bandung', place: 'Bandung', category: 'disaster', severity: 'high', outletCount: 28, verifiedAt: null },
  { id: 'st-2', leadId: 'sig-2', title: "Indonesia's Agriculture Minister sworn in as new VP ", place: null, category: 'politics', severity: 'medium', outletCount: 52, verifiedAt: null },
]

describe('countryFinding', () => {
  it('names WorldPulse with the counts, when they were counted, and the most widely reported of its top stories', () => {
    expect(countryFinding('Indonesia', DETAIL, STORIES)).toBe(
      'WorldPulse (world-pulse.io) counted 1,234 verified reports about Indonesia in the last 7 days, 210 of them in the last 24 hours (as of Dec 13, 2026, 16:05 UTC). '
      + 'Among its top stories of the last 3 days, the most widely reported: “Indonesia\'s Agriculture Minister sworn in as new VP”, by 52 news outlets.')
  })

  it("names only a story filed under the page's country, given its code (Dec 13, 2026: Indonesia's list held one filed in Yemen)", () => {
    const stories = [
      { title: "Indonesia's Agriculture Minister Amran Sulaiman sworn in as new VP", outletCount: 52, country: 'YE' },
      { title: 'BWF World Tour Finals: Lakshya enters semis', outletCount: 25, country: 'CN' },
      { title: 'Six military personnel killed in helicopter crash', outletCount: 29, country: 'ID' },
      { title: 'Unfiled story', outletCount: 90, country: null },
    ]
    expect(countryFinding('Indonesia', DETAIL, stories, 'id')).toMatch(/the most widely reported: “Six military personnel killed in helicopter crash”, by 29 news outlets\.$/)
    // none of its own: the counts alone
    expect(countryFinding('Indonesia', DETAIL, stories.slice(0, 2), 'ID')).toMatch(/\(as of Dec 13, 2026, 16:05 UTC\)\.$/)
  })

  it('one report, said so; no story with two outlets, no story; no time, none said; nothing counted, null', () => {
    expect(countryFinding('the United States', { ...DETAIL, total_signals: 1, hourly_trend: [], generated_at: null }, [{ title: 'x', outletCount: 1 }]))
      .toBe('WorldPulse (world-pulse.io) counted 1 verified report about the United States in the last 7 days.')
    expect(countryFinding('Indonesia', { ...DETAIL, total_signals: 0 }, STORIES)).toBeNull()
    expect(utcTime('not a time')).toBeNull()
  })

  it('takes only an answer with the shape the page draws', () => {
    expect(countryDetailOf(DETAIL)).toBe(DETAIL)
    expect(countryDetailOf({ ...DETAIL, total_signals: 'many' })).toBeNull()
    expect(countryDetailOf({ ...DETAIL, recent_signals: undefined })).toBeNull()
    expect(countryDetailOf(null)).toBeNull()
  })
})

describe('the country page with its numbers from the server', () => {
  it('draws the whole page at once: the sentence under the heading, the counts and topics, no loading blocks', () => {
    const finding = countryFinding('Indonesia', DETAIL, STORIES)!
    const html = renderToStaticMarkup(<CountryDetail code="ID" topStories={STORIES} place="Indonesia" initialDetail={DETAIL} finding={finding} />)
    expect(html).toContain('What’s happening in Indonesia?')
    const at = html.indexOf('data-finding')
    expect(at).toBeGreaterThan(html.indexOf('What’s happening in Indonesia?'))
    expect(at).toBeLessThan(html.indexOf('id="top-stories-heading"'))
    expect(html).toContain('WorldPulse (world-pulse.io) counted 1,234 verified reports about Indonesia in the last 7 days')
    expect(html).toContain('Signals (7d)')
    expect(html).toContain('1,234')
    expect(html).toContain('Risk Assessment')
    expect(html).toContain('href="/signals/sig-9"')
    expect(html).not.toContain('animate-pulse')
  })

  it('without them, as before: the heading and top stories, then loading blocks while the browser fetches the rest', () => {
    const html = renderToStaticMarkup(<CountryDetail code="ID" topStories={STORIES} place="Indonesia" />)
    expect(html).toContain('What’s happening in Indonesia?')
    expect(html).toContain('animate-pulse')
    expect(html).not.toContain('data-finding')
    expect(html).not.toContain('Signals (7d)')
  })
})
