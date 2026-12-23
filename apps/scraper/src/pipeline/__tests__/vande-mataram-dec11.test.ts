/** Dec 11, 2026: India's national song is not Lombok's Mataram (Nagaland Post, Kohima) */
import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'

const country = (text: string) => placeFromText(text).countryCode ?? null

describe("'Vande Mataram' is a song, not Mataram", () => {
  it('is not pinned in Indonesia', () => {
    expect(country("NSF peaceful protest against 'Vande Mataram'")).not.toBe('ID')
  })
  it('still finds the Indonesian city', () => {
    expect(country('Gempa guncang Mataram, Lombok')).toBe('ID')
  })
})
