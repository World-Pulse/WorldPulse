/**
 * Sweep (Dec 4, 2026; Devon, 7:40 AM: "Let's prepare for another round of sweeps today", and "Yes" to the site's source
 * count counting only the feeds still read, with feeds added first so it stays over 1,500). The 8 feeds from the
 * morning's round that the server can't read come out and are remembered as removed; 42 outlets come in, with two
 * languages new to the reader (Igbo and Fulfulde, from Voice of Nigeria's language services). Every feed answered the reader's own request with fresh
 * items, robots.txt allows it, the site reserves no text and data mining, and its terms (where it has any, read in its
 * own language) bar no robots, scraping, automated access, data mining, AI training, or storing or accessing its content
 * by digital means.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { NEWS_SOURCE_REGISTRY, HOME_PIN_SOURCES, REMOVED_FEED_IDS } = await import('../news-rss')

// Turned the server away (403): TelQuel, Hespress (French and Arabic), the Jakarta Post, News.az, RADII. Answered the
// reader empty: The Reporter (Ethiopia). Gone (404, its address now sends readers to a betting site): Foroyaa.
const REMOVED = ['telquel-ma', 'hespress-fr', 'hespress-ar', 'jakarta-post', 'news-az', 'radii-cn', 'the-reporter-et', 'foroyaa-gm']

const ADDED: Record<string, [string, string][]> = {
  en: [['nan-ng', 'NG'], ['channels-tv', 'NG'], ['arise-tv', 'NG'], ['tvc-news', 'NG'], ['pm-news-ng', 'NG'],
       ['the-whistler-ng', 'NG'], ['tribune-ng', 'NG'], ['nairametrics', 'NG'], ['app-pk', 'PK'], ['daily-times-pk', 'PK'],
       ['davao-today', 'PH'], ['bulatlat', 'PH'], ['nl-times', 'NL']],
  ig: [['von-igbo', 'NG']],
  ff: [['von-fulfulde', 'NG']],
  ur: [['daily-pakistan', 'PK']],
  id: [['antara-id', 'ID'], ['cnbc-indonesia', 'ID'], ['viva-id', 'ID'], ['media-indonesia', 'ID']],
  vi: [['vnexpress-vi', 'VN'], ['tien-phong', 'VN'], ['vtc-news', 'VN'], ['nhan-dan', 'VN']],
  kn: [['udayavani', 'IN']],
  fr: [['le360-ma', 'MA'], ['map-express', 'MA'], ['slate-fr', 'FR']],
  bg: [['clubz-bg', 'BG'], ['offnews-bg', 'BG']],
  // Omrop Fryslân's news feed is in Dutch (its radio and television are in West Frisian)
  nl: [['omroep-brabant', 'NL'], ['omroep-gelderland', 'NL'], ['omroep-west', 'NL'], ['rijnmond', 'NL'], ['l1-limburg', 'NL'],
       ['omrop-fryslan', 'NL'], ['ftm-nl', 'NL']],
  es: [['crhoy', 'CR'], ['listin-diario', 'DO'], ['informador-mx', 'MX'], ['el-heraldo-co', 'CO']],
  fa: [['radio-zamaneh', 'IR']],
}

describe('sweep (Dec 4, 2026)', () => {
  const byId = new Map(NEWS_SOURCE_REGISTRY.map(s => [s.id, s]))
  const feeds = (cc: string) => NEWS_SOURCE_REGISTRY.filter(s => s.countryCode === cc).length

  it('takes out the feeds the server cannot read and remembers them, so they leave the source count', () => {
    for (const id of REMOVED) {
      expect(byId.has(id), id).toBe(false)
      expect(HOME_PIN_SOURCES.has(id), id).toBe(false)
      expect(REMOVED_FEED_IDS, id).toContain(id)
    }
    expect(REMOVED_FEED_IDS.filter(id => byId.has(id))).toEqual([])
  })

  it('reads each new outlet in its language and country, from a feed of its own', () => {
    for (const [language, rows] of Object.entries(ADDED)) {
      for (const [id, country] of rows) {
        const source = byId.get(id)
        expect(source, id).toBeDefined()
        expect(source!.language, id).toBe(language)
        expect(source!.countryCode, id).toBe(country)
        expect(source!.feedUrl, id).toMatch(/^https:\/\//)
        expect(NEWS_SOURCE_REGISTRY.filter(s => s.feedUrl === source!.feedUrl), id).toHaveLength(1)
        expect(source!.parked, id).toBeUndefined()
        // big countries and regional outlets: no home pin
        expect(HOME_PIN_SOURCES.has(id), id).toBe(false)
      }
    }
    expect(Object.values(ADDED).flat()).toHaveLength(42)
    expect(new Set(NEWS_SOURCE_REGISTRY.map(s => s.id)).size).toBe(NEWS_SOURCE_REGISTRY.length)
  })

  it('reads two languages new to the reader, Igbo and Fulfulde, whose place names the place-finder knows', async () => {
    const { withLocalNames, LOCAL_NAMES } = await import('../../pipeline/local-names')
    for (const language of ['ig', 'ff']) {
      expect(NEWS_SOURCE_REGISTRY.some(s => s.language === language), language).toBe(true)
      expect(LOCAL_NAMES[language], language).toBeDefined()
    }
    // headlines from the two services' feeds, Dec 4: Nigeria with and without the Igbo marks, and in Fulfulde
    expect(withLocalNames('Naịjirịa Na UK Ebinyela Aka Na Nkwekọrịta Mmekọrịta Ahịa', 'ig')).toContain('Nigeria')
    expect(withLocalNames('Naijiria Na UK Ebinyela Aka', 'ig')).toContain('Nigeria')
    expect(withLocalNames('Ardiido Lesdi Naajeeriya wi jabrude kandude hoosaama kadima', 'ff')).toContain('Nigeria')
  })

  it('labels the state outlets as state media, below the others', () => {
    for (const id of ['von-igbo', 'von-fulfulde', 'nan-ng', 'app-pk', 'antara-id', 'map-express', 'tien-phong', 'vtc-news', 'nhan-dan']) {
      expect(byId.get(id)!.biasLabel, id).toBe('state-media')
      expect(byId.get(id)!.reliability, id).toBeLessThanOrEqual(0.55)
    }
    // VnExpress in Vietnamese is labelled like VnExpress International, Antara in Indonesian like Antara in English
    expect(byId.get('vnexpress-vi')!.biasLabel).toBe(byId.get('vnexpress-intl')!.biasLabel)
    expect(byId.get('antara-id')!.reliability).toBe(byId.get('antara-en')!.reliability)
  })

  it('keeps Indonesia at 5 feeds per 100 million people without the Jakarta Post, and Nigeria, Pakistan, the Philippines and Vietnam over it', () => {
    const people: Record<string, number> = { ID: 285.7, NG: 237.5, PK: 255.2, PH: 116.8, VN: 101.6 }
    for (const [cc, millions] of Object.entries(people)) expect(feeds(cc), cc).toBeGreaterThanOrEqual(Math.ceil(millions * 5 / 100))
  })

  it('leaves out the outlets whose terms bar automated reading, scraping or storing, and those the reader cannot reach', () => {
    // Terms: ThisDay (no robots or crawlers extracting data), Vikatan (no scraping), Sakshi (no automated systems), Prajavani
    // (no data scraping, AI training or automated extraction), Mathrubhumi (no AI training), Siasat (no data mining, robots or
    // scrapers), The Sun (no spidering, crawling or scraping), Pulzo (no spiders, robots or crawlers), NK News (no automated
    // systems or AI; left out in November too), Al-Masry Al-Youm (no automated extraction), El Nuevo Siglo, El Universal
    // (Cartagena) and Vanguardia (storing or accessing their content by digital means needs permission, as La República).
    // robots.txt closes the feed: Republika, Blueprint. The reader's request answered 403: Daily Post. Home pages that turn
    // readers away, so their terms can't be read: MindaNews, Dnevnik, Capital, RTL Nieuws, Nawa-i-Waqt. The Bhutanese posts
    // weekly (left out in November too), Addis Zeybe's items carry no dates, and Người Lao Động's site now opens Tuổi Trẻ.
    for (const host of ['thisdaylive.com', 'vikatan.com', 'sakshi.com', 'prajavani.net', 'mathrubhumi.com', 'siasat.com', 'thesun.ng',
      'pulzo.com', 'nknews.org', 'almasryalyoum.com', 'elnuevosiglo.com.co', 'eluniversal.com.co', 'vanguardia.com/',
      'republika.co.id', 'blueprint.ng', 'dailypost.ng', 'mindanews.com', 'dnevnik.bg', 'capital.bg', 'rtlnieuws.nl',
      'nawaiwaqt.com.pk', 'thebhutanese.bt', 'addiszeybe.com', 'nld.com.vn']) {
      expect(NEWS_SOURCE_REGISTRY.some(s => s.feedUrl.includes(host)), host).toBe(false)
    }
  })
})
