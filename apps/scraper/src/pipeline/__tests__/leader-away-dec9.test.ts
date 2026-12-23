/**
 * A chief minister or governor away is not at home. Dec 9, 2026: The Assam Tribune's "Assam CM in Tokyo courts
 * investors at SEMICON Japan" sat in Assam.
 */
import { describe, it, expect } from 'vitest'
import { placeFromText, withoutNonPlaceNames } from '../geo'

const read = (t: string, home = 'IN') => placeFromText(withoutNonPlaceNames(t, '', home)[0])

describe('a leader away', () => {
  it('pins the city the leader is in, not the home state', () => {
    expect(read('Assam CM in Tokyo courts investors at SEMICON Japan')?.countryCode).toBe('JP')
    expect(read('Kerala Chief Minister in Dubai for investment talks')?.countryCode).toBe('AE')
  })
  it('keeps the home state when the leader is not abroad', () => {
    expect(read('Assam CM in talks over flood relief')?.countryCode).toBe('IN')
    expect(read('Assam CM in Guwahati reviews flood relief')?.name).toMatch(/Guwahati/)
    expect(read('Assam CM announces new scheme')?.countryCode).toBe('IN')
  })
})
