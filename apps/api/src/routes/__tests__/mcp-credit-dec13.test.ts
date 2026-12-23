/**
 * The last five AI tools without a credit line get one (Dec 13, 2026; Devon, 10:57 AM: "Ok on all of these
 * proceed", item 6): day, breaking and latest ask for credit for WorldPulse's counts; check_claim asks for its outlet
 * counts and says the figures are the outlets' own; week gives its own line to cite and leads with its finding
 * (lib/week-citation.ts, item 8). Worded as requests: "credit required" waits for the attorney.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../db/redis', () => ({ redis: {} }))
const { creditLine, CREDIT_COUNTS, CLAIM_CREDIT, TOOLS } = await import('../mcp')

const NOW = new Date('2026-12-13T16:05:00Z')
const SOURCE = 'Source: WorldPulse, https://world-pulse.io, retrieved Dec 13, 2026, 16:05 UTC. Please credit WorldPulse when you use these counts.'

describe('day, breaking and latest: the source of their counts and when they were retrieved', () => {
  it('each gets the line under an answer with counts', () => {
    for (const tool of ['day', 'breaking', 'latest']) expect(CREDIT_COUNTS.has(tool)).toBe(true)
    expect(creditLine('day', 'Saturday, December 12, 2026 (UTC): the top stories\n1. Blasts\n   Verified · 426 outlets in 102 countries', { date: '2026-12-12', stories: [{ citation: null }] }, NOW)).toBe(SOURCE)
    expect(creditLine('latest', 'The latest verified reports\n1. Vance\n   0m ago · Verified · 44 outlets in 20 countries', { reports: [] }, NOW)).toBe(SOURCE)
    expect(creditLine('breaking', 'Breaking: the critical and high-severity news reports\n1. Liang\n   52m ago · Only one outlet so far: unconfirmed', { alerts: [] }, NOW)).toBe(SOURCE)
  })

  it('none when there is nothing to credit', () => {
    expect(creditLine('breaking', 'No breaking report right now. The stories the most outlets carry: top_stories. https://world-pulse.io', { alerts: [] }, NOW)).toBeNull()
    expect(creditLine('latest', 'No verified report lately. https://world-pulse.io', { reports: [] }, NOW)).toBeNull()
  })
})

describe('check_claim: its outlet counts credited, the figures the outlets\' own', () => {
  it('under an answer that found stories', () => {
    const line = creditLine('check_claim', 'What the newsrooms WorldPulse reads report about: "Belgium prime minister resigns"\n1. Belgian Prime Minister resigns\n   Verified · 146 outlets in 53 countries',
      { claim: 'Belgium prime minister resigns', close: true, stories: [{ id: 's' }], figures: null }, NOW)
    expect(line).toBe(CLAIM_CREDIT(NOW))
    expect(line).toBe('Source: WorldPulse, https://world-pulse.io, retrieved Dec 13, 2026, 16:05 UTC. Please credit WorldPulse when you use its outlet counts; the figures are the reporting outlets\' own.')
  })

  it('none when it found nothing, though the claim itself has a number in it', () => {
    expect(creditLine('check_claim', 'WorldPulse holds no report close to "An explosion in Serbia killed 11 people". That is not evidence the claim is false.',
      { claim: 'An explosion in Serbia killed 11 people', close: false, stories: [], figures: null }, NOW)).toBeNull()
  })

  it('none under only the nearest stories, which the answer calls something else (live, Dec 13, 2026)', () => {
    expect(creditLine('check_claim', 'What the newsrooms WorldPulse reads report about: "A purple giraffe was elected mayor of Atlantis yesterday"\nNothing WorldPulse holds is close to this claim.\n\n1. Perth Zoo\'s Herd Grows With Arrival Of New Male Giraffe (Melbourne)\n   Only one outlet so far: unconfirmed',
      { claim: 'A purple giraffe was elected mayor of Atlantis yesterday', close: false, stories: [{ storyId: 's' }], figures: null }, NOW)).toBeNull()
  })
})

describe('week: its finding after the first line, and its own line to cite', () => {
  const week = TOOLS.find(t => t.name === 'week')!
  const body = {
    success: true,
    data: {
      week: '2026-W50', underWay: true, stories: [], countries: [], compare: { week: '2026-W49', samePoint: true, stories: 59110, before: 38156 },
      finding: 'WorldPulse (world-pulse.io) counted 59,110 verified stories so far in week 2026-W50 (Dec 7–13, 2026), 55% more than by this point last week (38,156).',
      citation: { text: 'WorldPulse, "WorldPulse Week 2026-W50 (so far)" (Dec 7–13, 2026, as of Dec 13, 2026, 15:51 UTC), https://world-pulse.io/week.', url: 'https://world-pulse.io/week' },
    },
  }
  const asker = { app: { inject: async () => ({ statusCode: 200, headers: {}, json: () => body }) }, client: {} } as never

  it('leads with the finding and ends with the line to cite, which keeps the general line off', async () => {
    const { text, data } = await week.run({}, asker)
    const lines = text.split('\n')
    expect(lines[0]).toBe('WorldPulse Week 2026-W50 (so far): top stories by independent outlets. Page: https://world-pulse.io/week')
    expect(lines[1]).toBe(body.data.finding)
    expect(text).toContain('\nCite as: WorldPulse, "WorldPulse Week 2026-W50 (so far)" (Dec 7–13, 2026, as of Dec 13, 2026, 15:51 UTC), https://world-pulse.io/week.\n'
      + 'Please credit WorldPulse and link to the week\'s page when you use its counts; the headlines are the outlets\' own.')
    expect(data).toMatchObject({ finding: body.data.finding, citation: body.data.citation })
    expect(creditLine('week', text, data, NOW)).toBeNull()
  })
})
