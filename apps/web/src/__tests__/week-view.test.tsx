import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { WeekView, weekDescription, weekTitle, type WeekData } from '@/components/week/WeekView'

// "WorldPulse Week" page (plan G11 slice 1)

const finished: WeekData = {
  week: '2026-W42',
  start: '2026-10-12T00:00:00.000Z',
  end: '2026-10-19T00:00:00.000Z',
  underWay: false,
  stories: [
    { id: 'st-1', leadId: 'sig-1', title: 'Ceasefire talks resume in Doha', place: 'Doha, Qatar', category: 'conflict', severity: 'high', outletCount: 14 },
    { id: 'st-2', leadId: 'sig-2', title: 'Typhoon makes landfall in Luzon', place: null, category: null, severity: 'critical', outletCount: 9 },
  ],
  countries: [{ code: 'QA', name: 'Qatar', stories: 31 }],
  people: null,
  generatedAt: '2026-10-19T00:05:00.000Z',
}

describe('weekTitle and weekDescription', () => {
  it('name the dates, which people search for', () => {
    expect(weekTitle(finished)).toBe("The week's top verified stories: Oct 12–18, 2026")
    expect(weekTitle({ ...finished, underWay: true })).toBe("This week's top verified stories: Oct 12–18, 2026")
    expect(weekDescription(finished)).toContain('in the week of Oct 12–18, 2026')
    expect(weekDescription({ ...finished, underWay: true })).toContain('so far this week')
  })
})

describe('WeekView', () => {
  it('lists the stories in order, linking each to its lead report, and the busiest countries', () => {
    const html = renderToStaticMarkup(<WeekView data={finished} />)
    expect(html.indexOf('Ceasefire talks resume in Doha')).toBeLessThan(html.indexOf('Typhoon makes landfall in Luzon'))
    expect(html).toContain('href="/signals/sig-1"')
    // the week's own reports: a story's page, counting every report, can show more
    expect(html).toContain('14 outlets that week · Doha, Qatar · conflict')
    expect(html).toContain('href="/countries/QA"')
    expect(html).not.toContain('Who is in the news')
  })
  it('links the four earlier weeks and the week after a finished one', () => {
    const html = renderToStaticMarkup(<WeekView data={finished} />)
    for (const w of ['2026-W41', '2026-W40', '2026-W39', '2026-W38']) expect(html).toContain(`href="/week/${w}"`)
    expect(html).toContain('Next week')
  })
  it('says so when no story had two outlets, and shows no next week for the week under way', () => {
    const html = renderToStaticMarkup(<WeekView data={{ ...finished, underWay: true, stories: [], countries: [] }} />)
    expect(html).toContain('No story was reported by two or more outlets this week yet')
    expect(html).not.toContain('Next week')
  })
})

describe('this week against the week before (Dec 1, 2026: Benchmarks)', () => {
  const underWay: WeekData = {
    ...finished, week: '2026-W49', start: '2026-11-30T00:00:00.000Z', end: '2026-12-07T00:00:00.000Z', underWay: true,
    countries: [
      { code: 'UA', name: 'Ukraine', stories: 812, before: 725 },
      { code: 'US', name: 'United States', stories: 640, before: 660 },
      { code: 'QA', name: 'Qatar', stories: 31, before: 12 },     // too few the week before to say
      { code: 'FR', name: 'France', stories: 200, before: 197 },  // about the same
    ],
    compare: { week: '2026-W48', samePoint: true, stories: 9240, before: 8712 },
  }

  it('says how the week so far compares with last week by the same point, and links last week', () => {
    const html = renderToStaticMarkup(<WeekView data={underWay} />)
    expect(html).toContain('9,240 verified stories so far this week, 6% more than by this point last week (8,712).')
    expect(html).toContain('href="/week/2026-W48"')
    expect(html).toContain('against the same point last week')
  })

  it('marks each busy country up or down, in words for screen readers and titles', () => {
    const html = renderToStaticMarkup(<WeekView data={underWay} />)
    expect(html).toContain('▲12%')
    expect(html).toContain('812 verified stories, 12% more than by this point last week (725)')
    expect(html).toContain('▼3%')
    expect(html).toContain('640 verified stories, 3% fewer than by this point last week (660)')
    // a handful the week before swings too far to say; under 3% is about the same
    expect(html).not.toContain('31 verified stories')
    expect(html).toContain('200 verified stories, about the same as by this point last week (197)')
  })

  it('sets a finished week against the whole week before', () => {
    const html = renderToStaticMarkup(<WeekView data={{ ...finished, compare: { week: '2026-W41', samePoint: false, stories: 34120, before: 35180 } }} />)
    expect(html).toContain('34,120 verified stories that week, 3% fewer than the week before (35,180).')
    expect(html).toContain('See the week before')
  })

  it('shows no comparison for a week kept before there was one', () => {
    const html = renderToStaticMarkup(<WeekView data={finished} />)
    expect(html).not.toContain('data-week-compare')
    expect(html).not.toContain('▲')
  })
})

