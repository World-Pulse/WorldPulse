/**
 * A games' host city is not the story's place. Dec 12, 2026: Antara's "Janice Tjen Ungkap Target ke Olimpiade" sat at Los Angeles.
 */
import { describe, it, expect } from 'vitest'
import { placeFromText, withoutNonPlaceNames } from '../geo'

const read = (head: string, body = '', home = 'ID') => {
  const [h, b] = withoutNonPlaceNames(head, body, home)
  return placeFromText(`${h} ${b}`)
}

describe('games host city', () => {
  it('does not pin a story at the city named in the games\' title', () => {
    expect(read('Janice Tjen Ungkap Target', 'Target mengirim wakil ke Olimpiade Los Angeles 2028 lewat tenis di Jakarta')?.name).not.toBe('Los Angeles')
    expect(read('Swimmers prepare for Paris 2024 Olympics', 'training in Sydney', 'AU')?.name).not.toBe('Paris')
  })
  it('keeps a story that is in the city', () => {
    expect(read('Wildfire near Los Angeles forces evacuations', '', 'US')?.name).toBe('Los Angeles')
  })
})
