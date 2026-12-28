/**
 * Routine price posts (correlate.ts isRoutinePrice, Dec 24, 2026; from Dot's AI-answer checks, Devon, 12:31 PM ET: "Yes").
 * A market's daily gold, currency and fuel prices read alike every day, so each day's post joined the day before's and
 * the posts chained into stories that ran for weeks across markets and goods: f700f1d2 (282 reports, Dec 9 to 24),
 * 3f9939c8 (134, from Dec 18) and e8b8470c (115, from Dec 19, in the world's top 20 stories with 42 outlets in 6
 * countries). The headlines below are those stories' own (the story pages, Dec 24, 1 PM ET).
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), set: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn(async () => ({ rows: [] })) }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { isRoutinePrice, priceGood, priceMarket, priceDay, samePricePost, isSameStory } = await import('../correlate')
const { planSplit } = await import('../story-split')
type SplitMember = import('../story-split').SplitMember

const PRICE_POSTS = [
  'سعر الدولار مقابل الجنيه اليوم الخميس 24 ديسمبر 2026',
  '24 ديسمبر 2026.. أسعار الذهب تتراجع 15 جنيها بمستهل التعاملات: عيار 21 يسجل 5625 جنيها',
  'ارتفاع سعر جرام الذهب بمحلات الصاغة في ختام تعاملات اليوم الجمعة',
  'استقرار أسعار الذهب اليوم الخميس 24 ديسمبر 2026.. عيار 21 يسجل 5625 جنيهًا',
  'الدولار يحافظ على استقراره أمام الجنيه.. تعرف على الأسعار بالبنوك',
  'متوسط أسعار الذهب في صنعاء وعدن الخميس - 24/12/2026',
  'سعر الجنيه السوداني مقابل الدولار في بنك الخرطوم مساء اليوم الأربعاء',
  'Gold prices rise by Rs900 per tola in Pakistan',
  'Gold Stable in Egypt as Global Prices Rise',
  'سونا مزید مہنگا، فی تولہ قیمت میں 1100 روپے اضافہ',
  'सुनको भाउ घट्यो,चाँदी बढ्यो,कतिमा हुँदैछ कारोबार ?',
  'New Petrol, Diesel Rates in Pakistan for December 25–28',
]
const NOT_PRICE_POSTS = [
  'مدبولي ينفي زيادة أسعار الوقود في يناير',
  'Egypt Rules Out January Fuel Price Rise',
  'Fuel price protests spread across Nigeria',
  'Oil prices jump after strike on Iranian tanker',
  'مستجدات كهرباء عدن حتى صباح الأربعاء 23 ديسمبر 2026م',
  'Robert Bell, founding member of The Blue Nile, dies aged 74',
  'RSF attacks villages in Blue Nile state as thousands flee',
  'Central bank raises interest rates by 50 basis points',
]

let n = 0
function report(title: string, at: string, home: string, extra: Partial<SplitMember> = {}): SplitMember {
  n += 1
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, title, category: 'economy', severity: 'low',
    source_id: `outlet-${n}`, location_name: null, lat: null, lng: null, published_at: at, reliability_score: 0.6,
    tags: ['news', 'rss', `outlet-${n}`, home], language: /[a-z]/i.test(title) ? 'en' : 'ar', country: null,
    at: new Date(at).getTime(), ...extra,
  }
}

describe('routine price posts', () => {
  it('are told from other news, prices included', () => {
    for (const t of PRICE_POSTS) expect(isRoutinePrice(t), t).toBe(true)
    for (const t of NOT_PRICE_POSTS) expect(isRoutinePrice(t), t).toBe(false)
  })

  it('have a good, a market and a price day', () => {
    expect(priceGood('Gold prices rise by Rs900 per tola in Pakistan')).toBe('gold')
    expect(priceGood('24 ديسمبر 2026.. أسعار الذهب تتراجع 15 جنيها')).toBe('gold')
    // a currency by the one it names, from Dec 25, 2026 (price-posts-dec25.test.ts)
    expect(priceGood('سعر الدولار مقابل الجنيه اليوم الخميس 24 ديسمبر 2026')).toBe('currency:usd')
    expect(priceGood('New Petrol, Diesel Rates in Pakistan for December 25–28')).toBe('fuel')
    expect(priceMarket({ title: 'سعر الجنيه السوداني مقابل الدولار في بنك الخرطوم مساء اليوم الأربعاء', tags: ['rss', 'eg'] })).toBe('SD')
    expect(priceMarket({ title: 'Gold prices rise by Rs900 per tola in Pakistan', tags: ['rss', 'gb'] })).toBe('PK')
    expect(priceMarket({ title: 'سعر الدولار مقابل الجنيه اليوم الخميس 24 ديسمبر 2026', tags: ['rss', 'eg'] })).toBe('EG')
    // a day ends at 20:00 UTC: Cairo's "today, Saturday 19 December" written at 00:12 local is the 19th's
    expect(priceDay('2026-12-18T22:12:00Z')).toBe('2026-12-19')
    expect(priceDay('2026-12-24T19:59:00Z')).toBe('2026-12-24')
    expect(priceDay('2026-12-24T20:01:00Z')).toBe('2026-12-25')
  })

  it('join only posts of their good, market and price day', () => {
    const gold = 'سعر الذهب اليوم الخميس 24 ديسمبر 2026.. عيار 21 يسجل 5625 جنيها'
    const a = report(gold, '2026-12-24T08:00:00Z', 'eg')
    const sameDay = report(`${gold} في الصاغة`, '2026-12-24T09:30:00Z', 'eg')
    const dayBefore = report(`${gold} في الصاغة`, '2026-12-23T18:00:00Z', 'eg')
    expect(samePricePost(a, sameDay)).toBe(true)
    expect(isSameStory(a, sameDay)).toBe(true)
    expect(samePricePost(a, dayBefore)).toBe(false)
    expect(isSameStory(a, dayBefore)).toBe(false)
    const egDollar = report('سعر الدولار مقابل الجنيه اليوم الأربعاء 23 ديسمبر 2026', '2026-12-23T08:00:00Z', 'eg')
    const sdPound = report('سعر الجنيه السوداني مقابل الدولار اليوم الأربعاء 23 ديسمبر 2026', '2026-12-23T09:00:00Z', 'eg')
    expect(samePricePost(egDollar, sdPound)).toBe(false)
    expect(isSameStory(egDollar, sdPound)).toBe(false)
    const pk = report('Gold prices rise by Rs900 per tola today', '2026-12-24T10:00:00Z', 'pk')
    const np = report('Gold prices rise by Rs900 per tola today', '2026-12-24T11:00:00Z', 'np')
    expect(isSameStory(pk, np)).toBe(false)
  })

  it('a story of them keeps its first report\'s good, market and day; the others get a story a day', () => {
    n = 0
    const founders = Array.from({ length: 10 }, (_, i) =>
      report(`سعر الذهب اليوم الثلاثاء 22 ديسمبر 2026.. عيار 21 يسجل ${5600 + i} جنيها`, `2026-12-22T${String(6 + i).padStart(2, '0')}:00:00Z`, 'eg'))
    const dec23 = [0, 1, 2].map(i => report(`سعر الذهب اليوم الأربعاء 23 ديسمبر 2026.. عيار 21 يسجل ${5610 + i} جنيها`, `2026-12-23T0${7 + i}:00:00Z`, 'eg'))
    const dec24 = [0, 1].map(i => report(`سعر الذهب اليوم الخميس 24 ديسمبر 2026.. عيار 21 يسجل ${5620 + i} جنيها`, `2026-12-24T0${7 + i}:00:00Z`, 'eg'))
    const dollar = [0, 1].map(i => report(`سعر الدولار مقابل الجنيه اليوم الخميس 24 ديسمبر 2026 يسجل ${47 + i} جنيها`, `2026-12-24T1${i}:00:00Z`, 'eg'))
    const sudan = report('سعر الجنيه السوداني مقابل الدولار في بنك الخرطوم مساء اليوم الخميس', '2026-12-24T15:00:00Z', 'eg')
    const plan = planSplit(founders[0]!.id, [...founders, ...dec23, ...dec24, ...dollar, sudan])!
    expect(plan).not.toBeNull()
    expect(plan.stays).toBe(10)
    expect(plan.moved).toBe(8)
    const groups = plan.groups.map(g => g.ids)
    expect(groups).toContainEqual(dec23.map(r => r.id))
    expect(groups).toContainEqual(dec24.map(r => r.id))
    expect(groups).toContainEqual(dollar.map(r => r.id))
    expect(groups).toContainEqual([sudan.id])
    expect(plan.groups.find(g => g.ids[0] === sudan.id)?.root).toBeNull()
    expect(plan.groups.find(g => g.ids[0] === dec23[0]!.id)?.root).toBe(dec23[0]!.id)
  })

  it('leaves a story that is not of price posts as it was', () => {
    n = 100
    const founders = Array.from({ length: 10 }, (_, i) =>
      report(`Death toll rises to ${10 + i} in Serbia factory explosions`, `2026-12-12T${String(6 + i).padStart(2, '0')}:00:00Z`, 'rs', { category: 'disaster' }))
    const later = [0, 1].map(i => report(`Serbia factory explosions: death toll rises to ${20 + i}`, `2026-12-13T0${7 + i}:00:00Z`, 'rs', { category: 'disaster' }))
    expect(planSplit(founders[0]!.id, [...founders, ...later])).toBeNull()
  })
})
