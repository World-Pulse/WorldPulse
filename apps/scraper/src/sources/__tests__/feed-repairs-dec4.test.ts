/**
 * Feed repairs, Dec 4, 2026: every feed read from the cloud workspace with the reader's own request, to find the ones
 * that answer but carry nothing new. Four had moved: GOV.UK renamed No. 10's page, the business department merged
 * into a new one on Nov 9, and The Korea Times and Baird Maritime now send empty feeds, so their news sitemaps.
 */
import { describe, it, expect } from 'vitest'
import { NEWS_SOURCE_REGISTRY } from '../news-rss'

const src = (id: string) => NEWS_SOURCE_REGISTRY.find(s => s.id === id)

describe('feed repairs (Dec 4, 2026)', () => {
  it("reads No. 10 under GOV.UK's new name for its page", () => {
    expect(src('uk-no10')!.feedUrl).toContain('organisations%5B%5D=prime-ministers-office-no-10')
    expect(NEWS_SOURCE_REGISTRY.some(s => s.feedUrl.includes('prime-ministers-office-10-downing-street'))).toBe(false)
  })

  it('reads the Department for Business, Innovation, Science and Trade, which replaced the Department for Business and Trade', () => {
    const dbt = src('uk-dbt')!
    expect(dbt.feedUrl).toContain('organisations%5B%5D=department-for-business-innovation-science-and-trade')
    expect(dbt.name).toBe('UK Department for Business, Innovation, Science and Trade')
    expect(NEWS_SOURCE_REGISTRY.some(s => s.feedUrl.endsWith('=department-for-business-and-trade'))).toBe(false)
  })

  it('reads The Korea Times and Baird Maritime from the news sitemaps their robots.txt names, as their feeds are empty', () => {
    expect(src('korea-times')!.feedUrl).toBe('https://www.koreatimes.co.kr/sitemap/news.xml')
    expect(src('baird-maritime')!.feedUrl).toBe('https://www.bairdmaritime.com/news_sitemap.xml')
    for (const id of ['uk-no10', 'uk-dbt', 'korea-times', 'baird-maritime']) {
      const s = src(id)!
      expect(NEWS_SOURCE_REGISTRY.filter(x => x.feedUrl === s.feedUrl), id).toHaveLength(1)
    }
  })
})
