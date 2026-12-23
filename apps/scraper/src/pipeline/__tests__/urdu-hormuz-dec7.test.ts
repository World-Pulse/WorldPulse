import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'
import { withLocalNames } from '../local-names'

const ur = (t: string) => placeFromText(withLocalNames(t, 'ur'))

describe('Urdu places, Dec 7, 2026', () => {
  it('pins a jet down near Hormuz at the strait, not at Washington', () => {
    const p = ur('آبنائے ہرمز کے قریب امریکی جنگی طیارہ اپنے ہی طیارے کی فائرنگ سے تباہ ہوا تھا امریکی فوج')
    expect(p.countryCode).toBe('IR')
  })
  it('leaves other Urdu stories as they were', () => {
    expect(ur('کراچی میں بارش').countryCode).toBe('PK')
  })
})
