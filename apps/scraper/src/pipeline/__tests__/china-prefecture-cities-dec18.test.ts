import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'), set: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { cjkPlaces, CJK_PLACE_NAMES } = await import('../cjk-places')
const { placeFromText } = await import('../geo')

describe('prefecture cities of China, Dec 18, 2026', () => {
  it('reads the city in a "city county:" headline', () => {
    expect(cjkPlaces('玉溪：下足绣花功夫')).toEqual(['Yuxi'])
    expect(cjkPlaces('荆州沙市区举办冬季招聘会')).toEqual(['Jingzhou'])
    expect(cjkPlaces('攀枝花与自贡签约')).toEqual(['Panzhihua', 'Zigong'])
  })
  it('leaves the North Sea, Yellowstone, sunshine and Texas alone', () => {
    expect(cjkPlaces('北海油田产量上升')).toEqual([])
    expect(cjkPlaces('黄石公园发生地震')).toEqual([])
    expect(cjkPlaces('日照时间延长')).toEqual([])
    expect(cjkPlaces('德州扑克比赛')).toEqual([])
  })
  it('only lists cities the gazetteer pins in China', () => {
    for (const n of ['Yuxi', 'Baoshan', 'Chuxiong', 'Wuzhou', 'Qinzhou', 'Hechi', 'Shangrao', 'Xinyu', 'Jingzhou', 'Shiyan',
      'Xiaogan', 'Jingmen', 'Tongren', 'Liupanshui', 'Jining', 'Taian', 'Liaocheng', 'Heze', 'Anyang', 'Deyang', 'Luzhou',
      'Leshan', 'Nanchong', 'Suining', 'Zigong', 'Panzhihua', 'Cangzhou', 'Langfang', 'Hengshui', 'Chengde']) {
      expect(CJK_PLACE_NAMES).toContain(n)
      expect(placeFromText(n).countryCode, n).toBe('CN')
    }
  })
})
