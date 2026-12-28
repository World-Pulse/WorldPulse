/**
 * Price stories, the second pass (Dec 25, 2026). Dot's check of Dec 24, 5:30 and 7:30 PM ET, after the first fix: the
 * three chains had shrunk (f700f1d2 284 reports to 22, 3f9939c8 135 to 20, e8b8470c 120 to 17) but still mixed goods,
 * markets and days, and smaller stories still held two days (the UAE's gold, a21e428f; Egypt's, d6f406df) or Egypt's
 * euro, sterling and dollar together (178714ec). Devon, Dec 25, 2:11 AM ET: "Yes" to building the follow-up for his review.
 *
 * fixtures/price-stories-dec25.json is each story as its public page gave it at 2:30 AM ET on Dec 25 (the headline,
 * time and outlet of every report, the outlet's country from the feed list).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const h = vi.hoisted(() => ({
  raws: [] as Array<{ sql: string; bindings: unknown[] }>,
  heads: [] as Array<Record<string, unknown>>,
  memberRows: [] as Array<Record<string, unknown>>,
  undo: [] as string[],
}))

vi.mock('../../lib/redis', () => {
  const chain = { lpush: (_k: string, v: string) => { h.undo.unshift(v); return chain }, ltrim: () => chain, expire: () => chain, exec: async () => [] }
  return {
    redis: {
      get: vi.fn(async () => null), set: vi.fn(async () => 'OK'), setex: vi.fn(async () => 'OK'),
      multi: vi.fn(() => chain), lrange: vi.fn(async () => h.undo),
    },
  }
})
vi.mock('../../lib/postgres', () => ({
  db: Object.assign(vi.fn(() => ({ whereIn: () => ({ select: async () => [] }) })), {
    raw: vi.fn(async (sql: string, bindings: unknown[] = []) => {
      h.raws.push({ sql, bindings })
      if (/information_schema\.columns|pg_indexes/.test(sql)) return { rows: [{ '?column?': 1 }] }
      if (/heads AS/.test(sql)) return { rows: h.heads }
      if (/story_id = ANY\(\?::uuid\[\]\) AND s\.status/.test(sql)) {
        const ids = bindings[0] as string[]
        return { rows: h.memberRows.filter(r => ids.includes(String(r.story))) }
      }
      if (/UPDATE signals SET story_id/.test(sql)) {
        const ids = (bindings.find(b => Array.isArray(b)) as string[] | undefined) ?? []
        return { rowCount: ids.length }
      }
      return { rows: [] }
    }),
  }),
  pgPool: { query: vi.fn() },
}))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { isRoutinePrice, isPriceHeadline, priceGood, priceDay, samePricePost, isSameStory } = await import('../correlate')
const { planSplit, splitPriceStories } = await import('../story-split')

interface Fixed { id: string; title: string; at: string; outlet: string; cc: string | null; language: string }
const STORIES: Record<string, Fixed[]> = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'price-stories-dec25.json'), 'utf8'))
const member = (m: Fixed) => ({
  id: m.id, title: m.title, source_id: m.outlet, tags: ['news', 'rss', ...(m.cc ? [m.cc] : [])], published_at: m.at,
  language: m.language, at: Date.parse(m.at), country: null, category: 'economy',
})
const members = (story: string) => STORIES[story]!.map(member)
/** A story's plan, its reports by their place on the page (1 = its first) */
function plan(story: string) {
  const list = STORIES[story]!
  const at = (id: string) => list.findIndex(m => m.id === id) + 1
  const p = planSplit(list[0]!.id, members(story))
  return p && { stays: p.stays, groups: p.groups.map(g => ({ story: g.root !== null, at: g.ids.map(at) })) }
}

describe('price headlines the first rule missed', () => {
  it('are routine price posts now', () => {
    for (const t of [
      'انتعاش أسعار الذهب في الإمارات',
      '75 دينارا سعر غرام الذهب بالأردن الاثنين',
      'أسعار الزيت اليوم الاثنين 21 ديسمبر 2026.. زيت الذرة بـ134 جنيهًا',
      'تراجع أسعار الحديد في مصر اليوم الإثنين 21-12-2026',
      'أسعار السلع اليوم الإثنين 14 ديسمبر 2026.. الأرز 34.70 جنيه',
      'أقل سعر للدولار اليوم السبت 19 ديسمبر في مصر',
      'سعر الين الياباني مقابل الجنيه في البنوك المصرية مساء اليوم السبت',
      'सुनको मूल्य घट्दा चाँदी महँगियो',
      'सुन तोलामा ३ हजार रुपैयाँ घट्यो',
      'एकैदिन तीन हजारले घट्यो सुन, चाँदी पनि सस्तियो',
      'Gold, silver prices decline',
      'Gold and Silver Prices Tumble Sharply in Pakistani Markets',
    ]) expect(isRoutinePrice(t), t).toBe(true)
  })

  it('leave news about prices, and reports of nothing priced, as they were', () => {
    expect(isRoutinePrice('مدبولي ينفي زيادة أسعار الوقود في يناير')).toBe(false)
    expect(isRoutinePrice('سعر الدولار في البنوك اليوم الأحد بعد قرار البنك المركزي بتثبيت الفائدة')).toBe(false)
    expect(isPriceHeadline('سعر الدولار في البنوك اليوم الأحد بعد قرار البنك المركزي بتثبيت الفائدة')).toBe(true)
    expect(isRoutinePrice('مستجدات كهرباء عدن حتى صباح الأربعاء 23 ديسمبر 2026م')).toBe(false)
    expect(isPriceHeadline('مستجدات كهرباء عدن حتى صباح الأربعاء 23 ديسمبر 2026م')).toBe(false)
    expect(isRoutinePrice('Oil prices fall as OPEC+ agrees to deeper output cuts')).toBe(false)
    expect(isRoutinePrice('Court hearing in Kathmandu: सुनुवाइ आज')).toBe(false)
  })
})

