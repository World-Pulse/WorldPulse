import { describe, it, expect } from 'vitest'
import { placeFromText, withoutNonPlaceNames } from '../geo'

const read = (head: string, body = ''): string | undefined => placeFromText(withoutNonPlaceNames(head, body, 'TR')[0]).name

describe('a town in a football club name is not the place, Dec 20, 2026', () => {
  it('Çorum FK is a club', () => {
    expect(read("Gençlerbirliği'nden kritik zafer: Çorum FK'yı mağlup etti")).toBeUndefined()
  })
  it('FC Porto and Rio Ave FC are clubs', () => {
    expect(read('FC Porto beat Sporting')).toBeUndefined()
    expect(read('Rayo beats Girona FC 2-1')).toBeUndefined()
  })
  it('a real place beside a club is still read', () => {
    expect(read('Fans of Çorum FK gather in Istanbul')).toBe('Istanbul')
  })
  it('leaves other headlines alone', () => {
    expect(read('Earthquake hits Çorum province')).toBeTruthy()
    expect(read('Explosion in Istanbul after FC match')).toBeTruthy()
  })
})
