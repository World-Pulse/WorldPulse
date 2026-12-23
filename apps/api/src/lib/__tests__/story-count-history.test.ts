/**
 * A story's count history (Dec 7, 2026; lib/story-count-history.ts): the WorldPulse Count it had from each moment on.
 * The count covers the two days up to the story's newest report, so the history changes only when a report comes
 * in, and its last point is the count the story's page gives now.
 */
import { describe, it, expect } from 'vitest'
import { countHistory, MAX_HISTORY_POINTS, type CountLink } from '../story-count-history'
import { outletOf } from '../outlets'

const H = 3_600_000
const T0 = Date.parse('2026-12-05T00:00:00Z')
const at = (hours: number) => T0 + hours * H
const COUNTRY: Record<string, string> = { 'a.com': 'US', 'b.com': 'US', 'c.fr': 'FR', 'd.de': 'DE' }
const countryOf = (host: string) => COUNTRY[host] ?? null

describe('countHistory', () => {
  it('gives one point for a story told at one moment, its websites once each', () => {
    const links: CountLink[] = [{ host: 'a.com', at: at(0) }, { host: 'a.com', at: at(0) }, { host: 'c.fr', at: at(0) }]
    expect(countHistory(links, countryOf)).toEqual([{ at: '2026-12-05T00:00:00.000Z', outlets: 2, countries: 2 }])
  })

  it('rises as outlets join, and falls as reports leave the two days up to the newest', () => {
    const links: CountLink[] = [
      { host: 'a.com', at: at(0) },
      { host: 'b.com', at: at(1) },        // same country: outlets up, countries not
      { host: 'c.fr', at: at(2) },
      { host: 'a.com', at: at(10) },       // a.com again: no change, no point
      { host: 'd.de', at: at(49) },        // the window is [1h, 49h]: a.com stays (its 10h link), nothing leaves
      { host: 'd.de', at: at(51) },        // [3h, 51h]: b.com (1h) and c.fr (2h) leave
      { host: 'unknown.example', at: at(60) }, // [12h, 60h]: a.com (10h) leaves; a website with no country
    ]
    expect(countHistory(links, countryOf)).toEqual([
      { at: new Date(at(0)).toISOString(), outlets: 1, countries: 1 },
      { at: new Date(at(1)).toISOString(), outlets: 2, countries: 1 },
      { at: new Date(at(2)).toISOString(), outlets: 3, countries: 2 },
      { at: new Date(at(49)).toISOString(), outlets: 4, countries: 3 },
      { at: new Date(at(51)).toISOString(), outlets: 2, countries: 2 },
      { at: new Date(at(60)).toISOString(), outlets: 2, countries: 1 },
    ])
  })

  it('keeps a report exactly two days before the newest, as the API counts (created_at >= newest - 48 hours)', () => {
    const links: CountLink[] = [{ host: 'a.com', at: at(0) }, { host: 'c.fr', at: at(48) }]
    expect(countHistory(links, countryOf).at(-1)).toMatchObject({ outlets: 2 })
    expect(countHistory([...links, { host: 'c.fr', at: at(48) + 1 }], countryOf).at(-1)).toMatchObject({ outlets: 1 })
  })

  it('ends on the count the story page gives: the websites of the two days up to the newest report', () => {
    // a long story, in any order, with links of no website
    const links: CountLink[] = []
    for (let i = 0; i < 400; i++) links.push({ host: `site${i % 37}.example`, at: at((i * 7) % 300) })
    links.push({ host: '', at: at(5) }, { host: 'a.com', at: Number.NaN })
    const newest = Math.max(...links.filter(l => Number.isFinite(l.at)).map(l => l.at))
    const page = new Set(links.filter(l => l.host && l.at >= newest - 48 * H).map(l => l.host)).size
    const points = countHistory(links, () => null)
    // the count now, since its last change (at or before the newest report)
    expect(points.at(-1)).toMatchObject({ outlets: page, countries: 0 })
    expect(Date.parse(points.at(-1)!.at)).toBeLessThanOrEqual(newest)
    // oldest first, each a change
    for (let i = 1; i < points.length; i++) {
      expect(Date.parse(points[i]!.at)).toBeGreaterThan(Date.parse(points[i - 1]!.at))
      expect(points[i]!.outlets !== points[i - 1]!.outlets || points[i]!.countries !== points[i - 1]!.countries).toBe(true)
    }
  })

  it('counts countries as the outlet directory places the websites', () => {
    const links: CountLink[] = [{ host: 'aljazeera.com', at: at(0) }, { host: 'apnews.com', at: at(1) }, { host: 'unknown-site.example', at: at(2) }]
    const points = countHistory(links, host => outletOf(host)?.country ?? null)
    expect(points.at(-1)).toMatchObject({ outlets: 3, countries: 2 })
  })

  it('keeps the newest points of a story whose count changed very often', () => {
    const links: CountLink[] = []
    // a report an hour for 1,000 hours, with one, two or three new websites in turn: more come in than leave the
    // two days, or fewer, so the count changes at almost every report
    for (let i = 0; i < 1000; i++) for (let k = 0; k <= i % 3; k++) links.push({ host: `s${i}-${k}.example`, at: at(i) })
    const points = countHistory(links, () => null)
    expect(points.length).toBe(MAX_HISTORY_POINTS)
    expect(points.at(-1)!.at).toBe(new Date(at(999)).toISOString())
  })

  it('gives nothing for a story with no links', () => {
    expect(countHistory([], countryOf)).toEqual([])
    expect(countHistory([{ host: '', at: at(0) }], countryOf)).toEqual([])
  })
})