// The week in one sentence and the line to cite it by (Dec 13, 2026; Devon, 10:57 AM: "Ok on all of these proceed",
// item 8; apps/api lib/week-citation.ts)
describe('the finding and the line to cite the week by', () => {
  const finding = 'WorldPulse (world-pulse.io) counted 59,110 verified stories so far in week 2026-W50 (Dec 7–13, 2026), 55% more than by this point last week (38,156). The most widely reported: “Blasts at a Serbian <explosives> plant”, by 527 news outlets in 107 countries this week.'
  const citation = { text: 'WorldPulse, "WorldPulse Week 2026-W50 (so far)" (Dec 7–13, 2026, as of Dec 13, 2026, 15:51 UTC), https://world-pulse.io/week.', url: 'https://world-pulse.io/week' }
  const week50: WeekData = {
    ...finished, week: '2026-W50', start: '2026-12-07T00:00:00.000Z', end: '2026-12-14T00:00:00.000Z', underWay: true,
    generatedAt: '2026-12-13T15:51:23.420Z', compare: { week: '2026-W49', samePoint: true, stories: 59110, before: 38156 }, finding, citation,
  }

  it('leads with the finding, under the heading, and gives the line to cite with its link and how it is counted', () => {
    const html = renderToStaticMarkup(<WeekView data={week50} />)
    const at = html.indexOf('data-finding')
    expect(at).toBeGreaterThan(html.indexOf('<h1'))
    expect(at).toBeLessThan(html.indexOf('Ranked by how many independent outlets'))
    expect(html).toContain('WorldPulse (world-pulse.io) counted 59,110 verified stories so far in week 2026-W50')
    const cite = html.slice(html.indexOf('data-cite'))
    expect(cite).toContain('Cite as:')
    expect(cite).toContain('<a href="https://world-pulse.io/week" class="text-wp-amber underline break-all">https://world-pulse.io/week</a>.')
    expect(cite).toContain('href="/how-we-count"')
    // the cite line comes before the ranked stories
    expect(html.indexOf('data-cite')).toBeLessThan(html.indexOf('href="/signals/sig-1"'))
  })

  it('gives search engines the finding, the line to credit it by and the data, a headline unable to close the script', () => {
    const html = renderToStaticMarkup(<WeekView data={week50} />)
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1])
    expect(ld).toMatchObject({
      '@type': 'Dataset', url: 'https://world-pulse.io/week', creditText: citation.text,
      creator: { '@type': 'Organization', name: 'WorldPulse', url: 'https://world-pulse.io' },
      temporalCoverage: '2026-12-07/2026-12-13',
      distribution: { contentUrl: 'https://api.world-pulse.io/api/v1/stories/week' },
    })
    expect(ld.description.startsWith(finding)).toBe(true)
    expect(html).not.toContain('<explosives>')
    // a finished week: its dated page and data
    const done = renderToStaticMarkup(<WeekView data={{ ...week50, underWay: false, week: '2026-W49', start: '2026-11-30T00:00:00.000Z', end: '2026-12-07T00:00:00.000Z' }} />)
    const ld2 = JSON.parse(done.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1])
    // a finished week's days, both included (Dec 28, 2026: it read 2026-11-30/2026-12-07, the Monday after)
    expect(ld2).toMatchObject({ url: 'https://world-pulse.io/week/2026-W49', temporalCoverage: '2026-11-30/2026-12-06', dateModified: '2026-12-13T15:51:23.420Z',
      distribution: { contentUrl: 'https://api.world-pulse.io/api/v1/stories/week?week=2026-W49' } })
  })

  it('a finished week says when it was counted and why it can change; the week under way does not (Dec 28, 2026)', () => {
    const done = renderToStaticMarkup(<WeekView data={{ ...week50, underWay: false, week: '2026-W49', start: '2026-11-30T00:00:00.000Z', end: '2026-12-07T00:00:00.000Z' }} />)
    expect(done.slice(done.indexOf('data-recounted'))).toContain('Counted Dec 13, 2026, 15:51 UTC, from the reports as WorldPulse holds them then.')
    expect(done.indexOf('data-cite')).toBeLessThan(done.indexOf('data-recounted'))
    expect(renderToStaticMarkup(<WeekView data={week50} />)).not.toContain('data-recounted')
  })

  it('the description is the finding when there is one; without one, no finding, no cite line, no credit text', () => {
    expect(weekDescription(week50)).toBe(finding)
    expect(weekDescription({ ...week50, finding: null })).toContain('so far this week')
    const html = renderToStaticMarkup(<WeekView data={finished} />)
    expect(html).not.toContain('data-finding')
    expect(html).not.toContain('data-cite')
    expect(html).not.toContain('creditText')
  })
})
