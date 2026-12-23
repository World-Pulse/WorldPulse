/**
 * Each page's post says what its share picture says (Nov 29, 2026, the map roadmap's "Copy post text next to every
 * share picture"): the same names and figures, from the same data, so a post can't disagree with its picture as the
 * Sudan and South Sudan post did.
 */
import { describe, it, expect } from 'vitest'
import {
  dayName, dayPost, directoryPost, entityPost, gapPost, inSentence, mapPost, people, pictureName, postFreshness, postLink, postText, storyPost, weekPost, countryPost,
} from '../post-text'
import { nearTie, tieGap } from '../near-tie'
import { gapCardText, gapPath, gapSpan, people as gapPeople, type CoverageGapData } from '../coverage-gap'
import { weekCardText } from '../week-card'
import { storyCardText } from '../story-card'
import { entityCardText } from '../entity-card'
import { directoryCardText } from '../directory-card'
import { weekRange } from '../entity-directory'
import { countryCardText } from '../country-card'
import { mapCardText } from '../map-card'
import { dayCardText, dayLabel } from '../map-day-card'

const crisis = (code: string, name: string, displaced: number, outlets: number) => ({
  rank: 1, code, name, displaced, inside: displaced, abroad: 0, outlets, outletsAbroad: 0, peoplePerOutlet: outlets ? displaced / outlets : displaced, articles: outlets * 2, stories: [], sites: [],
})
// South Sudan first, well clear of Sudan (119,125 and 92,150 displaced people per outlet)
const gap = (over: Partial<CoverageGapData> = {}): CoverageGapData => ({
  window: 'last7days', week: null, start: '2026-11-22T20:00:00Z', end: '2026-11-29T20:00:00Z', minDisplaced: 1_000_000, unhcrYear: 2025,
  crises: [crisis('SS', 'South Sudan', 3_812_000, 32), crisis('SD', 'Sudan', 12_901_000, 140), crisis('SY', 'Syria', 10_600_000, 112), crisis('SO', 'Somalia', 4_100_000, 40), crisis('CF', 'Central African Republic', 1_300_000, 12)],
  mostCovered: [{ code: 'US', name: 'United States', outlets: 2763, articles: 9000 }, { code: 'CN', name: 'China', outlets: 1075, articles: 3000 }],
  totals: { articles: 1, outlets: 1, countries: 1, crisisArticles: 1, crisisShare: 0.1, crisisDisplaced: 1 }, generatedAt: '2026-11-29T20:00:00Z',
  ...over,
} as CoverageGapData)
// Nov 29, 2026: Sudan 120,570 and South Sudan 119,125 displaced people per outlet, 1.2% apart
const tied = (over: Partial<CoverageGapData> = {}) => gap({
  crises: [crisis('SD', 'Sudan', 12_901_000, 107), crisis('SS', 'South Sudan', 3_812_000, 32), crisis('SY', 'Syria', 10_600_000, 112), crisis('SO', 'Somalia', 4_100_000, 40), crisis('CF', 'Central African Republic', 1_300_000, 12)],
  ...over,
})

describe('a post and its address', () => {
  it('is the words, a blank line and the page’s address without https', () => {
    expect(postLink('/under-reported/2026-W48')).toBe('world-pulse.io/under-reported/2026-W48')
    expect(postLink('/')).toBe('world-pulse.io')
    expect(postText({ body: 'Words.', link: 'world-pulse.io/map' })).toBe('Words.\n\nworld-pulse.io/map')
    expect(people(3_812_000)).toBe(gapPeople(3_812_000))
    expect(people(980_400)).toBe(gapPeople(980_400))
  })
})

