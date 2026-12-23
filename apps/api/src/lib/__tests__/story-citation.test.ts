/**
 * The WorldPulse Count's citation (Dec 7, 2026; lib/story-citation.ts): the count with its name, the time it was
 * counted and the story's page, so a quote carries WorldPulse's name and can be checked against its time.
 */
import { describe, it, expect } from 'vitest'
import { storyCitation, citationTime, countWords, COUNT_NAME } from '../story-citation'

const STORY = '11111111-1111-4111-8111-111111111111'
const PAGE = '99999999-9999-4999-8999-999999999999'

describe('citationTime', () => {
  it('says the time in UTC, as the story pages give times', () => {
    expect(citationTime('2026-12-08T03:13:59.900Z')).toBe('Dec 8, 2026, 03:13 UTC')
    expect(citationTime(new Date('2026-01-05T17:02:00Z'))).toBe('Jan 5, 2026, 17:02 UTC')
    // a time in another zone is said in UTC
    expect(citationTime('2026-12-07T22:13:00-05:00')).toBe('Dec 8, 2026, 03:13 UTC')
    expect(citationTime('not a time')).toBe('')
    expect(citationTime(null)).toBe('')
  })
})

describe('countWords', () => {
  it('gives outlets, countries from two, and whether it is verified', () => {
    expect(countWords(311, 52, true)).toBe('311 outlets in 52 countries (verified)')
    expect(countWords(3, 1, false)).toBe('3 outlets (not verified yet)')
    expect(countWords(1, null, false)).toBe('1 outlet (not verified yet)')
    expect(countWords(0, 5, true)).toBe('')
  })
})

describe('storyCitation', () => {
  it('names the count, says when it was counted and links the story\'s page', () => {
    const c = storyCitation({ storyId: STORY, pageId: PAGE, outlets: 311, countries: 52, verified: true, asOf: '2026-12-08T03:13:20Z', countedUpTo: '2026-12-08T03:05:11Z' })
    expect(c).toEqual({
      measure: COUNT_NAME,
      source: 'WorldPulse',
      text: `WorldPulse Count: 311 outlets in 52 countries (verified), as of Dec 8, 2026, 03:13 UTC. Source: WorldPulse, https://world-pulse.io/signals/${PAGE}`,
      url: `https://world-pulse.io/signals/${PAGE}`,
      asOf: '2026-12-08T03:13:20.000Z',
      countedUpTo: '2026-12-08T03:05:11.000Z',
      history: `https://api.world-pulse.io/api/v1/stories/${STORY}/count-history`,
      method: 'https://world-pulse.io/how-we-count#worldpulse-count',
      credit: 'Credit WorldPulse and link to the story\'s page when you use its counts, as WorldPulse\'s terms ask.',
      terms: 'https://world-pulse.io/terms',
    })
    expect(COUNT_NAME).toBe('WorldPulse Count')
  })

  it('links the story\'s first report without a page, and gives nothing without a count or a time', () => {
    const c = storyCitation({ storyId: STORY, outlets: 1, verified: false, asOf: new Date('2026-12-08T03:13:00Z') })
    expect(c?.url).toBe(`https://world-pulse.io/signals/${STORY}`)
    expect(c?.text).toBe(`WorldPulse Count: 1 outlet (not verified yet), as of Dec 8, 2026, 03:13 UTC. Source: WorldPulse, https://world-pulse.io/signals/${STORY}`)
    expect(c?.countedUpTo).toBeNull()
    expect(storyCitation({ storyId: STORY, outlets: 0, verified: true, asOf: new Date() })).toBeNull()
    expect(storyCitation({ storyId: STORY, outlets: 4, verified: true, asOf: 'never' })).toBeNull()
    expect(storyCitation({ storyId: '', outlets: 4, verified: true, asOf: new Date() })).toBeNull()
  })
})
