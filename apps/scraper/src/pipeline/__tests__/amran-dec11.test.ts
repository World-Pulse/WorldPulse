/** Dec 11, 2026: Indonesia's new Vice President Amran is not Yemen's 'Amran (VOI, Beritasatu) */
import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'

const country = (text: string) => placeFromText(text).countryCode ?? null

describe('Amran the vice president is not Amran, Yemen', () => {
  it('is not pinned in Yemen', () => {
    expect(country('Amran dilantik jadi Wapres, ikut sidang kabinet bersama Prabowo')).not.toBe('YE')
    expect(country('Amran gantikan Gibran sebagai Wakil Presiden')).not.toBe('YE')
  })
  it('still finds the Yemeni city', () => {
    expect(country('Airstrike hits Amran, Yemen')).toBe('YE')
  })
})
