/**
 * Delta, British Columbia is not Delta in Minas Gerais, Brazil.
 * Dec 11, 2026: CTV and the Agassiz Harrison Observer on "hold and secure" at seven Delta high schools were pinned in Brazil.
 */
import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'

describe('Delta the BC city and Delta the Brazilian town', () => {
  it('does not pin a Metro Vancouver story in Brazil', () => {
    const t = '"Hold and secure" lifted at 7 Delta high schools after swatting calls, Delta Police say'
    expect(placeFromText(t)?.countryCode).not.toBe('BR')
    expect(placeFromText('Delta, B.C. schools placed on hold and secure after threats')?.countryCode).not.toBe('BR')
  })
})
