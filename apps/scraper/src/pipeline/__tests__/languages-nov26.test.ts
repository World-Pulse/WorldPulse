/**
 * Pashto, Khmer and Kurdish (Sorani) (Nov 26, 2026; Devon, 12:09 PM: "5 proceed"): the lists' first feeds in them, and
 * the place names that pin their reports.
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
const { NEWS_SOURCE_REGISTRY } = await import('../../sources/news-rss')
const { ownerOf } = await import('../second-outlet')

describe('place names in Pashto, Khmer and Kurdish', () => {
  it('reads Pashto names with their endings, and short ones only as whole words', () => {
    expect(withLocalNames('کابل کې چاودنه', 'ps')).toBe('Kabul کې چاودنه')
    expect(withLocalNames('د پاکستان او افغانستان پوله', 'ps')).toBe('د Pakistan او Afghanistan پوله')
    expect(withLocalNames('هند او چین', 'ps')).toBe('India او China')
    expect(withLocalNames('هندو مذهب', 'ps')).toBe('هندو مذهب')
    expect(withLocalNames('په هلمند کې جګړه', 'ps')).toBe('په Afghanistan کې جګړه')
  })

  it('reads Sorani names with their endings', () => {
    expect(withLocalNames('هەولێرەوە بۆ بەغدا', 'ku')).toBe('Erbil بۆ Baghdad')
    expect(withLocalNames('ئێران و تورکیا', 'ku')).toBe('Iran و Turkey')
    expect(withLocalNames('ھەرێمی کوردستان', 'ku')).toBe('Erbil')
  })

  it('finds Khmer names anywhere, but not inside a longer stacked word', () => {
    expect(withLocalNames('ភ្នំពេញ', 'km')).toContain('Phnom Penh')
    expect(withLocalNames('កម្ពុជានិងថៃ', 'km')).toContain('Cambodia')
    expect(withLocalNames('កម្ពុជានិងថៃ', 'km')).toContain('Thailand')
    expect(withLocalNames('ចិន្តា', 'km')).toBe('ចិន្តា')
    expect(withLocalNames('ប្រទេសចិន', 'km')).toContain('China')
  })

  it('knows each of the three languages', () => {
    for (const l of ['ps', 'km', 'ku']) expect(LOCAL_NAMES[l]?.length ?? 0).toBeGreaterThan(20)
  })

  it('reads Yoruba names with or without their marks, and leaves Lagos out ("Eko" is also a lesson)', () => {
    expect(withLocalNames('Ìdìbò ní Nàìjíríà', 'yo')).toContain('Nigeria')
    expect(withLocalNames('Ipade ni Abuja', 'yo')).toContain('Abuja')
    expect(withLocalNames('Ẹ̀kọ́ ọ̀fẹ́ ní Èkó', 'yo')).not.toContain('Lagos')
  })
})

describe("the round's feeds", () => {
  const added = ['voa-pashto', 'shamshad-news', '8am-ps', 'kampuchea-thmey', 'dap-news', 'voa-kurdish', 'kurdpa', 'independent-persian', 'kikar',
    'von-hausa', 'von-yoruba']

  it('carries the eleven, each in a two-letter language the place-finder knows', () => {
    for (const id of added) {
      const s = NEWS_SOURCE_REGISTRY.find(x => x.id === id)
      expect(s, id).toBeDefined()
      expect(s!.language, id).toMatch(/^[a-z]{2}$/)
      expect(LOCAL_NAMES[s!.language] ?? ['he', 'fa'].includes(s!.language), id).toBeTruthy()
      expect(new URL(s!.feedUrl).protocol, id).toBe('https:')
    }
  })

  it('leaves out the outlets whose terms forbid it or that refuse the reader', () => {
    for (const site of ['ynet.co.il', 'www.globes.co.il', 'maariv.co.il', 'srugim.co.il', 'i24news', 'lbcgroup.tv',
      'azadiradio.com', 'radiofarda.com', 'mashaal.rferl.org', 'akp.gov.kh', 'nna-leb.gov.lb', 'lorientlejour.com']) {
      expect(NEWS_SOURCE_REGISTRY.filter(s => s.feedUrl.includes(site)), site).toHaveLength(0)
    }
  })

  it('reads Amu TV once, in English', () => {
    expect(NEWS_SOURCE_REGISTRY.filter(s => s.feedUrl.includes('amu.tv')).map(s => s.id)).toEqual(['amu-tv'])
  })
})

describe("one broadcaster's language services are one owner", () => {
  it('counts Voice of America and Voice of Nigeria once each, whatever the language', () => {
    expect(ownerOf('pashtovoa.com')).toBe(ownerOf('voanews.com'))
    expect(ownerOf('dengiamerika.com')).toBe(ownerOf('voanews.com'))
    expect(ownerOf('vonlanguages.ng')).toBe(ownerOf('von.gov.ng'))
    expect(ownerOf('vonlanguages.ng')).not.toBe(ownerOf('voanews.com'))
    expect(ownerOf('shamshadnews.com')).toBe('shamshadnews.com')
  })
})
