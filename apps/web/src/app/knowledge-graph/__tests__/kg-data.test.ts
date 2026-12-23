import { describe, it, expect } from 'vitest'
import { ago, compact, dayChange, graphHref, readableAliases, starGraph, typeName, typePlural, ENTITY_ID_RE, type EntityProfile } from '../kg-data'

const profile: EntityProfile = {
  entity: { id: 'b749a2651c6b20e0', type: 'location', name: 'United States', firstSeen: null, lastSeen: null },
  activity: { last24h: 3163, previous24h: 1652, last7d: 17253, daily: [{ day: '2026-12-14', n: 3163 }] },
  stories: [],
  latest: [],
  connections: [
    { id: '993146d622d82762', type: 'person', name: 'Donald Trump', shared: 26 },
    { id: 'g20', type: 'organisation', name: 'G20', shared: 22 },
    { id: 'col', type: 'location', name: 'Colombia', shared: 2 },
  ],
}

describe('starGraph', () => {
  it('puts the entity in the middle, biggest, with a line to each connection', () => {
    const g = starGraph(profile)
    expect(g.nodes[0]).toEqual({ id: 'b749a2651c6b20e0', type: 'location', canonical_name: 'United States', mention_count: 104 })
    expect(g.nodes.map(n => n.canonical_name)).toEqual(['United States', 'Donald Trump', 'G20', 'Colombia'])
    expect(g.edges.every(e => e.source === 'b749a2651c6b20e0')).toBe(true)
    expect(g.edges.map(e => e.target)).toEqual(['993146d622d82762', 'g20', 'col'])
  })

  it('draws more shared reports as heavier lines, from 0.3 to 3', () => {
    const w = starGraph(profile).edges.map(e => e.weight)
    expect(w[0]).toBe(3)
    expect(w[1]).toBeCloseTo(2.58, 2)
    expect(w[2]).toBeCloseTo(0.51, 2)
  })

  it('keeps at most the strongest dozen', () => {
    const many = { ...profile, connections: Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, type: 'person', name: `P${i}`, shared: 20 - i })) }
    expect(starGraph(many).nodes).toHaveLength(13)
  })

  it('draws the entity alone when nothing was named with it', () => {
    const g = starGraph({ ...profile, connections: [] })
    expect(g.nodes).toHaveLength(1)
    expect(g.edges).toEqual([])
  })
})

describe('words and numbers', () => {
  it('says how the day compares, or nothing with too little before', () => {
    expect(dayChange(3163, 1652)).toBe('up 91% on the day before')
    expect(dayChange(50, 100)).toBe('down 50% on the day before')
    expect(dayChange(10, 10)).toBe('the same as the day before')
    expect(dayChange(10, 2)).toBeNull()
    expect(dayChange(10, 0)).toBeNull()
  })

  it('shortens big numbers', () => {
    expect(compact(812)).toBe('812')
    expect(compact(9_999)).toBe('9,999')
    expect(compact(26_318)).toBe('26.3K')
    expect(compact(137_101)).toBe('137K')
    expect(compact(1_713_519)).toBe('1.7M')
  })

  it('says how long ago, in hours then days', () => {
    const now = Date.parse('2026-12-15T01:00:00Z')
    expect(ago('2026-12-15T00:40:00Z', now)).toBe('just now')
    expect(ago('2026-12-14T22:00:00Z', now)).toBe('3h ago')
    expect(ago('2026-12-10T01:00:00Z', now)).toBe('5d ago')
    expect(ago(null, now)).toBe('')
    expect(ago('not a date', now)).toBe('')
  })

  it('names types the way readers do', () => {
    expect(typeName('location')).toBe('place')
    expect(typePlural('person')).toBe('People')
    expect(typePlural('weapon_system')).toBe('Weapon systems')
    expect(typeName('something_new')).toBe('something new')
  })
})

describe('readableAliases', () => {
  it('leaves out the phrases the name extraction caught around a name', () => {
    expect(readableAliases('Ukraine', ['April Despite Ukrainian', 'Black Sea Ukraine', 'Both Countries Ukraine', 'Group Says Ukraine', 'Ukraine'])).toEqual([])
  })

  it('keeps shorter forms and other names', () => {
    expect(readableAliases('Donald Trump', ['Trump', 'President Trump', 'Donald J. Trump', 'trump'])).toEqual(['Trump'])
    expect(readableAliases('United States', ['US', 'USA', 'United States of America', 'America'])).toEqual(['US', 'USA', 'America'])
  })

  it('shows at most six, and nothing for no aliases', () => {
    expect(readableAliases('X', Array.from({ length: 10 }, (_, i) => `Alias${i}`))).toHaveLength(6)
    expect(readableAliases('X', null)).toEqual([])
  })
})

describe('addresses', () => {
  it('opens an entity at a real, shareable address', () => {
    expect(graphHref('b749a2651c6b20e0')).toBe('/knowledge-graph?entity=b749a2651c6b20e0')
  })

  it('accepts entity ids as the API makes them, and nothing else', () => {
    expect(ENTITY_ID_RE.test('b749a2651c6b20e0')).toBe(true)
    expect(ENTITY_ID_RE.test('abc')).toBe(false)
    expect(ENTITY_ID_RE.test('<script>')).toBe(false)
    expect(ENTITY_ID_RE.test('a'.repeat(65))).toBe(false)
  })
})
