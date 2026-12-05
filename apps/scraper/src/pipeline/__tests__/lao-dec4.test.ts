/**
 * Lao (Dec 4, 2026): Lao Economic Daily, the list's first feed in Lao (its 76th language) and Laos's second outlet,
 * and the Lao place names that place its stories. Headlines from its feed that day.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { withLocalNames, LOCAL_NAMES } = await import('../local-names')
const { NEWS_SOURCE_REGISTRY, HOME_PIN_SOURCES, inferGeo } = await import('../../sources/news-rss')

const led = NEWS_SOURCE_REGISTRY.find(s => s.id === 'lao-economic-daily')!
const place = (headline: string) => inferGeo(headline, '', led).countryCode

describe('place names in Lao', () => {
  it('knows Lao', () => {
    expect(LOCAL_NAMES.lo?.length ?? 0).toBeGreaterThan(20)
  })

  it("places the day's headlines: Laos and its provinces, and the countries its foreign news names", () => {
    expect(place('WWF-Laos ຊົມເຊີຍ ສປປ ລາວ ທີ່ອະນຸມັດຍຸດທະສາດ ແລະ ແຜນປະຕິບັດງານແຫ່ງຊາດ ດ້ານຊີວະນາໆພັນ ປີ 2026–2030')).toBe('LA')
    expect(place('ທ່ານ ເຫຼັກໄຫຼ ສີວິໄລ ຢ້ຽມຢາມພະນັກງານທາງລົດໄຟຢູ່ ສະຖານີລົດໄຟນະຄອນຫຼວງວຽງຈັນ')).toBe('LA')
    expect(place('ເຊັນສັນຍາໂຄງການກໍ່ສ້າງ ທາງຫຼວງແຫ່ງຊາດເລກ 13 ໃຕ້ ຊ່ວງ ທ່າແຂກ – ເຊບັ້ງໄຟ ແຂວງຄຳມ່ວນ')).toBe('LA')
    expect(place('ເສດຖະກິດແຂວງຜົ້ງສາລີຈະຂະຫຍາຍຕົວ 5.95%')).toBe('LA')
    expect(place('ເອລນີໂຢ ຊ້ຳເຕີມວິກິດໄຟໄໝ້ປ່າອາເມຊອນ ປະເທດບຣາຊິນ ກວດພົບຈຸດຮ້ອນທີ່ສຸດໃນຮອບກວ່າ 20 ປີ')).toBe('BR')
    expect(place('ໄທ ກວດພົບສານແຄດມຽມ ແລະ ຊືນ ປົນເປື້ອນໃນປາທູ')).toBe('TH')
    expect(place('ອົດສະຕຣາລີ ປະເຊີນຄື້ນຄວາມຮ້ອນ ອຸນຫະພູມອາດສູງກວ່າ 40 ອົງສາ')).toBe('AU')
    expect(place('ຈີນ ສະເໜີອອກລະບຽບຄວບຄຸມຄວາມສຳພັນລະຫວ່າງມະນຸດກັບຫຸ່ນຍົນ')).toBe('CN')
  })

  it('reads none of the everyday words that hold a name', () => {
    // "ລາວ" alone is also "he" or "she", and sits in baklava: this one is Türkiye's
    expect(withLocalNames('ບັກລາວາ', 'lo')).not.toContain('Laos')
    expect(place('UNESCO ຂຶ້ນທະບຽນ “ບັກລາວາ” ເຂົ້າໜົມຫວານພື້ນເມືອງຂອງຕັວກກີ ແລະ ອາແຊັກໄບຊານ')).toBe('TR')
    // the Tai Dam people, not Thailand; the English language, not the UK
    expect(withLocalNames('ຊາວໄທດຳ ຈັດງານບຸນ', 'lo')).not.toContain('Thailand')
    expect(withLocalNames('ຮຽນພາສາອັງກິດ ຟຣີ', 'lo')).not.toContain('United Kingdom')
    // a name going on into the next letter's vowel or tone mark is another word
    expect(withLocalNames('ຈີນີ', 'lo')).not.toContain('China')
  })
})

describe('Lao Economic Daily', () => {
  it('is read once, in Lao, from its own feed, without a home pin', () => {
    expect(led).toMatchObject({ countryCode: 'LA', language: 'lo', biasLabel: 'center', reliability: 0.6 })
    expect(led.feedUrl).toBe('https://laoedaily.com.la/feed/')
    expect(NEWS_SOURCE_REGISTRY.filter(s => s.feedUrl.includes('laoedaily.com.la'))).toHaveLength(1)
    expect(HOME_PIN_SOURCES.has('lao-economic-daily')).toBe(false)
  })

  it("leaves Laopost out: half its feed's items have no headline", () => {
    expect(NEWS_SOURCE_REGISTRY.filter(s => s.feedUrl.includes('laopost.com'))).toHaveLength(0)
  })
})
