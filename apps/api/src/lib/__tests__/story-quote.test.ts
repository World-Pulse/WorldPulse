/**
 * The AI tools' sentence for a story is its page's, word for word (Dec 7, 2026, Devon: "Make the count quotable"):
 * this checks lib/story-quote.ts against the page's own function (apps/web/src/lib/story-count.ts) over every kind of
 * story and every two-letter country code, so the two can't drift apart.
 */
import { describe, it, expect } from 'vitest'
import { storyQuote, type StoryQuoteFacts } from '../story-quote'
import { storyFactLine } from '../../../../web/src/lib/story-count'

/** The page's sentence for the same facts (it takes undefined where the tools may have null) */
const pageSays = (f: StoryQuoteFacts): string => storyFactLine({
  verified: f.verified, outlets: f.outlets, outletsAll: f.outletsAll ?? undefined, countries: f.countries ?? undefined,
  firstReportAt: f.firstReportAt, local: f.local ?? undefined, country: f.country,
})

describe('storyQuote', () => {
  it('names who counted, then the count, as the page says it', () => {
    expect(storyQuote({ verified: true, outlets: 81, countries: 36, firstReportAt: '2026-11-07T15:31:00.000Z' }))
      .toBe('WorldPulse counted 81 outlets in 36 countries reporting this verified story since Nov 7.')
    expect(storyQuote({ verified: false, outlets: 3, countries: 1 })).toBe('WorldPulse counted 3 outlets reporting this story so far. It is not verified yet.')
    expect(storyQuote({ verified: false, outlets: 1 })).toBe('WorldPulse counted 1 outlet reporting this story so far: treat it as unconfirmed.')
    expect(storyQuote({ verified: false, outlets: 0 })).toBe('')
  })

  it("says a longer story's count as its last 2 days, then how many since it began, and its own country's newsrooms", () => {
    // Reko Diq, Dec 7, 2026
    expect(storyQuote({ verified: true, outlets: 191, outletsAll: 276, countries: 43, firstReportAt: '2026-12-04T22:59:41.430Z', local: 18, country: 'PK' }))
      .toBe('WorldPulse counted 191 outlets in 43 countries reporting this verified story in its last 2 days, 18 of them from Pakistan. 276 outlets have reported it since Dec 4.')
    expect(storyQuote({ verified: true, outlets: 34, countries: 26, firstReportAt: '2026-11-10T09:26:42.192Z', local: 3, country: 'US' }))
      .toBe('WorldPulse counted 34 outlets in 26 countries reporting this verified story since Nov 10, 3 of them from the United States.')
    // a story not verified yet doesn't name its own country's newsrooms
    expect(storyQuote({ verified: false, outlets: 4, outletsAll: 6, firstReportAt: '2026-11-30T08:00:00.000Z', local: 2, country: 'PK' }))
      .toBe('WorldPulse counted 4 outlets reporting this story in its last 2 days. 6 outlets have reported it since Nov 30. It is not verified yet.')
  })

  it("is the story page's sentence, word for word, for every kind of story", () => {
    let checked = 0
    for (const verified of [true, false])
      for (const outlets of [0, 1, 2, 34, 191])
        for (const more of [undefined, 0, 85])
          for (const countries of [undefined, null, 1, 2, 43])
            for (const firstReportAt of [undefined, null, '2026-12-04T22:59:41.430Z', 'not a date'])
              for (const [local, country] of [[undefined, undefined], [18, 'PK'], [3, 'us'], [5, 'GB'], [500, 'GB'], [2, null], [2, 'Pakistan']] as const) {
                const f: StoryQuoteFacts = { verified, outlets, outletsAll: more === undefined ? undefined : outlets + more, countries, firstReportAt, local, country }
                expect(storyQuote(f)).toBe(pageSays(f))
                checked++
              }
    expect(checked).toBe(2 * 5 * 3 * 5 * 4 * 7)
  })

  it('names every country as the page names it', () => {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    let named = 0
    for (const a of A) for (const b of A) {
      const f: StoryQuoteFacts = { verified: true, outlets: 5, countries: 3, firstReportAt: '2026-12-07T10:00:00.000Z', local: 2, country: a + b }
      const got = storyQuote(f)
      expect(got).toBe(pageSays(f))
      if (got.includes('of them from')) named++
    }
    // the world's countries and territories are named; codes no country has are left out
    expect(named).toBeGreaterThan(240)
  })
})
