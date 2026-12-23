/**
 * Dec 2, 2026 live read: Rediff's "Waris Punjab De expels ... for backing women's quota bill" sat at Sabha, Libya.
 * "Lok Sabha", "Rajya Sabha" and "Vidhan Sabha" are India's assemblies, not a Libyan town.
 */
import { describe, it, expect } from 'vitest'
import { withoutNonPlaceNames } from '../geo'

describe('Indian assemblies', () => {
  it('blanks Sabha in Lok, Rajya and Vidhan Sabha', () => {
    for (const t of ['Bill passed in Lok Sabha', 'Rajya Sabha MP speaks', 'Punjab Vidhan Sabha session begins']) {
      const [h] = withoutNonPlaceNames(t, '', 'IN')
      expect(h).not.toMatch(/Sabha/)
    }
  })
  it('keeps the Libyan town when the text is about it', () => {
    const [h] = withoutNonPlaceNames('Clashes in Sabha, southern Libya', '', 'LY')
    expect(h).toMatch(/Sabha/)
  })
})
