import { describe, it, expect } from 'vitest'
import { placeFromText } from '../geo'
import { withLocalNames } from '../local-names'

const cc = (t: string, lang: string) => placeFromText(withLocalNames(t, lang)).countryCode ?? null

describe('Bulgarian and Macedonian country names (Dec 3, 2026)', () => {
  it('pins Bulgarian stories by the country they are about', () => {
    expect(cc('Непал обяви за загинали хиляди души, изчезнали след опустошителните наводнения през август', 'bg')).toBe('NP')
    expect(cc('Наводнения в Индия и Бангладеш', 'bg')).not.toBeNull()
    expect(cc('Президентът на Еквадор се срещна с колегата си', 'bg')).toBe('EC')
    expect(cc('Полша предупреди за руски дронове', 'bg')).toBe('PL')
  })
  it('pins Macedonian stories too', () => {
    expect(cc('Земјотрес во Непал однесе илјадници животи', 'mk')).toBe('NP')
    expect(cc('Самит во Полска за безбедноста', 'mk')).toBe('PL')
  })
})
