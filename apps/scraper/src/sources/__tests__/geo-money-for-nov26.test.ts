/**
 * A country named as who money is for is not where the story is (Nov 26, 2026: North Macedonia's "Bulgaria to join
 * new EU loan for Ukraine" sat in Ukraine). Kept when the text names no other place.
 */
import { describe, it, expect } from 'vitest'
import { withoutNonPlaceNames, mentionedCountries } from '../../pipeline/geo'

const read = (head: string, body = '', home: string | null = 'MK') => {
  const [h, b] = withoutNonPlaceNames(head, body, home)
  return [...new Set([...mentionedCountries(h), ...mentionedCountries(b)])]
}

describe('money for a country', () => {
  it('reads the country that joins the loan, not the one it is for', () => {
    expect(read('Bulgaria to join new EU loan for Ukraine')).toEqual(['BG'])
    expect(read('Germany backs €90bn loan for Ukraine')).toEqual(['DE'])
  })
  it('keeps the country when the text names no other', () => {
    expect(read('EU agrees loan for Ukraine', '', 'BE')).toEqual(['UA'])
    expect(read('Funding for Ukraine approved')).toEqual(['UA'])
  })
  it('leaves other wording alone', () => {
    expect(read('Bulgaria sends aid to Ukraine')).toContain('UA')
  })
})