describe('the under-reported list', () => {
  it('names the picture’s crisis with the picture’s figures, the figures’ year, the most-covered country and the next three', () => {
    const d = gap()
    const card = gapCardText(d)
    const p = gapPost(d, gapSpan(d), gapPath(d))
    expect(nearTie(d.crises)).toBeNull()
    expect(card.name).toBe('South Sudan')
    expect(p.body).toContain('The most under-reported crisis this week: South Sudan.')
    expect(card.counts).toContain('3.8 million displaced · 32 outlets')
    expect(p.body).toContain('3.8 million people displaced (2025 figures). 32 news outlets reported on it in the last 7 days. For comparison, 2,763 outlets reported on the United States in the last 7 days.')
    expect(card.story).toBe('Then Sudan, Syria, Somalia')
    expect(p.body).toContain('Then Sudan, Syria, Somalia.')
    expect(p.link).toBe('world-pulse.io/under-reported')
    // Sudan's figures never travel with South Sudan's name
    expect(p.body).not.toContain('12.9 million')
    // X and Bluesky get the short words; the figures' age is known for the last 7 days
    expect(p.short).toBe('The most under-reported crisis this week: South Sudan. 3.8 million people displaced; 32 news outlets reported on it in the last 7 days.')
    expect(p.short!.length).toBeLessThanOrEqual(230)
    expect(p.asOf).toBe('2026-11-29T20:00:00Z')
  })

  it('names both when the first two are nearly tied, in the picture and the post, and how close they are', () => {
    const d = tied()
    const tie = nearTie(d.crises)!
    expect(tie.map(c => c.name)).toEqual(['Sudan', 'South Sudan'])
    expect(tieGap(tie[0], tie[1])).toBe('1.2%')
    const card = gapCardText(d)
    expect(card.name).toBe('Sudan and South Sudan')
    expect(card.kind).toContain('NEARLY TIED')
    expect(card.counts).toBe('Sudan: 12.9 million displaced · 107 outlets\nSouth Sudan: 3.8 million · 32 outlets')
    expect(card.story).toBe('Then Syria, Somalia, Central African Republic')
    const p = gapPost(d, gapSpan(d), gapPath(d))
    expect(p.body).toContain('The most under-reported crisis this week is a near tie: Sudan and South Sudan.')
    expect(p.body).toContain('Sudan: 12.9 million people displaced (2025 figures), and 107 news outlets reported on it in the last 7 days.\nSouth Sudan: 3.8 million displaced, and 32 outlets.')
    expect(p.body).toContain('That is 120,570 and 119,125 displaced people for every outlet that covered them, 1.2% apart.')
    expect(p.body).toContain('For comparison, 2,763 outlets reported on the United States in the last 7 days.')
    expect(p.body).toContain('Then Syria, Somalia, Central African Republic.')
    expect(p.short).toBe('The most under-reported crisis this week is a near tie: Sudan (12.9 million displaced, 107 outlets) and South Sudan (3.8 million, 32 outlets).')
  })

  it('calls nothing a tie past 5%, or when the first had no outlet at all', () => {
    expect(nearTie([crisis('A', 'A', 1_000_000, 10), crisis('B', 'B', 950_001, 10)])).not.toBeNull()
    expect(nearTie([crisis('A', 'A', 1_000_000, 10), crisis('B', 'B', 949_000, 10)])).toBeNull()
    expect(nearTie([crisis('A', 'A', 1_000_000, 0), crisis('B', 'B', 1_000_000, 0)])).toBeNull()
    expect(nearTie([crisis('A', 'A', 1_000_000, 10)])).toBeNull()
  })

  it('says which week a finished week is, and links to that week, whose picture no longer changes', () => {
    const d = gap({ window: 'week', week: '2026-W48', start: '2026-11-23T00:00:00Z', end: '2026-11-29T23:59:59Z' })
    const p = gapPost(d, gapSpan(d), gapPath(d))
    expect(p.body).toContain(`The most under-reported crisis in the week of ${gapSpan(d)}: South Sudan.`)
    expect(p.body).toContain('reported on it that week.')
    expect(p.link).toBe('world-pulse.io/under-reported/2026-W48')
    // a finished week's figures don't change: no age to check
    expect(p.asOf).toBeUndefined()
  })

  it('says so when no outlet covered it', () => {
    const d = gap({ crises: [crisis('ER', 'Eritrea', 1_100_000, 0)] })
    expect(gapPost(d, gapSpan(d), gapPath(d)).body).toContain('No news outlet WorldPulse reads reported on it in the last 7 days.')
  })
})

describe('WorldPulse Week', () => {
  it('ranks as the picture does, with its top story and outlets', () => {
    const d = { start: '2026-11-23T00:00:00Z', underWay: true, stories: [
      { title: 'Ceasefire talks resume in Doha', outletCount: 77, verifiedAt: '2026-11-25T10:00:00Z' },
      { title: 'Second story', outletCount: 40, verifiedAt: null },
    ] }
    const card = weekCardText(d as never)
    const p = weekPost(d, '/week')
    expect(card.proof).toBe('Verified · 77 outlets')
    expect(p.body).toContain(`WorldPulse Week, ${card.name}, 2026, so far: the top 2 stories, ranked by how many independent outlets reported each.`)
    expect(p.body).toContain('No. 1: Ceasefire talks resume in Doha (verified, 77 outlets)')
    expect(p.link).toBe('world-pulse.io/week')
  })
})

