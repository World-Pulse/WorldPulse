/**
 * Where people are from is not where their deportation story is. Dec 19, 2026: Al Jazeera, CBS and PBS's "Rubio clears
 * way to deport Somali refugees without permanent residence" sat in Somalia.
 */
import { describe, it, expect } from 'vitest'
import { mentionedCountries, withoutNonPlaceNames } from '../geo'

const named = (t: string) => mentionedCountries(withoutNonPlaceNames(t, '', 'US')[0])

describe('people being deported or barred', () => {
  it('does not name their country', () => {
    expect(named('Rubio clears way to deport Somali refugees without permanent residence')).not.toContain('SO')
    expect(named('Judge blocks removal of Venezuelan migrants')).not.toContain('VE')
    expect(named('Trump moves to ban Afghan nationals')).not.toContain('AF')
  })
  it('keeps a country named as the place', () => {
    expect(named('Pakistan to deport Afghan refugees')).toContain('PK')
    expect(named('Somali refugees arrive in Kenya')).toContain('SO')
    expect(named('Somalia floods hit thousands')).toContain('SO')
  })
})
