/**
 * Ho Chi Minh the man is not the city. Dec 18, 2026: Prensa Latina's "Vietnam honra a Ho Chi Minh en el Dia de la
 * Resistencia" sat at a pin on the coast south-east of Ho Chi Minh City.
 */
import { describe, it, expect } from 'vitest'
import { placeFromText, withoutNonPlaceNames } from '../geo'

const read = (t: string, home = 'VN') => placeFromText(withoutNonPlaceNames(t, '', home)[0])

describe('Ho Chi Minh the person', () => {
  it('does not pin the man at the province', () => {
    expect(read('Vietnam honra a Ho Chi Minh en el Dia de la Resistencia', 'CU')?.name).not.toBe('Ho Chi Minh')
    expect(read('Vietnam honors President Ho Chi Minh', 'CU')?.name).not.toBe('Ho Chi Minh')
    expect(read('Visitors queue at the Ho Chi Minh Mausoleum', 'CU')?.name).not.toBe('Ho Chi Minh')
  })
  it('keeps the city', () => {
    expect(read('Flooding in Ho Chi Minh City closes schools', 'VN')?.name).toBe('Ho Chi Minh City')
  })
})
