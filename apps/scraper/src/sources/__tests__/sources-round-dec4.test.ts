/**
 * Sources round toward 1,500 (Dec 4, 2026; Devon, Dec 3, 11:58 PM: "Keep them, keep trying and source more ... let's go
 * through another round of adding sources at the same time, get to at least 1,500"). Second outlets for the places with
 * one, outlets beside the feeds that turn the reader away, outlets for the populous countries short of 5 feeds per 100
 * million people or just over it, and more home outlets for a few mid-sized countries with few. Every feed answered the
 * reader's own request with fresh items, robots.txt allows it, the site reserves no text and data mining, and its terms
 * (where it has any, read in its own language) bar no robots, scraping, automated access, data mining or AI training.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { NEWS_SOURCE_REGISTRY, HOME_PIN_SOURCES, inferGeo } = await import('../news-rss')

// The sweep later that day (sources-sweep-dec4.test.ts) took out the 8 the server couldn't read: RADII, the Jakarta Post,
// News.az, Foroyaa, The Reporter, TelQuel and Hespress in French and Arabic
const ADDED: Record<string, [string, string][]> = {
  en: [['the-bruneian', 'BN'], ['pacific-island-times', 'GU'], ['ecns-cn', 'CN'], ['pandaily-cn', 'CN'],
       ['daily-pioneer', 'IN'], ['free-press-journal', 'IN'], ['prothom-alo-en', 'BD'],
       ['the-island-lk', 'LK'], ['matangi-tonga', 'TO'], ['the-point-gm', 'GM'], ['citizen-digital-ke', 'KE'],
       ['kenyans-co-ke', 'KE'], ['ghanaian-times', 'GH'], ['daily-news-egypt', 'EG'],
       ['business-recorder', 'PK'], ['daily-tribune-ph', 'PH']],
  fr: [['radio1-pf', 'PF'], ['deskeco-cd', 'CD'], ['infos-cd', 'CD'], ['le-soleil-sn', 'SN'],
       ['senego-sn', 'SN'], ['lessentiel-lu', 'LU'], ['adiac-cg', 'CG']],
  ar: [['snrtnews-ma', 'MA'], ['barlamane-ma', 'MA'], ['almamlaka-jo', 'JO'], ['sabq-sa', 'SA'], ['okaz-sa', 'SA']],
  es: [['subrayado-uy', 'UY'], ['teledoce-uy', 'UY'], ['el-observador-uy', 'UY'], ['panama-america', 'PA'], ['critica-pa', 'PA'],
       ['perfil-ar', 'AR'], ['los-andes-ar', 'AR']],
  hi: [['patrika-hi', 'IN']],
  bn: [['banglanews24', 'BD']],
  sr: [['rtcg-me', 'ME'], ['pobjeda-me', 'ME']],
  el: [['politis-cy', 'CY']],
  pt: [['brasil-de-fato', 'BR']],
  ca: [['diari-andorra', 'AD'], ['bondia-ad', 'AD']],
  da: [['knr-gl', 'GL']],
  vi: [['thanh-nien', 'VN'], ['dan-tri', 'VN']],
  sk: [['pravda-sk', 'SK'], ['teraz-sk', 'SK']],
  mr: [['navarashtra', 'IN'], ['saam-tv', 'IN']],
}

const PINNED = ['the-bruneian', 'rtcg-me', 'pobjeda-me', 'lessentiel-lu', 'diari-andorra', 'bondia-ad', 'knr-gl', 'adiac-cg',
  'matangi-tonga', 'the-point-gm', 'citizen-digital-ke', 'kenyans-co-ke', 'ghanaian-times', 'daily-news-egypt']

describe('sources round toward 1,500 (Dec 4, 2026)', () => {
  const byId = new Map(NEWS_SOURCE_REGISTRY.map(s => [s.id, s]))
  const feeds = (cc: string) => NEWS_SOURCE_REGISTRY.filter(s => s.countryCode === cc).length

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
      }
    }
    expect(Object.values(ADDED).flat()).toHaveLength(50)
    expect(new Set(NEWS_SOURCE_REGISTRY.map(s => s.id)).size).toBe(NEWS_SOURCE_REGISTRY.length)
  })

  it('labels the state outlets as state media, below the others', () => {
    for (const id of ['ecns-cn', 'snrtnews-ma', 'le-soleil-sn', 'almamlaka-jo', 'ghanaian-times', 'thanh-nien', 'dan-tri']) {
      expect(byId.get(id)!.biasLabel, id).toBe('state-media')
      expect(byId.get(id)!.reliability, id).toBeLessThanOrEqual(0.55)
    }
  })

  it('pins the national outlets of small places and English national outlets at home, and no regional outlet', () => {
    for (const id of PINNED) expect(HOME_PIN_SOURCES.has(id), id).toBe(true)
    for (const id of ['pacific-island-times', 'ecns-cn', 'sabq-sa', 'perfil-ar', 'thanh-nien', 'business-recorder']) {
      expect(HOME_PIN_SOURCES.has(id), id).toBe(false)
    }
    expect(inferGeo('Cabinet approves the new budget', '', byId.get('the-point-gm')!).countryCode).toBe('GM')
  })

  it('gives Brunei and French Polynesia a second outlet', () => {
    expect(feeds('BN')).toBeGreaterThanOrEqual(2)
    expect(feeds('PF')).toBeGreaterThanOrEqual(2)
  })

  it('brings India, Indonesia, Bangladesh and DR Congo to 5 feeds per 100 million people (UN estimates for 2025)', () => {
    const people: Record<string, number> = { IN: 1463.9, ID: 285.7, BD: 175.7, CD: 112.8 }
    for (const [cc, millions] of Object.entries(people)) expect(feeds(cc), cc).toBeGreaterThanOrEqual(Math.ceil(millions * 5 / 100))
  })

  it('leaves out the outlets whose terms bar automated reading, scraping or storing, and those that turn the reader away', () => {
    // Terms: Cyprus Mail (no scraping; left out on Oct 20 too), Sega and 24 Chasa (no extracting content by technical means;
    // Nov 20 too), ThePrint (no data gathering or extraction tools), Beto.cd (no automated collection), Daily Express UG (no
    // automated requests), NOS (no bots collecting data unless NOS allows it), El Espectador and La República (storing or
    // accessing their content by digital means needs permission; La República since Oct 20), Rappler (automated access needs
    // consent), The Manila Times, Dunya News and HuffPost France (no scraping or crawling). Text and data mining reserved:
    // franceinfo, Le Parisien, TF1 Info. robots.txt closes the feed: L'Humanité. BFMTV's feed answers the reader 403.
    for (const host of ['cyprus-mail.com', 'segabg.com', '24chasa.bg', 'theprint.in', 'beto.cd', 'dailyexpress.co.ug', 'nos.nl',
      'elespectador.com', 'larepublica.co', 'rappler.com', 'manilatimes.net', 'dunyanews.tv', 'huffingtonpost.fr', 'francetvinfo.fr',
      'leparisien.fr', 'tf1info.fr', 'humanite.fr', 'bfmtv.com']) {
      expect(NEWS_SOURCE_REGISTRY.some(s => s.feedUrl.includes(host)), host).toBe(false)
    }
  })
})
