import { describe, it, expect } from 'vitest'
import { entityJsonUrl, placeLinks } from '@/lib/entity-page'

// Entity pages: where each one is in the news, and its data next to the page (Dec 17, 2026; Devon's items 1 and 5)
describe('entity page helpers', () => {
  it('links the profile data at the public API address', () => {
    expect(entityJsonUrl('e503847e4ee3f485')).toBe('https://api.world-pulse.io/api/v1/knowledge-graph/entities/e503847e4ee3f485/profile')
  })

  it('turns country codes into country page links with their counts, leaving out unknown codes and zero counts', () => {
    const links = placeLinks([{ code: 'SD', n: 41 }, { code: 'xx-1', n: 5 }, { code: 'eg', n: 6 }, { code: 'NG', n: 0 }])
    expect(links.map(l => [l.href, l.n])).toEqual([['/countries/SD', 41], ['/countries/EG', 6]])
    expect(links[0].label).toMatch(/Sudan/)
  })

  it('is empty for a profile kept before the countries came in', () => {
    expect(placeLinks(undefined)).toEqual([])
  })
})