describe('the good, the currency and the day', () => {
  it('names a currency by the one the post prices, two or more as a basket', () => {
    expect(priceGood('سعر الدولار مقابل الجنيه اليوم الخميس 24 ديسمبر 2026')).toBe('currency:usd')
    expect(priceGood('استقرار أسعار اليورو أمام الجنيه في البنوك اليوم الخميس 24 ديسمبر 2026')).toBe('currency:eur')
    expect(priceGood('آخر تحديث .. سعر الجنيه الاسترليني اليوم 24 ديسمبر 2026')).toBe('currency:gbp')
    expect(priceGood('سعر الـ100 ين ياباني مقابل الجنيه في البنك المركزي اليوم السبت 19-12-2026')).toBe('currency:jpy')
    expect(priceGood('وفقا لآخر تحديث.. سعر اليورو والإسترليني في بنك مصر اليوم الخميس')).toBe('currency:basket')
    expect(priceGood('سعر الريال السعودي اليوم في عدن')).toBe('currency:sar')
    expect(priceGood('Open market rates today')).toBe('currency')
    // a gold price given in dollars is gold's; steel and cement, oil and rice, their own goods
    expect(priceGood('سعر الذهب بالدولار اليوم')).toBe('gold')
    expect(priceGood('أسعار الحديد والأسمنت اليوم الاثنين 21 ديسمبر 2026')).toBe('building')
    expect(priceGood('أسعار الزيت اليوم الاثنين 21 ديسمبر 2026')).toBe('food')
    // not the yen in "between" or "January"
    expect(priceGood('سعر الصرف بين البنوك اليوم')).toBe('currency')
  })

  it("dates a post in its market's own zone", () => {
    // Egypt's close of Dec 23, posted at 23:32 in Cairo: Dec 23's (it was Dec 24's by the old UTC+4 day)
    expect(priceDay('2026-12-23T21:32:48Z', 'EG')).toBe('2026-12-23')
    expect(priceDay('2026-12-23T21:32:48Z')).toBe('2026-12-24')
    expect(priceDay('2026-12-23T17:27:15Z', 'AE')).toBe('2026-12-23')
    expect(priceDay('2026-12-19T22:30:00Z', 'NP')).toBe('2026-12-20')
    expect(priceDay('2026-12-24T19:59:00Z', 'ZZ')).toBe('2026-12-24')
    expect(priceDay('not a date', 'EG')).toBe('')
  })

  it('joins two posts of one currency, one market and one local day, and no other', () => {
    const egp = STORIES['178714ec']!.map(member)
    expect(samePricePost(egp[2]!, egp[3]!)).toBe(true) // two dollar posts
    expect(samePricePost(egp[0]!, egp[2]!)).toBe(false) // the euro and the dollar
    const gold = STORIES['d6f406df']!.map(member)
    expect(samePricePost(gold[0]!, gold[1]!)).toBe(false) // Dec 23's close and Dec 24's opening, in Cairo
    expect(samePricePost(gold[1]!, gold[2]!)).toBe(true)
  })

  it("keeps a price headline that isn't routine off a routine post of another day", () => {
    const uae = STORIES['a21e428f']!.map(member)
    // "انتعاش أسعار الذهب في الإمارات" (Dec 24) had joined Dec 23's post as news
    expect(isSameStory(uae[0]!, uae[1]!)).toBe(false)
  })
})

