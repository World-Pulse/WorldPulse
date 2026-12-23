/**
 * Receipts (Dec 10, 2026): each story page render writes the count it shows, so scripts/readers.py can keep the
 * exact count every AI bot was served (lib/render-receipt.ts).
 */

import { describe, it, expect } from 'vitest'
import { receiptLine, logRenderReceipt, uaKey, isNavigation, RECEIPT_MARK } from '../render-receipt'
import type { StoryOutletCounts } from '../story-count'

const counts: StoryOutletCounts = {
  outlets: 81,
  outletsAll: 143,
  firstReportAt: '2026-12-08T01:00:00.000Z',
  verified: true,
  storyId: 'story-1',
  countries: 36,
  citation: {
    text: 'WorldPulse Count: 81 outlets in 36 countries (verified), as of Dec 8, 2026, 03:13 UTC.',
    url: 'https://world-pulse.io/signals/abc',
    asOf: '2026-12-08T03:13:00.000Z',
    history: null,
  },
}

const parse = (line: string) => {
  expect(line.startsWith(`${RECEIPT_MARK} `)).toBe(true)
  return JSON.parse(line.slice(RECEIPT_MARK.length + 1))
}

describe('render receipts', () => {
  it('write the count the page shows, with the time, the story and who asked', () => {
    const line = receiptLine({
      id: 'abc', counts, verified: true, userAgent: 'abc', lang: 'es', navigation: false, now: 1765411200123,
    })
    expect(parse(line)).toEqual({
      t: 1765411200123, id: 'abc', s: 'story-1', o: 81, c: 36, oa: 143, v: 1, a: '2026-12-08T03:13:00.000Z',
      u: 'a9993e36', l: 'es',
    })
    expect(line).not.toContain('\n')
  })

  it('say o: null when the API could not give a count, and mark in-app navigations', () => {
    const r = parse(receiptLine({ id: 'abc', counts: null, verified: false, userAgent: null, lang: null, navigation: true, now: 5 }))
    expect(r).toEqual({ t: 5, id: 'abc', o: null, v: 0, u: uaKey(''), r: 1 })
  })

  it('key a user agent by the first 8 hex characters of its SHA-1, as readers.py does', () => {
    // SHA-1("abc") = a9993e36 4706816a ba3e2571 7850c26c 9cd0d89d (FIPS 180-1 test vector)
    expect(uaKey('abc')).toBe('a9993e36')
    expect(uaKey(undefined)).toBe(uaKey(''))
    expect(uaKey('Mozilla/5.0 (compatible; GPTBot/1.4)')).toMatch(/^[0-9a-f]{8}$/)
  })

  it("know Next's in-app navigations by the headers nginx reads", () => {
    const from = (h: Record<string, string>) => (name: string) => h[name] ?? null
    expect(isNavigation(from({}))).toBe(false)
    expect(isNavigation(from({ rsc: '1' }))).toBe(true)
    expect(isNavigation(from({ 'next-router-prefetch': '1' }))).toBe(true)
    expect(isNavigation(from({ 'next-router-segment-prefetch': '/_tree' }))).toBe(true)
    expect(isNavigation(from({ 'user-agent': 'GPTBot' }))).toBe(false)
  })

  it('never break the page', () => {
    expect(() => logRenderReceipt(
      { id: 'abc', counts, verified: true, userAgent: 'x', lang: null, navigation: false },
      () => { throw new Error('stdout closed') },
    )).not.toThrow()
    const written: string[] = []
    logRenderReceipt({ id: 'abc', counts, verified: true, userAgent: 'x', lang: null, navigation: false }, l => written.push(l))
    expect(written).toHaveLength(1)
    expect(parse(written[0]!).o).toBe(81)
  })
})
