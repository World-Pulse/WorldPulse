/**
 * Dec 25, 2026 map sweep: a Nepali story about Pyuthan (a district, pinned at Kathmandu) and a Russian one about
 * Noginsk (no pin) are read at their own towns.
 */
import { describe, it, expect } from 'vitest'
import { withLocalNames } from '../local-names'
import { findGazetteerPlace } from '../geo'

describe('Pyuthan and Noginsk', () => {
  it('reads Pyuthan in Nepali', () => {
    const t = withLocalNames('रास्वपा प्रवेश गरेपछि प्युठानका सभापति र उपसभापति', 'ne')
    expect(findGazetteerPlace(t)?.place).toBe('pyuthan')
  })
  it('reads Noginsk in Russian', () => {
    const t = withLocalNames('Росреестр готов поддержать переименование Ногинска в Богородск', 'ru')
    expect(findGazetteerPlace(t)?.coords.country).toBe('RU')
    expect(findGazetteerPlace(t)?.place).toBe('noginsk')
  })
})