describe("a price story's split", () => {
  it('f700f1d2 keeps its first post; the next day, the other goods and the currencies get their own', () => {
    expect(plan('f700f1d2')).toEqual({
      stays: 1,
      groups: [
        { story: true, at: [2, 4, 5, 6, 7, 8, 9] }, // Egypt's gold, Dec 10
        { story: false, at: [3] }, // Jordan's gold, Dec 10
        { story: false, at: [10] }, // Egypt's gold, Dec 11 in Cairo
        { story: true, at: [11, 13, 17] }, // Egypt's food prices, Dec 14
        { story: true, at: [12, 14, 15, 16] }, // Egypt's steel and cement, Dec 14
        { story: false, at: [18] }, { story: false, at: [19] }, { story: false, at: [20] }, { story: false, at: [21] }, { story: false, at: [22] },
      ],
    })
  })

  it("3f9939c8 keeps Egypt's gold of Dec 18; Dec 19, Jordan's, steel and cement get their own; Aden's electricity goes", () => {
    expect(plan('3f9939c8')).toEqual({
      stays: 2,
      groups: [
        { story: true, at: [3, 4, 5, 6, 8, 9, 10] },
        { story: false, at: [7] },
        { story: true, at: [11, 13] },
        { story: false, at: [12] },
        { story: true, at: [14, 15, 16, 17, 18] },
        { story: false, at: [19] },
        { story: false, at: [20] },
      ],
    })
  })

  it("e8b8470c keeps Pakistan's gold of Dec 19; Nepal's days get their own", () => {
    expect(plan('e8b8470c')).toEqual({
      stays: 2,
      groups: [
        { story: true, at: [3, 4, 5, 6, 7, 8, 9, 10] },
        { story: false, at: [11] },
        { story: true, at: [12, 13, 14, 15, 16] },
        { story: false, at: [17] },
      ],
    })
  })

  it("178714ec keeps Egypt's euro posts; the dollar's are a story of their own", () => {
    expect(plan('178714ec')).toEqual({
      stays: 2,
      groups: [{ story: false, at: [2] }, { story: true, at: [3, 4, 6, 7, 9, 10, 11, 12] }, { story: false, at: [5] }],
    })
  })

  it('small stories split too: the UAE and Egypt keep Dec 23, Dec 24 is its own', () => {
    expect(plan('a21e428f')).toEqual({ stays: 1, groups: [{ story: true, at: [2, 3] }] })
    expect(plan('d6f406df')).toEqual({ stays: 1, groups: [{ story: true, at: [2, 3, 4, 5] }] })
  })

  it("leaves a story that already holds one good, market and day; an ordinary small story isn't read", () => {
    const one = STORIES['d6f406df']!.slice(1).map(member)
    expect(planSplit(one[0]!.id, one)).toBeNull()
    const news = [
      { ...member(STORIES['3f9939c8']![19]!), id: 'n1', title: 'Floods cut power across Aden for a third day', source_id: 'a.example' },
      { ...member(STORIES['3f9939c8']![19]!), id: 'n2', title: 'Aden power cuts enter third day after floods', source_id: 'b.example' },
    ]
    expect(planSplit('n1', news)).toBeNull()
  })
})

describe('splitPriceStories (the once-only pass of Dec 25)', () => {
  beforeEach(() => {
    h.raws.length = 0
    h.undo.length = 0
    h.heads = Object.values(STORIES).map(list => ({ story: list[0]!.id, title: list[0]!.title }))
      .concat([{ story: 'aaaaaaaa-0000-4000-8000-000000000000', title: 'Floods cut power across Aden for a third day' }])
    h.memberRows = Object.values(STORIES).flatMap(list => list.map((m, i) => ({
      story: list[0]!.id, id: m.id, title: m.title, category: 'economy', severity: 'low', source_id: m.outlet, first_url: null,
      location_name: null, reliability_score: 0.8, tags: ['news', 'rss', ...(m.cc ? [m.cc] : [])], published_at: m.at,
      language: m.language, lat: null, lng: null, country_code: null, created_at: m.at, k: i + 1,
    })))
  })

  it('reads the price stories of any size, moves what the plans say and keeps each undo record', async () => {
    const stats = await splitPriceStories(21)
    const heads = h.raws.find(r => /heads AS/.test(r.sql))!
    expect(heads.sql).toMatch(/CROSS JOIN LATERAL \(\s*SELECT s\.title FROM signals s[\s\S]*LIMIT 1/)
    expect((heads.bindings[0] as Date).getTime()).toBeLessThan(Date.now() - 20 * 86_400_000)
    // the news story isn't read: its first headline isn't a routine price post
    const read = h.raws.filter(r => /story_id = ANY\(\?::uuid\[\]\) AND s\.status/.test(r.sql)).flatMap(r => r.bindings[0] as string[])
    expect(read).not.toContain('aaaaaaaa-0000-4000-8000-000000000000')
    expect(read).toHaveLength(7)
    // 21 + 18 + 15 + 10 + 2 + 4 + 1 reports moved, in 7 stories
    expect(stats).toMatchObject({ stories: 7, split: 7, moved: 71, capped: false })
    expect(h.undo).toHaveLength(7)
    const moves = h.raws.filter(r => /UPDATE signals SET story_id/.test(r.sql))
    expect(moves.some(r => /story_id = NULL/.test(r.sql))).toBe(true)
  })
})
