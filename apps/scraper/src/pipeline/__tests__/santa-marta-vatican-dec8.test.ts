/**
 * Dec 8, 2026 live read: a Spanish story about the Vatican's tribute to Pope Francis "en Santa Marta" (the Pope's
 * residence) sat at Santa Marta, Colombia. The residence is blanked when the text names the Vatican or a pope.
 */
import { describe, it, expect } from 'vitest'
import { withoutNonPlaceNames } from '../geo'

describe('Casa Santa Marta', () => {
  it('blanks Santa Marta when the Vatican or a pope is named', () => {
    for (const t of [
      'El Vaticano prepara un homenaje al papa Francisco en la habitación donde vivió en Santa Marta',
      'Pope Leo moves into Santa Marta guesthouse',
    ]) {
      const [h] = withoutNonPlaceNames(t, '', 'AR')
      expect(h).not.toMatch(/Santa Marta/)
    }
  })
  it('keeps the Colombian city otherwise', () => {
    for (const t of ['Lluvias en Santa Marta dejan barrios inundados', 'El papa Francisco visita Santa Marta, Colombia']) {
      const [h] = withoutNonPlaceNames(t, '', 'CO')
      expect(h).toMatch(/Santa Marta/)
    }
  })
})
