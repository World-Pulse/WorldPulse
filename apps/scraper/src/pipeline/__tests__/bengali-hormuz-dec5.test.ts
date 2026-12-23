import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'
import { withLocalNames } from '../local-names'

const bn = (t: string) => placeFromText(withLocalNames(t, 'bn'))

describe('Bengali places, Dec 5, 2026', () => {
  it('pins a jet down near Hormuz at the strait, not at Washington', () => {
    const p = bn('হরমুজ প্রণালীর কাছে মার্কিন যুক্তরাষ্ট্রের যুদ্ধবিমান বিধ্বস্ত')
    expect(p.countryCode).toBe('IR')
  })
  it('pins Balochistan stories in Balochistan, not at the capital', () => {
    const p = bn('বেলুচিস্তানে রেকো ডিক খনিতে হামলা, পাকিস্তান')
    expect(p.lat).toBeCloseTo(30.18, 1)
  })
  it('leaves other Bengali stories as they were', () => {
    expect(bn('ঢাকায় বিক্ষোভ').countryCode).toBe('BD')
  })
})
