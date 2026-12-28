/**
 * Dec 24, 2026 live read (H-0124): a Malayalam story about an event in Asansol (West Bengal) was pinned at New Delhi,
 * the outlet's fallback, because the Malayalam table named only Kerala's places and a few countries.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { inferGeo } = await import('../../sources/news-rss')

const paper = { id: 'test-ml', name: 'Test', url: 'https://example.com/feed', category: 'world', countryCode: 'IN',
  language: 'ml', defaultLat: 28.61, defaultLng: 77.2, defaultLocation: 'New Delhi', reliability: 0.8 } as never
const where = (t: string) => inferGeo(t, '', paper)

describe('Malayalam places outside Kerala', () => {
  it('reads Asansol and Kolkata, not the outlet fallback', () => {
    expect(where('ആസൻസോളിൽ ഖനി അപകടം').locationName).toBe('Asansol')
    expect(where('കൊൽക്കത്തയിൽ പ്രതിഷേധം').locationName).toBe('Kolkata')
  })
  it('reads Bangladesh and Nepal', () => {
    expect(where('ബംഗ്ലാദേശിൽ തിരഞ്ഞെടുപ്പ്').countryCode).toBe('BD')
    expect(where('നേപ്പാളിൽ ഭൂചലനം').countryCode).toBe('NP')
  })
  it('still reads Kerala', () => {
    expect(where('തിരുവനന്തപുരത്ത് മഴ').locationName).toMatch(/Thiruvananthapuram/)
  })
})
