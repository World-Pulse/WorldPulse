/**
 * Second sweep (Dec 4, 2026): 71 outlets, so the site's count stays over 1,500 once the feeds no longer listed stop
 * counting (Devon, Dec 4: "Yes"; after the first sweep 1,433 feeds and sources were read, with 118 removed feeds still
 * counted). Canada's North and West Coast; English national outlets for Ghana, Kenya, Malawi, Mozambique, Sudan, Iraq,
 * Myanmar, Malaysia, Rwanda and Zambia, pinned at home as their others are; the Sahel, North Africa, the Gulf and Iraq in
 * French and Arabic; Latin America; Bangladesh, Pakistan, Indonesia and China; and second editions of China Digital Times
 * and Meduza. Every feed answered the reader's own request with fresh items, robots.txt allows it, the site reserves no
 * text and data mining, and its terms (where it has any, read in its own language) bar no robots, scraping, automated
 * access, data mining, AI training, or storing or accessing its content by digital means.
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

const ADDED: Record<string, [string, string][]> = {
  en: [['the-tyee', 'CA'], ['nunatsiaq-news', 'CA'], ['ctv-news', 'CA'], ['daily-guide-gh', 'GH'], ['citi-newsroom', 'GH'],
       ['people-daily-ke', 'KE'], ['kna-ke', 'KE'], ['times-mw', 'MW'], ['mbc-mw', 'MW'], ['aim-mz', 'MZ'], ['ayin', 'SD'],
       ['iraqi-news', 'IQ'], ['964media', 'IQ'], ['enterprise-eg', 'EG'], ['gnlm', 'MM'], ['bernama', 'MY'], ['the-vibes', 'MY'],
       ['92-news', 'PK'], ['hum-news', 'PK'], ['minute-mirror', 'PK'], ['bol-news', 'PK'], ['new-times-rw', 'RW'],
       ['lusaka-times', 'ZM']],
  fr: [['bamada', 'ML'], ['air-info-agadez', 'NE'], ['studio-kalangou', 'NE'], ['kivu-morning-post', 'CD'], ['habari-rdc', 'CD'],
       ['7info-ci', 'CI'], ['tsa-algerie', 'DZ'], ['le-soir-dz', 'DZ'], ['africaguinee', 'GN'], ['guinee360', 'GN'],
       ['la-presse-tn', 'TN']],
  ar: [['aden-alghad', 'YE'], ['al-ayyam-ye', 'YE'], ['baghdad-today', 'IQ'], ['almada-iq', 'IQ'], ['el-khabar', 'DZ'],
       ['ennahar', 'DZ'], ['al-watan-sa', 'SA'], ['al-yaum', 'SA'], ['youm7', 'EG'], ['el-balad', 'EG'], ['mosaique-fm', 'TN'],
       ['nawaat', 'TN']],
  es: [['correo-pe', 'PE'], ['wayka', 'PE'], ['expreso-pe', 'PE'], ['el-nacional-ve', 'VE'], ['cronica-uno', 'VE'],
       ['el-estimulo', 'VE'], ['banca-y-negocios', 'VE'], ['el-cronista', 'AR'], ['el-litoral', 'AR'], ['rosario3', 'AR'],
       ['la-capital-ar', 'AR'], ['rio-negro-ar', 'AR'], ['diario-de-yucatan', 'MX'], ['agencia-ocote', 'GT']],
  pt: [['expansao-ao', 'AO'], ['revista-forum', 'BR']],
  ms: [['harian-metro', 'MY']],
  bn: [['ajker-patrika', 'BD'], ['bhorer-kagoj', 'BD']],
  id: [['tirto', 'ID'], ['the-conversation-id', 'ID']],
  zh: [['ithome', 'CN'], ['cdt-chinese', 'CN']],
  ru: [['meduza-ru', 'RU'], ['avesta-tj', 'TJ']],
}

const PINNED = ['daily-guide-gh', 'citi-newsroom', 'people-daily-ke', 'kna-ke', 'times-mw', 'mbc-mw', 'aim-mz', 'ayin',
  'iraqi-news', '964media', 'gnlm', 'bernama', 'the-vibes', 'new-times-rw', 'lusaka-times']

describe('second sweep (Dec 4, 2026)', () => {
  const byId = new Map(NEWS_SOURCE_REGISTRY.map(s => [s.id, s]))

  it('reads each in its language and country, from a feed of its own', () => {
    for (const [language, rows] of Object.entries(ADDED)) {
      for (const [id, country] of rows) {
        const source = byId.get(id)
        expect(source, id).toBeDefined()
        expect(source!.language, id).toBe(language)
        expect(source!.countryCode, id).toBe(country)
        expect(source!.feedUrl, id).toMatch(/^https:\/\//)
        expect(NEWS_SOURCE_REGISTRY.filter(s => s.feedUrl === source!.feedUrl), id).toHaveLength(1)
        expect(source!.parked, id).toBeUndefined()
        expect(REMOVED_FEED_IDS, id).not.toContain(id)
      }
    }
    expect(Object.values(ADDED).flat()).toHaveLength(71)
    expect(new Set(NEWS_SOURCE_REGISTRY.map(s => s.id)).size).toBe(NEWS_SOURCE_REGISTRY.length)
  })

  it('pins the English national outlets at home, as their countries\' others are, and nothing else in the sweep', () => {
    for (const id of PINNED) expect(HOME_PIN_SOURCES.has(id), id).toBe(true)
    const pinned = new Set(PINNED)
    for (const [id] of Object.values(ADDED).flat()) if (!pinned.has(id)) expect(HOME_PIN_SOURCES.has(id), id).toBe(false)
  })

  it('labels the state outlets as state media at 0.50 to 0.55, Nhân Dân with them', () => {
    for (const id of ['kna-ke', 'mbc-mw', 'aim-mz', 'gnlm', 'bernama', 'la-presse-tn', 'nhan-dan']) {
      expect(byId.get(id)!.biasLabel, id).toBe('state-media')
      expect(byId.get(id)!.reliability, id).toBeGreaterThanOrEqual(0.5)
      expect(byId.get(id)!.reliability, id).toBeLessThanOrEqual(0.55)
    }
  })

  it('labels a second edition as its first', () => {
    for (const [second, first] of [['cdt-chinese', 'china-digital-times'], ['meduza-ru', 'meduza-en']]) {
      expect(byId.get(second)!.biasLabel, second).toBe(byId.get(first)!.biasLabel)
      expect(byId.get(second)!.reliability, second).toBe(byId.get(first)!.reliability)
      expect(byId.get(second)!.countryCode, second).toBe(byId.get(first)!.countryCode)
    }
  })

  it('leaves out the outlets whose terms bar automated reading, scraping or storing, aggregators, and those the reader cannot reach', () => {
    // Terms: Le Devoir (no automatic or robotic device), La Presse (no bots), The Narwhal (no robots, scraping or AI), APTN
    // (no automated data collection), YEN (no automated access), Malawi24 (no scraping or AI training; this morning too),
    // Channel i, Amar Desh, Exame, iNews, Novaya Gazeta Europe and Nehanda Radio (no automated means, bots or scraping), La
    // República (Peru; storing or accessing by digital means needs permission), Radio-Canada (its RSS feeds for personal use
    // only). Aggregators: Club of Mozambique (as before), Maliweb. Answered the reader 403 or empty: iPolitics, the
    // Winnipeg Free Press, Tuko, Clarín, TN, g1, Poder360, Veja, El Economista, Zaobao, Actu Cameroun, Khaama Press. Home
    // pages that turn readers away, so their terms can't be read: Connectionivoirienne, Enab Baladi, Soy502, Toumaï Web.
    for (const host of ['ledevoir.com', 'lapresse.ca', 'thenarwhal.ca', 'aptnnews.ca', 'yen.com.gh', 'malawi24.com',
      'channelionline.com', 'dailyamardesh.com', 'exame.com', 'inews.id', 'novayagazeta.eu', 'nehandaradio.com', 'larepublica.pe',
      'radio-canada.ca', 'clubofmozambique.com', 'maliweb.net', 'ipolitics.ca', 'winnipegfreepress.com', 'tuko.co.ke',
      'clarin.com', 'tn.com.ar', 'g1.globo.com', 'poder360.com.br', 'veja.abril.com.br', 'eleconomista.com.mx', 'zaobao.com.sg',
      'actucameroun.com', 'khaama.com', 'connectionivoirienne.net', 'enabbaladi.net', 'soy502.com', 'toumaiwebmedias.com']) {
      expect(NEWS_SOURCE_REGISTRY.some(s => s.feedUrl.includes(host)), host).toBe(false)
    }
  })
})
