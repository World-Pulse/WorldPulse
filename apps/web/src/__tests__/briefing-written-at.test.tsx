import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'

// The Daily Briefing's time and its one line at the top (Dec 24, 2026; Dot's AI-answer checks, Devon, 1:08 AM: "Yes").
// "Generated 19h ago" stayed in crawlers' copies of the page long after it was true, and AI answers linked the home page
// for "a daily world news briefing" rather than /briefing. The page's first HTML now says what it is and when it was
// written, as an exact time.

vi.mock('@/components/briefing/BriefingSignup', () => ({ BriefingSignup: () => null }))
vi.mock('@/components/FollowBox', () => ({ FollowBox: () => null }))

const { default: BriefingView, writtenAt, BRIEFING_SUMMARY } = await import('@/app/briefing/BriefingView')
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

const pulse = {
  id: 'p1',
  content: '## Top story\nRussia and Ukraine begin a Christmas ceasefire, reported by 48 outlets.',
  created_at: '2026-12-23T11:04:09.000Z',
  pulse_content_type: 'daily_briefing',
  tags: null,
}

describe("the Daily Briefing's time", () => {
  it('is an exact UTC time, the same wherever it is drawn', () => {
    expect(writtenAt('2026-12-23T11:04:09.000Z')).toBe('Dec 23, 2026, 11:04 UTC')
    expect(writtenAt('2026-01-05T00:00:00Z')).toBe('Jan 5, 2026, 00:00 UTC')
    expect(writtenAt(null)).toBeNull()
    expect(writtenAt('not a date')).toBeNull()
  })

  it("is in the page's first HTML with the page's one line, and no relative time beside the author", () => {
    const html = renderToStaticMarkup(<BriefingView initialPulse={pulse} />)
    expect(html).toContain('Written <time dateTime="2026-12-23T11:04:09.000Z">Dec 23, 2026, 11:04 UTC</time> by PULSE AI Bureau')
    expect(html).not.toMatch(/ago by PULSE AI Bureau/)
    expect(html).toContain(`data-summary="true">${BRIEFING_SUMMARY}</p>`)
    // the line before the time, right under the heading
    expect(html.indexOf('data-summary="true"')).toBeLessThan(html.indexOf('by PULSE AI Bureau'))
  })

  it("says what the page's search summary says", () => {
    expect(read('app/briefing/layout.tsx')).toContain(`description: '${BRIEFING_SUMMARY}'`)
  })
})
