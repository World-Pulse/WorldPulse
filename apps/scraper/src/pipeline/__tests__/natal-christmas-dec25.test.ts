/**
 * Dec 25, 2026 live read: Metrópoles' "Campinas chega a 38,2 °C e tem Natal mais quente desde 2010" and "Filha do cantor Rick
 * lamenta primeiro Natal sem a presença do sertanejo" were pinned at Natal, Rio Grande do Norte; "Natal" is Christmas.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { inferGeo } = await import('../../sources/news-rss')

const paper = { id: 'test-pt', name: 'Test', url: 'https://example.com/feed', category: 'world', countryCode: 'BR',
  language: 'pt', defaultLat: -15.79, defaultLng: -47.88, defaultLocation: 'Brasília', reliability: 0.8 } as never
const where = (t: string) => inferGeo(t, '', paper)

describe('Portuguese "Natal" is Christmas', () => {
  it('does not pin the holiday at the city', () => {
    expect(where('Filha do cantor Rick lamenta primeiro Natal sem a presença do sertanejo').locationName).not.toBe('Natal')
    expect(where('Campinas chega a 38,2 °C e tem Natal mais quente desde 2010').locationName).toBe('Campinas')
    expect(where('Ceia de Natal fica mais cara neste ano').locationName).not.toBe('Natal')
  })
  it('keeps the city when the text says it is one', () => {
    expect(where('Chuva forte alaga ruas em Natal').locationName).toBe('Natal')
    expect(where('Prefeitura de Natal (RN) anuncia obras').locationName).toBe('Natal')
  })
})
