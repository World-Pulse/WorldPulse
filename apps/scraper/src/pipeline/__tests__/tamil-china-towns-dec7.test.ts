import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'), set: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { indicPlaces, INDIC_PLACE_NAMES } = await import('../indic-places')
const { cjkPlaces, CJK_PLACE_NAMES } = await import('../cjk-places')
const { placesInText } = await import('../geo')

describe('Tamil Nadu towns and Chinese cities, Dec 7, 2026', () => {
  it('reads Tamil towns, with their case endings', () => {
    expect(indicPlaces('திருச்சியில் கனமழை')).toEqual(['Tiruchirappalli'])
    expect(indicPlaces('திருநெல்வேலி மாவட்டத்தில் விபத்து')).toEqual(['Tirunelveli'])
    expect(indicPlaces('திருப்பரங்குன்றம் கோயிலில் பிரதமர் தரிசனம்')).toEqual(['Madurai'])
  })
  it('reads Chinese cities', () => {
    expect(cjkPlaces('萍乡一烟花厂发生爆炸')).toEqual(['Pingxiang'])
    expect(cjkPlaces('无锡与佛山')).toEqual(['Wuxi', 'Foshan'])
  })
  it('only lists places the gazetteer knows', () => {
    const names = [...INDIC_PLACE_NAMES, ...CJK_PLACE_NAMES]
    for (const n of ['Tiruchirappalli', 'Tirunelveli', 'Thanjavur', 'Vellore', 'Tiruppur', 'Tuticorin', 'Nagercoil',
      'Dindigul', 'Kanchipuram', 'Cuddalore', 'Tiruvannamalai', 'Pingxiang', 'Wuxi', 'Foshan', 'Dongguan', 'Zhuhai',
      'Tangshan', 'Yantai', 'Luoyang', 'Xuzhou', 'Changzhou', 'Quanzhou', 'Huizhou']) {
      expect(names).toContain(n)
      expect(placesInText(n).length, n).toBeGreaterThan(0)
    }
  })
})
