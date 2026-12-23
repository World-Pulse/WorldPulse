/**
 * Dec 9, 2026 live read: Karar's "Frank Miller hayatını kaybetti: Batman ve Sin City'nin arkasındaki isim" sat at Batman,
 * Turkey. The hero is blanked when the text names his world; the city stays when the text is about the city.
 */
import { describe, it, expect } from 'vitest'
import { withoutNonPlaceNames } from '../geo'

describe('Batman the hero', () => {
  it('blanks Batman beside Sin City, Joker or a film', () => {
    for (const t of [
      "Frank Miller hayatını kaybetti: Batman ve Sin City'nin arkasındaki isim 69 yaşındaydı",
      'The new Batman film casts a fresh Joker',
    ]) {
      const [h] = withoutNonPlaceNames(t, '', 'TR')
      expect(h).not.toMatch(/Batman/)
    }
  })
  it('keeps the Turkish city otherwise', () => {
    for (const t of ["Batman'da sağanak yağış hayatı felç etti", 'Batman ilinde okullar tatil edildi', 'Heavy snow closes roads in Batman, Turkey']) {
      const [h] = withoutNonPlaceNames(t, '', 'TR')
      expect(h).toMatch(/Batman/)
    }
  })
})
