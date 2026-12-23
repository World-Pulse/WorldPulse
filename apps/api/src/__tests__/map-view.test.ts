/**
 * What the map can show at once (Dec 1, 2026; lib/map-view.ts): the things in the map's view, and an even spread
 * of the most notable when there are too many.
 */
import { describe, it, expect } from 'vitest'
import { WORLD_VIEW, boundedInt, inView, parseView, thinToView, viewWidth } from '../lib/map-view'

describe('parseView', () => {
  it("reads the map's bounds, and takes anything wrong as the whole world", () => {
    expect(parseView('-10,35,30,60')).toEqual({ west: -10, south: 35, east: 30, north: 60, world: false })
    expect(parseView(undefined)).toEqual(WORLD_VIEW)
    expect(parseView('1,2,3')).toEqual(WORLD_VIEW)
    expect(parseView('a,b,c,d')).toEqual(WORLD_VIEW)
    expect(parseView('0,50,10,40')).toEqual(WORLD_VIEW)          // north below south
    expect(parseView('-200,-90,200,90')).toEqual(WORLD_VIEW)     // all the way round
  })

  it('brings bounds past ±180 back, a view across the date line keeping west east of east', () => {
    const v = parseView('170,-10,200,20')
    expect(v).toMatchObject({ west: 170, east: -160 })
    expect(inView(v, 175, 0)).toBe(true)
    expect(inView(v, -165, 0)).toBe(true)
    expect(inView(v, 0, 0)).toBe(false)
    expect(viewWidth(v)).toBe(30)
    expect(parseView('100,0,180,10')).toMatchObject({ west: 100, east: 180 })
  })
})

describe('thinToView', () => {
  const at = (p: { lng: number; lat: number; rank: number }) => p

  it('shows everything in view when it fits, most notable first', () => {
    const items = [{ lng: 1, lat: 1, rank: 1 }, { lng: 2, lat: 2, rank: 5 }, { lng: 100, lat: 2, rank: 9 }]
    expect(thinToView(items, parseView('0,0,10,10'), 10, at)).toEqual({ shown: [items[1], items[0]], inView: 2 })
  })

  it('gives every busy and quiet corner of the view its share when there are too many', () => {
    const crowd = Array.from({ length: 500 }, (_, i) => ({ lng: 1 + (i % 10) * 0.01, lat: 1, rank: 50 + (i % 7) }))
    const lone = [{ lng: 120, lat: -30, rank: 1 }, { lng: -60, lat: 40, rank: 2 }]
    const { shown, inView } = thinToView([...crowd, ...lone], WORLD_VIEW, 20, at)
    expect(inView).toBe(502)
    expect(shown).toHaveLength(20)
    expect(shown).toEqual(expect.arrayContaining(lone))
    // the crowd's share is its most notable
    expect(Math.min(...shown.filter(s => s.lng > 0 && s.lng < 5).map(s => s.rank))).toBe(56)
  })
})

describe('boundedInt', () => {
  it('keeps numbers within bounds', () => {
    expect(boundedInt(undefined, 3000, 1, 6000)).toBe(3000)
    expect(boundedInt('99999', 3000, 1, 6000)).toBe(6000)
    expect(boundedInt('x', 3000, 1, 6000)).toBe(3000)
  })
})