describe('how old a post’s figures are', () => {
  const at = Date.parse('2026-11-29T20:00:00Z')
  it('says so, and holds a post whose figures are more than 6 hours old', () => {
    expect(postFreshness(undefined, at)).toBeNull()
    expect(postFreshness('2026-11-29T19:59:30Z', at)).toEqual({ label: 'Figures from just now', stale: false })
    expect(postFreshness('2026-11-29T19:20:00Z', at)).toEqual({ label: 'Figures from 40 minutes ago', stale: false })
    expect(postFreshness('2026-11-29T17:00:00Z', at)).toEqual({ label: 'Figures from 3 hours ago', stale: false })
    expect(postFreshness('2026-11-29T13:30:00Z', at)).toEqual({ label: 'Figures from 7 hours ago', stale: 'figures' })
  })

  it('holds the post on a page open more than 30 minutes, whose picture, drawn now, may be newer than its words', () => {
    expect(postFreshness('2026-11-29T19:20:00Z', at, at - 29 * 60_000)?.stale).toBe(false)
    expect(postFreshness('2026-11-29T19:20:00Z', at, at - 31 * 60_000)?.stale).toBe('page')
    // a post whose figures don't change is never held
    expect(postFreshness(undefined, at, at - 600 * 60_000)).toBeNull()
  })

  it('names countries as a sentence does', () => {
    expect(inSentence('United States')).toBe('the United States')
    expect(inSentence('Democratic Republic of the Congo')).toBe('the Democratic Republic of the Congo')
    expect(inSentence('China')).toBe('China')
    expect(inSentence('Sudan')).toBe('Sudan')
  })

  it('keeps the short words for X and Bluesky within 230 characters, cut at a word', () => {
    const long = 'Democratic Republic of the Congo and Its Very Long Neighbouring Provinces Far Away'
    const d = gap({ crises: [crisis('CD', long, 7_000_000, 2), crisis('XX', `${long} Too`, 6_990_000, 2)] })
    const p = gapPost(d, gapSpan(d), gapPath(d))
    expect(p.short!.length).toBeLessThanOrEqual(230)
    expect(p.short!.endsWith('…')).toBe(true)
  })
})

describe('a saved share picture', () => {
  it('is named for the site, the page and the day', () => {
    // noon on Nov 29 on this computer's own calendar
    const day = new Date(2026, 10, 29, 12)
    expect(pictureName('/under-reported', day)).toBe('worldpulse-under-reported-2026-11-29.png')
    expect(pictureName('/under-reported/2026-W48', day)).toBe('worldpulse-under-reported-2026-W48-2026-11-29.png')
    expect(pictureName('/countries/SD', day)).toBe('worldpulse-countries-SD-2026-11-29.png')
    expect(pictureName('/', day)).toBe('worldpulse-2026-11-29.png')
    expect(pictureName('/entities/caf%C3%A9-1a2b', day)).toBe('worldpulse-entities-cafC3A9-1a2b-2026-11-29.png')
  })
})

describe('a story', () => {
  it('gives the picture’s outlet count and whether the story is verified', () => {
    const story = { title: 'Ceasefire  talks resume\nin Doha', status: 'verified' }
    expect(storyCardText(story, { outlets: 77, verified: true }).proof).toBe('Verified · 77 outlets')
    expect(storyPost({ title: story.title, outlets: 77, verified: true }, '/signals/abc').body)
      .toBe('Ceasefire talks resume in Doha\n\nVerified: 77 independent outlets have reported it.')
    expect(storyCardText(story, { outlets: 4, verified: false }).proof).toBe('4 outlets so far · not yet verified')
    expect(storyPost({ title: 'X', outlets: 4, verified: false }, '/signals/abc').body).toContain('4 outlets have reported it so far; not verified yet.')
    expect(storyPost({ title: 'X', outlets: 1, verified: false }, '/signals/abc').body).toContain('One outlet has reported it so far')
  })
})

