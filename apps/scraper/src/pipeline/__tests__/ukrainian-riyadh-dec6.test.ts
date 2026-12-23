import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'
import { withLocalNames } from '../local-names'

const uk = (t: string) => placeFromText(withLocalNames(t, 'uk'))

describe('Ukrainian Gulf cities, Dec 6, 2026', () => {
  it('pins a drone attack on a Riyadh tower at Saudi Arabia, not Iran', () => {
    const p = uk('Хусити атакували безпілотником знаковий хмарочос Al Faisaliah Tower у Ер-Ріяді')
    expect(p.countryCode).toBe('SA')
  })
  it('reads Jeddah and Dubai', () => {
    expect(uk('Удар по порту в Джидді').countryCode).toBe('SA')
    expect(uk('Пожежа в Дубаї').countryCode).toBe('AE')
  })
  it('leaves other Ukrainian stories as they were', () => {
    expect(uk('Вибухи у Харкові').countryCode).toBe('UA')
  })
})
