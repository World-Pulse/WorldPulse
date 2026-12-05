/**
 * The Dec 4, 2026 sourcing round (Devon, 3:47 PM: "Proceed - go ahead ... China's last few: What's on Weibo, China
 * Media Project, China Change, and two more China News Service desks (sports and commentary) ... Keep sourcing China,
 * France, Iran, Colombia and Canada"): 36 feeds, each read with the reader's own request, its terms read in its own
 * language, robots.txt and TDM checked. Iran International is read from its own feed, which it now publishes.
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

const src = (id: string) => NEWS_SOURCE_REGISTRY.find(s => s.id === id)

const ADDED: Record<string, string[]> = {
  CN: ['cns-sports', 'cns-dxw', 'world-of-chinese'],
  FR: ['elysee', 'cnews', 'sud-radio', 'streetpress', 'mediacites', 'arret-sur-images', 'les-jours', 'contexte', 'blast'],
  IR: ['hrana-en', 'iranwire-fa', 'ihrngo', 'khrn', 'euronews-fa'],
  CO: ['las2orillas', 'kienyke', 'radio-nacional-co', 'la-nacion-co', 'mutante'],
  CA: ['policy-options', 'ricochet', 'pm-canada', 'cabin-radio', 'yukon-news', 'yellowknifer', 'victoria-news',
    'red-deer-advocate', 'kelowna-capital-news', 'sootoday', 'baytoday', 'onfr', 'the-hub'],
}
// Western Standard came out on Dec 5: the server gets a bot check instead of its feed (china-dec5.test.ts)
const ALL = Object.values(ADDED).flat()
const STATE = ['cns-sports', 'cns-dxw', 'world-of-chinese', 'radio-nacional-co']

describe('the Dec 4 round: China, France, Iran, Colombia, Canada', () => {
  it('reads each of the 36 once (35 since Western Standard came out), coded by country, from an https address, without a home pin', () => {
    expect(ALL).toHaveLength(35)
    for (const [cc, ids] of Object.entries(ADDED)) {
      for (const id of ids) {
        const s = src(id)
        expect(s, id).toBeDefined()
        expect(s!.countryCode, id).toBe(cc)
        expect(new URL(s!.feedUrl).protocol, id).toBe('https:')
        expect(['zh', 'en', 'fr', 'fa', 'es'], id).toContain(s!.language)
        expect(NEWS_SOURCE_REGISTRY.filter(x => x.feedUrl === s!.feedUrl), id).toHaveLength(1)
        expect(NEWS_SOURCE_REGISTRY.filter(x => x.id === id), id).toHaveLength(1)
        expect(HOME_PIN_SOURCES.has(id), id).toBe(false)
        expect(REMOVED_FEED_IDS, id).not.toContain(id)
      }
    }
  })

  it('labels the state-owned outlets state media, at 0.50 to 0.55, and no other', () => {
    for (const id of ALL) {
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

  it('gives the Persian editions their English editions\' labels', () => {
    for (const [fa, en] of [['iranwire-fa', 'iranwire-en'], ['euronews-fa', 'euronews']]) {
      expect(src(fa)!.biasLabel, fa).toBe(src(en)!.biasLabel)
      expect(src(fa)!.reliability, fa).toBe(src(en)!.reliability)
    }
  })

  it('reads Blast from its news sitemap (no feed), and Iran International from the feed it now publishes', () => {
    expect(src('blast')!.feedUrl).toBe('https://api.blast-info.fr/sitemap_news.xml')
    expect(src('iran-international')!.feedUrl).toBe('https://www.iranintl.com/feed/')
  })

  it('leaves out the outlets whose terms, robots.txt, TDM reservation or answers keep them out, and the slow ones', () => {
    for (const host of [
      // terms
      'europe1.fr', 'lejdd.fr', 'thelocal.fr', 'connexionfrance.com', 'lemediatv.fr', 'francopresse.ca', 'lactualite.com',
      'acadienouvelle.com', 'lesoleil.com', 'halifaxexaminer.ca', 'thelogic.co', 'breachmedia.ca', 'indiginews.com',
      'verdadabierta.com', 'minuto30.com', 'cambiocolombia.com', 'elfrente.com.co', 'semana.com', 'colombiaone.com',
      'laopinion.co', 'lapatria.com', 'elnuevodia.com.co', 'publimetro.co', 'pekingnology.com',
      // TDM reserved, robots.txt, 403
      'latribune.fr', 'leprogres.fr', 'ledauphine.com', 'midilibre.fr', 'laprovence.com', 'actu.fr', 'lopinion.fr',
      'ouest-france.fr', 'radiofarda.com', 'basta.media', 'rue89strasbourg.com', 'valeursactuelles.com', 'mediapart.fr',
      'lavoixdunord.fr', 'caracol.com.co', 'citynews.ca', 'nationalpost.com', 'ipolitics.ca', 'journaldemontreal.com',
      // slow, or read before and taken out
      'whatsonweibo.com', 'chinamediaproject.org', 'chinachange.org', 'iranhumanrights.org', 'colombiareports.com',
    ]) {
      expect(NEWS_SOURCE_REGISTRY.filter(s => s.feedUrl.includes(host)), host).toHaveLength(0)
    }
  })

  it('places the Canadian local outlets\' stories at home', () => {
    expect(inferGeo('Sault Ste. Marie council approves new transit plan', '', src('sootoday')!))
      .toMatchObject({ countryCode: 'CA', locationName: 'Sault Ste. Marie' })
    expect(inferGeo('Yellowknife fire crews respond to blaze', '', src('cabin-radio')!).countryCode).toBe('CA')
    expect(inferGeo('Whitehorse mayor calls for housing help', '', src('yukon-news')!).countryCode).toBe('CA')
    expect(inferGeo('Kelowna council debates budget', '', src('kelowna-capital-news')!).countryCode).toBe('CA')
  })
})
