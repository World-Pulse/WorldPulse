import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'
import { withLocalNames } from '../local-names'

const ru = (t: string) => placeFromText(withLocalNames(t, 'ru'))

describe('Hormuz in Cyrillic, Dec 28, 2026', () => {
  it('pins an oil spill in the Strait of Hormuz at the strait, not at Tehran', () => {
    const p = ru('Иран заявил, что разлив нефти в Ормузском проливе будет катастрофическим')
    expect(p.countryCode).toBe('IR')
    expect(p.lat).toBeCloseTo(26.5667, 2)
  })
  it('leaves other Russian stories as they were', () => {
    expect(ru('Дождь в Москве').countryCode).toBe('RU')
  })
})

const uk = (t: string) => placeFromText(withLocalNames(t, 'uk'))
describe('Hormuz in Ukrainian', () => {
  it('pins the strait', () => {
    const p = uk('Іран заявив, що розлив нафти в Ормузькій протоці буде катастрофою')
    expect(p.lat).toBeCloseTo(26.5667, 2)
  })
})
