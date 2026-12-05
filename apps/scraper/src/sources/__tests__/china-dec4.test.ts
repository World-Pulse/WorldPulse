/**
 * China, Dec 4, 2026 (Devon, 1:13 PM: "China - add all 5, is that really all we can get from China? Somthing isn't
 * adding up"): the five asked for, two more China News Service desks, mainland business and technology newsrooms,
 * Caixin Global and Shanghai Daily from their news sitemaps, and the Tibetan, Uyghur and rights outlets that cover
 * China from abroad, coded CN as China Digital Times is. Tibetan is the list's 77th language.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { NEWS_SOURCE_REGISTRY, HOME_PIN_SOURCES, REMOVED_FEED_IDS, inferGeo } = await import('../news-rss')
const { withLocalNames, LOCAL_NAMES } = await import('../../pipeline/local-names')

const src = (id: string) => NEWS_SOURCE_REGISTRY.find(s => s.id === id)

const ASKED = ['bjnews', 'cns-world', 'cns-top', 'cns-education', 'cns-gba']
const ADDED = [...ASKED, 'cns-culture', 'cns-overseas', 'jiemian', 'eeo-cn', 'caixin-global-news', 'shine-cn', 'leiphone',
  'ifanr', 'qbitai', 'tmtpost', 'phayul', 'tibetan-review', 'tibet-times', 'cta-tibet', 'ict-tibet', 'nchrd',
  'bitter-winter', 'uyghur-times']
const STATE = ['bjnews', 'cns-world', 'cns-top', 'cns-education', 'cns-gba', 'cns-culture', 'cns-overseas', 'jiemian',
  'shine-cn']

describe("China's round (Dec 4, 2026)", () => {
  it('reads each of the 23 once, coded China, from an https address, without a home pin', () => {
    expect(ADDED).toHaveLength(23)
    for (const id of ADDED) {
      const s = src(id)
      expect(s, id).toBeDefined()
      expect(s!.countryCode, id).toBe('CN')
      expect(new URL(s!.feedUrl).protocol, id).toBe('https:')
      expect(['zh', 'en', 'bo'], id).toContain(s!.language)
      expect(NEWS_SOURCE_REGISTRY.filter(x => x.feedUrl === s!.feedUrl), id).toHaveLength(1)
      expect(NEWS_SOURCE_REGISTRY.filter(x => x.id === id), id).toHaveLength(1)
      expect(HOME_PIN_SOURCES.has(id), id).toBe(false)
      expect(REMOVED_FEED_IDS, id).not.toContain(id)
    }
  })

  it('labels the state-owned outlets state media, at 0.50 to 0.55, and no other', () => {
    for (const id of ADDED) {
      const s = src(id)!
      if (STATE.includes(id)) {
        expect(s.biasLabel, id).toBe('state-media')
        expect(s.reliability, id).toBeGreaterThanOrEqual(0.5)
        expect(s.reliability, id).toBeLessThanOrEqual(0.55)
      } else {
        expect(s.biasLabel, id).not.toBe('state-media')
      }
    }
  })

  it('reads Caixin Global and Shanghai Daily from their news sitemaps, as neither has a feed', () => {
    expect(src('caixin-global-news')!.feedUrl).toBe('https://www.caixinglobal.com/sitemap_news.xml')
    expect(src('shine-cn')!.feedUrl).toBe('https://www.shine.cn/sitemap-news.xml')
  })

  it('leaves out the outlets whose terms or answers keep them out', () => {
    // Eastmoney, left out for barring links, came in on Dec 5 (Devon: "Let them in"; china-dec5.test.ts)
    for (const host of ['36kr.com', 'geekpark.net', 'sspai.com', 'rfa.org', 'cnbeta.com', 'solidot.org',
      'cgtn.com/subscribe/rss/section/china.xml', 'sohu.com', 'people.com.cn', 'thepaper.cn']) {
      expect(NEWS_SOURCE_REGISTRY.filter(s => s.feedUrl.includes(host)), host).toHaveLength(0)
    }
  })
})

describe('Tibetan place names (Tibet Times, the first Tibetan feed)', () => {
  const tt = src('tibet-times')!
  const place = (h: string) => inferGeo(h, '', tt)

  it('knows Tibetan', () => {
    expect(LOCAL_NAMES.bo?.length ?? 0).toBeGreaterThan(20)
  })

  it("places the day's headlines", () => {
    expect(place('བོད་ཆབ་མདོ་མཛོ་སྒང་རྫོང་དུ་རྒྱ་གཞུང་གིས་བོད་མི་གཉིས་འཛིན་བཟུང་བྱས་འདུག').countryCode).toBe('CN')
    expect(place('༸གོང་ས་མཆོག་རྒྱ་གར་གྱི་རྒྱལ་ས་ལྡི་ལི་རུ་ཞབས་སོར་བདེ་བར་འཁོད།')).toMatchObject({ countryCode: 'IN', locationName: 'Delhi' })
    expect(place('སྲིད་སྐྱོང་མཆོག་གིས་ཁ་ན་ཌའི་ཁུལ་དུ་འཚམས་གཟིགས་གནང་།').countryCode).toBe('CA')
    // a particle joined to the name's last syllable: "ལྷ་སར", to Lhasa
    expect(place('ལྷ་སར་རྒྱ་ནག་གི་དམག་མི་མང་པོ་འབྱོར།')).toMatchObject({ countryCode: 'CN', locationName: 'Lhasa' })
  })

  it('reads a name only as whole syllables', () => {
    // "རྒྱ་མཚོ", ocean, is no China; the Chinese government, "རྒྱ་གཞུང", names no place
    expect(withLocalNames('རྒྱ་མཚོ་ཆེན་པོ', 'bo')).not.toContain('China')
    expect(withLocalNames('རྒྱ་གཞུང་གིས', 'bo')).not.toContain('China')
  })

  it("places the exile outlets' English stories: Dharamsala and McLeod Ganj in India, Shigatse in Tibet", () => {
    const ph = src('phayul')!
    expect(inferGeo('Tibetans in Dharamsala mark Human Rights Day', '', ph).countryCode).toBe('IN')
    expect(inferGeo('Exile parliament meets in McLeod Ganj', '', ph).countryCode).toBe('IN')
    expect(inferGeo('China detains monks in Shigatse', '', ph)).toMatchObject({ countryCode: 'CN', locationName: 'Shigatse' })
  })
})