describe('a person, place or organization', () => {
  it('counts the reports as the picture does', () => {
    const p = { entity: { name: 'Antonio Guterres', type: 'person' }, activity: { last24h: 1234, last7d: 5678, daily: [] },
      stories: [{ title: 'UN chief calls for a ceasefire', outletCount: 31, verifiedAt: '2026-11-28T09:00:00Z' }] }
    const card = entityCardText(p)
    expect(card.counts).toBe('1,234 reports in 24 hours · 5,678 this week')
    const post = entityPost(p, '/entities/antonio-guterres-1a2b')
    expect(post.body).toContain('Antonio Guterres in the news: 1,234 reports in the last 24 hours, 5,678 this week.')
    expect(card.proof).toBe('Verified · 31 outlets')
    expect(post.body).toContain('Most reported: UN chief calls for a ceasefire (verified, 31 outlets)')
  })
})

describe('who was in the news', () => {
  it('lists the picture’s three of each, with their reports', () => {
    const e = (name: string, last7d: number) => ({ id: name, type: 't', name, last24h: 1, last7d, previous7d: 1, change: null })
    const d = { groups: [
      { key: 'people' as const, label: 'People', entities: [e('Donald Trump', 2140), e('Vladimir Putin', 980), e('Xi Jinping', 640), e('Fourth', 10)] },
      { key: 'places' as const, label: 'Places', entities: [e('Gaza', 1500)] },
      { key: 'organisations' as const, label: 'Organizations', entities: [] },
    ], total: 4, generatedAt: '2026-11-29T20:00:00Z' }
    const card = directoryCardText(d)!
    const post = directoryPost(d, weekRange(d.generatedAt))
    expect(card.columns[0]!.rows.map(r => `${r.name} (${r.count})`)).toEqual(['Donald Trump (2,140 reports)', 'Vladimir Putin (980 reports)', 'Xi Jinping (640 reports)'])
    expect(post.body).toContain('People: Donald Trump (2,140 reports), Vladimir Putin (980 reports), Xi Jinping (640 reports)')
    expect(post.body).toContain('Places: Gaza (1,500 reports)')
    expect(post.body).not.toContain('Organizations:')
    expect(post.body).toContain(card.range)
    expect(post.link).toBe('world-pulse.io/entities')
  })
})

describe('a country', () => {
  it('has the picture’s week, last 24 hours and newest story', () => {
    const c = { name: 'Sudan', total_signals: 214, recent_signals: [{ title: '' }, { title: 'Aid convoy reaches El Fasher', source_count: 6 }],
      hourly_trend: Array.from({ length: 30 }, (_, i) => ({ hour: String(i), count: i < 6 ? 100 : 2 })) }
    const card = countryCardText(c)
    expect(card.counts).toBe('214 verified stories this week · 48 in 24 hours')
    const post = countryPost(c, '/countries/SD')
    expect(post.body).toContain('Sudan: 214 verified stories this week, 48 in the last 24 hours.')
    expect(card.story).toBe('Aid convoy reaches El Fasher')
    expect(post.body).toContain('Latest: Aid convoy reaches El Fasher')
    expect(post.link).toBe('world-pulse.io/countries/SD')
  })
})

describe('the live map and a morning video’s day', () => {
  it('has the picture’s figures and the 202 countries covered', () => {
    const day = { verified24h: 4398, outlets24h: 1453, countries24h: 140 }
    const card = mapCardText(day, [])!
    expect(card.stats.map(s => s.value)).toEqual(['4,398', '1,453', '202'])
    const post = mapPost(day)
    expect(post.body).toBe("The world's news on one live map: 4,398 verified stories in the last 24 hours, from 1,453 outlets, across the 202 countries WorldPulse covers.")
    expect(post.body).not.toContain('140')
    expect(post.link).toBe('world-pulse.io/map')
  })

  it('names the video’s day as its card does', () => {
    const card = { date: '2026-11-12', reports: 9120, outlets: 1301, countries: 151 }
    expect(dayName('2026-11-12')).toBe(dayLabel('2026-11-12', 'long'))
    expect(dayCardText(card).day).toBe(dayName('2026-11-12').toUpperCase())
    const post = dayPost(card, '/map/day/2026-11-12')
    expect(post.body).toBe('The world in 30 seconds, Thursday, November 12: 9,120 reports from 1,301 outlets on one map, across the 202 countries WorldPulse covers.')
    expect(post.link).toBe('world-pulse.io/map/day/2026-11-12')
  })
})
