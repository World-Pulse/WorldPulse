/**
 * Korean headlines write the United States as the one character 美 and Los Angeles as Latin "LA" (Nov 29, 2026):
 * Segye's "美 LA 인근 해상서 규모 5.0 지진" was filed at Washington.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { inferGeo, NEWS_SOURCE_REGISTRY } = await import('../news-rss')
const segye = NEWS_SOURCE_REGISTRY.find(x => x.id === 'segye-kr')!
const pin = (t: string) => inferGeo(t, '', segye)

describe('Korean 美 and LA', () => {
  it('pins the earthquake near LA at Los Angeles', () => {
    expect(pin('美 LA 인근 해상서 규모 5.0 지진…착륙 항공기 재이륙 소동').locationName).toBe('Los Angeles')
    expect(pin('LA에서 열린 행사').locationName).toBe('Los Angeles')
  })
  it('reads 美 alone as the United States', () => {
    expect(pin('美·中 정상회담 개최').countryCode).toBe('US')
    expect(pin('美 국방부, 중국에 경고').countryCode).toBe('US')
  })
  it('leaves 美 inside a word and "LAN" alone', () => {
    expect(pin('대구 美術館 개관').locationName).toBe('Daegu')
    expect(pin('LAN 케이블 구입').locationName).toBeNull()
  })
})
