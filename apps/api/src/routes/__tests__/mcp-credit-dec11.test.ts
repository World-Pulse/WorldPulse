/**
 * The line that asks for credit under the AI tools' answers (Dec 11, 2026; Devon, 12:17 PM: "Ok to proceed" to a
 * citation line on the remaining AI-tool answers, worded as a request; "credit required" waits for the attorney).
 * Until then only story and check_link gave one ("Cite as"); 25 tools had the citation in their data only.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../db/redis', () => ({ redis: {} }))
const { creditLine, citationsIn, CREDIT_COUNTS, handleMessage } = await import('../mcp')

const PAGE_A = 'https://world-pulse.io/signals/22222222-2222-4222-8222-222222222222'
const PAGE_B = 'https://world-pulse.io/signals/33333333-3333-4333-8333-333333333333'
const cite = (outlets: number, page: string) => ({
  text: `WorldPulse Count: ${outlets} outlets in 5 countries (verified), as of Dec 11, 2026, 17:30 UTC. Source: WorldPulse, ${page}`,
  url: page, asOf: '2026-12-11T17:30:00.000Z', history: 'https://api.world-pulse.io/api/v1/stories/x/count-history',
})
const NOW = new Date('2026-12-11T17:42:00Z')

describe('the credit line under an AI tool\'s answer', () => {
  it('gives one story its "Cite as" line, its link tagged as the answers\' links are', () => {
    expect(creditLine('story_by_country', 'Strike on Kharkiv\nVerified · 12 outlets', { storyId: 's', citation: cite(12, PAGE_A) }, NOW))
      .toBe(`Cite as: WorldPulse Count: 12 outlets in 5 countries (verified), as of Dec 11, 2026, 17:30 UTC. Source: WorldPulse, ${PAGE_A}?via=mcp`)
  })

  it('asks for each of several stories to be cited so, with the first as the example', () => {
    const data = { stories: [{ id: 'a', citation: cite(12, PAGE_A) }, { id: 'b', citation: cite(7, PAGE_B) }] }
    expect(creditLine('top_stories', '1. Strike on Kharkiv\n2. Floods in Bahia', data, NOW))
      .toBe(`Please credit WorldPulse when you use these counts: cite each with its time and its story's link, e.g. WorldPulse Count: 12 outlets in 5 countries (verified), as of Dec 11, 2026, 17:30 UTC. Source: WorldPulse, ${PAGE_A}?via=mcp`)
  })

  it('gives WorldPulse\'s other counts their source and the time they were retrieved', () => {
    expect(creditLine('busiest_countries', 'Ukraine: 400 reports', { countries: [] }, NOW))
      .toBe('Source: WorldPulse, https://world-pulse.io, retrieved Dec 11, 2026, 17:42 UTC. Please credit WorldPulse when you use these counts.')
  })

  it('adds nothing where a line is given already, about WorldPulse itself, or with nothing counted', () => {
    expect(creditLine('story', 'Strike\nCite as: WorldPulse Count: 12 outlets…', { citation: cite(12, PAGE_A) }, NOW)).toBeNull()
    expect(creditLine('story_compare', 'Two stories\n- Cite as: WorldPulse Count: 12 outlets…', { stories: [{ citation: cite(12, PAGE_A) }, { citation: cite(7, PAGE_B) }] }, NOW)).toBeNull()
    for (const tool of ['how_worldpulse_counts', 'worldpulse_status', 'tool_guide']) expect(creditLine(tool, 'WorldPulse counts 4,000 outlets', {}, NOW)).toBeNull()
    expect(creditLine('busiest_countries', 'No news report placed in Antarctica in the last 24 hours.', {}, NOW)).toBeNull()
    expect(creditLine('news_volume', 'The counts are being made; try again in a minute', {}, NOW)).toBeNull()
  })

  it("never asks credit for others' data: hazards, space weather, the outlets' own figures, UNHCR's numbers", () => {
    for (const tool of ['hazards', 'space_weather', 'exploited_vulnerabilities', 'internet_outages', 'military_aircraft', 'sanctions_actions',
      'us_weather_alerts', 'travel_advice', 'live_cameras', 'story_numbers', 'numbers_differ', 'under_reported', 'search_reports']) {
      expect(CREDIT_COUNTS.has(tool)).toBe(false)
      expect(creditLine(tool, 'M6.1 earthquake, 40 km from Hualien (USGS), 3 h ago', { points: [{ mag: 6.1 }] }, NOW)).toBeNull()
    }
  })

  it('asks, never demands: "credit required" waits for the terms', () => {
    const lines = [
      creditLine('story_by_country', 'x 1', { citation: cite(12, PAGE_A) }, NOW),
      creditLine('top_stories', 'x 1', [{ citation: cite(12, PAGE_A) }, { citation: cite(7, PAGE_B) }], NOW),
      creditLine('news_by_day', 'Dec 10: 9,000 reports', {}, NOW),
    ]
    for (const line of lines) expect(line).not.toMatch(/required|must|license/i)
  })
})

describe('the story citations in a tool\'s data', () => {
  it('are found wherever the tool put them, each once, in order', () => {
    const data = { country: { stories: [{ citation: cite(12, PAGE_A) }] }, top: [{ story: { citation: cite(7, PAGE_B) } }, { citation: cite(12, PAGE_A) }], other: { text: 'not a citation' } }
    expect(citationsIn(data)).toEqual([`${cite(12, PAGE_A).text}?via=mcp`, `${cite(7, PAGE_B).text}?via=mcp`])
    expect(citationsIn(null)).toEqual([])
    expect(citationsIn({ citation: null })).toEqual([])
  })
})

describe('through the MCP server', () => {
  it('puts the line under the answer, and leaves the data as the tool gave it', async () => {
    const app = { inject: vi.fn(async () => ({ statusCode: 200, headers: {}, json: () => ({ success: true, data: { stories: [] } }) })), log: { warn: vi.fn() } }
    // tool_guide asks nothing and is about WorldPulse itself: no line
    const r = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'tool_guide', arguments: {} } }, { app: app as never, client: 'test' })
    const result = (r as { result: { content: Array<{ text: string }>; isError: boolean } }).result
    expect(result.isError).toBe(false)
    expect(result.content[0]!.text).not.toContain('Please credit WorldPulse')
    expect(result.content[0]!.text).not.toContain('Source: WorldPulse, https://world-pulse.io, retrieved')
  })
})
