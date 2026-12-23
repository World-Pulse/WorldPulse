import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'

describe('Pins, Dec 6, 2026', () => {
  it('pins Kota Tinggi stories in Johor, not at Kuala Lumpur', () => {
    const p = placeFromText('Two women killed in Kota Tinggi crash')
    expect(p.countryCode).toBe('MY')
    expect(p.lat).toBeCloseTo(1.74, 1)
  })
  it('pins Srisailam Highway curbs at Srisailam, not at Chennai', () => {
    const p = placeFromText('Global Summit traffic curbs on Srisailam Highway from December 7 to 9')
    expect(p.countryCode).toBe('IN')
    expect(p.lat).toBeCloseTo(16.07, 1)
  })
})
