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

describe('Vietnamese provinces and towns, Dec 7, 2026', () => {
  it('reads them in Vietnamese and finds them in the gazetteer', () => {
    const cases: [string, string][] = [
      ['Cháy rừng ở Phú Quốc', 'Phu Quoc'], ['Mưa lớn tại Gia Lai', 'Gia Lai'], ['Lũ ở Đắk Lắk', 'Dak Lak'],
      ['Tai nạn ở Cà Mau', 'Ca Mau'], ['Sạt lở Hà Giang', 'Ha Giang'], ['Quy Nhơn đón khách', 'Quy Nhon'],
      ['Bến Tre hạn mặn', 'Ben Tre'], ['Du lịch Sa Pa', 'Sa Pa'],
    ]
    for (const [text, name] of cases) {
      const out = withLocalNames(text, 'vi')
      expect(out, text).toContain(name)
      expect(placesInText(name).length, name).toBeGreaterThan(0)
    }
  })
})
