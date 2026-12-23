/**
 * Arctic weather is not the North Pole. Dec 4, 2026: Adevărul's "Val de aer arctic peste România" sat at 90°N.
 */
import { describe, it, expect } from 'vitest'
import { placeFromText, withoutNonPlaceNames } from '../geo'

const read = (t: string, home = 'RO') => placeFromText(withoutNonPlaceNames(t, '', home)[0])

describe('arctic weather', () => {
  it('does not pin an arctic air mass at the pole', () => {
    expect(read('Val de aer arctic peste România')?.name).not.toBe('Arctic')
    expect(read('Arctic blast to hit Poland this weekend', 'PL')?.countryCode).toBe('PL')
  })
  it('keeps the Arctic when the story is about it', () => {
    expect(read('Russia expands Arctic military bases')?.countryCode).not.toBe('RO')
    expect(read('Arctic sea ice hits record low')?.name).toBe('Arctic')
  })
})
