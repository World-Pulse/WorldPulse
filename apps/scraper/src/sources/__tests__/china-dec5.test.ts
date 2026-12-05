/**
 * The Dec 5, 2026 China sweep (Devon, 1:01 PM: "Yes, let's go through another sweep of China ... We need to find a
 * way to penetrate this country more"): about 120 more outlets and desks checked with the reader's own request, their
 * terms read in their own language, robots.txt, TDM reservations and machine-readable licences checked. Six pass.
 * Western Standard (Dec 4) comes out: the server gets a bot check instead of its feed.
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

const src = (id: string) => NEWS_SOURCE_REGISTRY.find(s => s.id === id)

// The second sweep that afternoon added Dao Insights
const ADDED = ['ichongqing', 'carnewschina', 'weiquanwang', 'cyzone', 'cns-life', 'zqrb', 'dao-insights']
const STATE = ['ichongqing', 'cns-life', 'zqrb']

describe('the Dec 5 China sweep', () => {
  it('reads each of the seven once, coded China, without a home pin', () => {
    for (const id of ADDED) {
      const s = src(id)
      expect(s, id).toBeDefined()
      expect(s!.countryCode, id).toBe('CN')
      expect(['zh', 'en'], id).toContain(s!.language)
      expect(NEWS_SOURCE_REGISTRY.filter(x => x.feedUrl === s!.feedUrl), id).toHaveLength(1)
      expect(NEWS_SOURCE_REGISTRY.filter(x => x.id === id), id).toHaveLength(1)
      expect(HOME_PIN_SOURCES.has(id), id).toBe(false)
      expect(REMOVED_FEED_IDS, id).not.toContain(id)
    }
  })

  it('labels the state-owned ones state media, at 0.50 to 0.55, and no other', () => {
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
    // A second China News Service desk gets the first's labels
    expect(src('cns-life')!.reliability).toBe(src('cns-china')!.reliability)
  })

  it('reads Cyzone where its feed now lives, and Securities Daily over http (its https answers nothing)', () => {
    expect(src('cyzone')!.feedUrl).toBe('https://special.cyzone.cn/rss/')
    expect(src('zqrb')!.feedUrl).toBe('http://www.zqrb.cn/rss.xml')
    expect(src('ichongqing')!.defaultLocation).toBe('Chongqing, China')
  })

  it('takes Western Standard out and keeps it out of the count', () => {
    expect(src('western-standard')).toBeUndefined()
    expect(REMOVED_FEED_IDS).toContain('western-standard')
  })

  it('leaves out the desks and outlets whose terms, licences or answers keep them out, and the slow or off-topic ones', () => {
    for (const host of [
      // terms and licences (RTHK's Greater China desks, left out for barring links, came in later: below)
      'scmp.com/rss/4/', 'theguardian.com/world/china', 'independent.co.uk/topic/china', 'ettoday/china',
      'rfi.fr/cn', 'theinitium',
      // 403, a bot check or 415 to the reader
      'mingpao.com', 'cn.nikkei.com', 'china.kyodonews.net', '8world.com', 'huaweicentral.com', 'lieyunpro.com',
      'eastday.com', 'dahe.cn', 'chinaaid.org',
      // slow, the same stories again, mostly not about China, wire copy, promotions
      'thediplomat.com/tag/china', 'asiatimes.com/category/china', 'chinabankingnews.com', 'dialogue.earth/zh',
      'gokunming.com', 'hongkongfp.com/category/china', 'gizchina.com', 'gizmochina.com', 'mingtiandi.com',
      'asiafinancial.com', 'macaudailytimes.com.mo', 'thatsmags.com',
    ]) expect(NEWS_SOURCE_REGISTRY.some(s => s.feedUrl.includes(host)), host).toBe(false)
  })

  it('brings China to 52 feeds: 46, Dao Insights, two China desks abroad counted as China, RTHK\'s two and Eastmoney', () => {
    expect(NEWS_SOURCE_REGISTRY.filter(s => s.countryCode === 'CN')).toHaveLength(52)
  })

  // Devon, 3:45 PM: "Both" (the headline reader, and China desks abroad counted as China, as NYT Chinese)
  it('counts VOA Chinese and CNA\'s cross-strait desk as China, placed from Beijing when only China is named', () => {
    for (const id of ['voa-chinese', 'cna-tw-mainland', 'nyt-chinese']) {
      expect(src(id), id).toMatchObject({ countryCode: 'CN', defaultLocation: 'Beijing, China' })
    }
    // Their outlets keep their own labels and the rest of their desks keep their own country
    expect(src('voa-chinese')!.biasLabel).toBe('state-media')
    expect(src('cna-tw-politics')!.countryCode).toBe('TW')
    expect(src('voa-news')!.countryCode).toBe('US')
  })

  it('leaves out the second sweep\'s slow, off-topic and barred ones', () => {
    for (const host of ['huanqiukexue.com', 'williamlong.info', 'appinn.com', 'rssfeeds/2177298', 'chinanews.com/sitemap',
      'channelnewsasia.com/api/v1/sitemap'])
      expect(NEWS_SOURCE_REGISTRY.some(s => s.feedUrl.includes(host)), host).toBe(false)
  })

  // Devon, about 3:55 PM: "Let them in": a clause barring links without consent no longer keeps an outlet out
  it('reads RTHK\'s Greater China desks, in English and Chinese, coded China, labelled as RTHK\'s local feed', () => {
    const local = src('rthk-en')!
    expect(local.countryCode).toBe('HK')
    expect(src('rthk-en-china')!.feedUrl).toBe('https://rthk9.rthk.hk/rthk/news/rss/e_expressnews_egreaterchina.xml')
    expect(src('rthk-zh-china')!.feedUrl).toBe('https://rthk9.rthk.hk/rthk/news/rss/c_expressnews_greaterchina.xml')
    for (const id of ['rthk-en-china', 'rthk-zh-china']) {
      expect(src(id), id).toMatchObject({ countryCode: 'CN', defaultLocation: 'Beijing, China',
        biasLabel: local.biasLabel, reliability: local.reliability })
      expect(HOME_PIN_SOURCES.has(id), id).toBe(false)
    }
    expect(src('rthk-en-china')!.language).toBe('en')
    expect(src('rthk-zh-china')!.language).toBe('zh')
  })

  it('reads Eastmoney\'s partner-news feed as an aggregator under 0.6, placed from Shanghai', () => {
    expect(src('eastmoney')).toMatchObject({
      feedUrl: 'https://rss.eastmoney.com/rss_partener.xml', countryCode: 'CN', defaultLocation: 'Shanghai, China',
      category: 'finance', language: 'zh',
    })
    expect(src('eastmoney')!.reliability).toBeLessThan(0.6)
    expect(src('eastmoney')!.extraTags).toContain('aggregator')
    expect(NEWS_SOURCE_REGISTRY.filter(s => s.feedUrl.includes('eastmoney.com'))).toHaveLength(1)
  })
})
