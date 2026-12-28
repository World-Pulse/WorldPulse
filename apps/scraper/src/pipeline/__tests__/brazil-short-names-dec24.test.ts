/**
 * Dec 24, 2026 live read: Estado de Minas's "Mulher morre após procedimento estético nos glúteos em clínica de BH"
 * sat at the Brazil pin; "BH" is Belo Horizonte.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { inferGeo } = await import('../../sources/news-rss')

const paper = { id: 'test-pt', name: 'Test', url: 'https://example.com/feed', category: 'world', countryCode: 'BR',
  language: 'pt', defaultLat: -15.79, defaultLng: -47.88, defaultLocation: 'Brasília', reliability: 0.8 } as never
const where = (t: string) => inferGeo(t, '', paper)

describe('Brazilian short names', () => {
  it('reads BH as Belo Horizonte', () => {
    expect(where('Mulher morre após procedimento estético nos glúteos em clínica de BH').locationName).toBe('Belo Horizonte')
  })
  it('reads Floripa and Sampa', () => {
    expect(where('Chuva forte alaga ruas de Floripa').locationName).toBe('Florianópolis')
    expect(where('Show lota estádio em Sampa').locationName).toBe('São Paulo')
  })
  it('leaves lowercase "bh" alone', () => {
    expect(where('Modelo bh de bateria vence prêmio').locationName).not.toBe('Belo Horizonte')
  })
})
