/**
 * The story tour placed from the map's points (Nov 26, 2026): the replay keeps the newest 50 reports of each hour,
 * and on Thanksgiving only 2 of the day's 20 top stories had a report among them, so the tour (3 at the least)
 * didn't run and the morning video fell back to the moments' captions in any language. A story with no report in the
 * replay is now placed at its first or lead report when that is among the map's points of the day.
 */
import { describe, it, expect } from 'vitest'
import { pickTourStories, TOUR_POINTS_WAIT_MS, type DayStory, type TourSignal } from '../map-play'

const story = (over: Partial<DayStory>): DayStory => ({
  id: 's1', title: 'Fire at a Cairo market kills dozens as crews search the ruins', outlets: 59, countries: 30,
  category: 'disaster', country: 'EG', severity: 'critical', firstSeenAt: '2026-11-26T05:00:00Z', verifiedAt: '2026-11-26T05:20:00Z', ...over,
})
const signal = (over: Partial<TourSignal>): TourSignal => ({
  id: 'r1', lat: 30.04, lng: 31.24, title: 'Fire at a Cairo market kills dozens', severity: 'high', status: 'verified', is_breaking: false, ...over,
})

describe('pickTourStories with the map points', () => {
  it("places a story at its first report among the points, or at its lead, when the replay has none of its reports", () => {
    const stories = [
      story({ id: 'cairo', leadId: 'cairo-lead', outlets: 59 }),
      story({ id: 'gaza', leadId: 'gaza-lead', title: 'Israel kills nine in Gaza, including a minister, officials say', outlets: 31, country: 'PS', severity: 'high' }),
      story({ id: 'ibiza', leadId: 'ibiza-lead', title: 'One crew member dies as a diesel tanker sinks off Ibiza', outlets: 15, country: 'ES', severity: 'medium' }),
    ]
    const buckets = [{ signals: [signal({ id: 'other', story: 'cairo', lat: 30.05, lng: 31.25 })] }]
    const points = [
      signal({ id: 'gaza', lat: 31.5, lng: 34.47, title: 'Israel kills nine in Gaza' }),          // the story's first report
      signal({ id: 'ibiza-lead', lat: 38.91, lng: 1.43, title: 'Diesel tanker sinks off Ibiza' }), // its lead report
      signal({ id: 'unrelated', lat: 10, lng: 10 }),
    ]
    const picked = pickTourStories(stories, buckets, 5, points)
    expect(picked.map(s => [s.id, s.lat, s.lng])).toEqual([['cairo', 30.05, 31.25], ['gaza', 31.5, 34.47], ['ibiza', 38.91, 1.43]])
    // without the points, only the story with a report in the replay: fewer than the tour's 3
    expect(pickTourStories(stories, buckets).map(s => s.id)).toEqual(['cairo'])
  })

  it("keeps the replay's report first, leaves out points with no place, and takes an English headline from a point", () => {
    const stories = [
      story({ id: 'a', outlets: 40 }),
      story({ id: 'b', title: 'Пять погибших при пожаре в Алматы, среди них ребёнок', outlets: 30, country: 'KZ' }),
      story({ id: 'c', title: 'Six killed and twelve injured in a Lagos bus fire', outlets: 20, country: 'NG' }),
    ]
    const buckets = [{ signals: [signal({ id: 'a-rep', story: 'a', lat: 30.1, lng: 31.3 })] }]
    const points = [
      signal({ id: 'a', lat: 50, lng: 50 }),
      signal({ id: 'b', lat: 43.24, lng: 76.95, title: 'Five killed in an Almaty fire, a child among them' }),
      signal({ id: 'c', lat: 0, lng: 0 }),
    ]
    const picked = pickTourStories(stories, buckets, 5, points)
    expect(picked.map(s => [s.id, s.lat, s.title])).toEqual([['a', 30.1, stories[0].title], ['b', 43.24, 'Five killed in an Almaty fire, a child among them']])
  })

  it('the start waits a minute at most for the points', () => {
    expect(TOUR_POINTS_WAIT_MS).toBe(60_000)
  })
})
