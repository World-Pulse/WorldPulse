import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'), set: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { withLocalNames } = await import('../local-names')
const { placesInText } = await import('../geo')

const places = (text: string, lang: string) => placesInText(withLocalNames(text, lang), 8).join('|')

// Dec 21, 2026 live read: Veto's "Kataib Hezbollah mourns 4 fighters killed in Dhi Qar attack" sat at Tel Aviv.
describe('Iraqi governorates in Arabic', () => {
  it('names the governorate', () => {
    expect(places('كتائب حزب الله تنعى 4 من مقاتليها قتلوا في هجوم بذي قار', 'ar')).toMatch(/Dhi Qar/)
    expect(places('انفجار في محافظة ميسان', 'ar')).toMatch(/Maysan/)
    expect(places('عمليات عسكرية في الأنبار وديالى', 'ar')).toMatch(/Anbar.*Diyala|Diyala.*Anbar/)
    expect(places('اجتماع في محافظة واسط', 'ar')).toMatch(/Wasit/)
    expect(places('اجتماع في محافظة المثنى', 'ar')).toMatch(/Muthanna/)
  })
  it('leaves ordinary words alone', () => {
    expect(places('وسيط في المفاوضات', 'ar')).toBe('')
  })
})
