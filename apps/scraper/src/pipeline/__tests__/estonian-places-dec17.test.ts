/**
 * Estonian cities and more countries (Dec 17, 2026, 12 AM): of six Estonian stories on the map's newest list, Delfi's
 * "Brüsselis" and "Tallinna börsil" and ERR's Brussels story were unpinned or at the wrong country.
 */
import { describe, it, expect } from 'vitest'
import { withLocalNames } from '../local-names'

const et = (t: string) => withLocalNames(t, 'et')

describe('Estonian places', () => {
  it('reads Brussels and Tallinn in their cases', () => {
    expect(et('Zelenskõi kohtub G20 tippkohtumise järel Brüsselis ELi juhtidega')).toContain('Brussels')
    expect(et('Peaminister Michal Brüsselis: Ukraina ja Moldova tee')).toContain('Brussels')
    expect(et('Mõjuvõimas investor Tallinna börsil')).toContain('Tallinn')
    expect(et('Tartus ja Narvas')).toMatch(/Tartu.*Narva/)
  })
  it('reads more countries', () => {
    expect(et('Poolas ja Iisraelis')).toMatch(/Poland.*Israel/)
    expect(et('Türgi president Washingtonis')).toMatch(/Turkey.*Washington/)
  })
  it('leaves other words alone', () => {
    expect(et('Tallinnfilm ja tartuülikool')).toBe('Tallinnfilm ja tartuülikool')
    expect(et('Riigikohus tühistas karistuse')).toBe('Riigikohus tühistas karistuse')
  })
})
