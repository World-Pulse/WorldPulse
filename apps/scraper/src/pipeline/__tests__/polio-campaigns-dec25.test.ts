/**
 * Syria's national polio campaign and Sudan's were one story, 43347d5f, on Dec 24-25, 2026: Syria's "3.5 ملايين" children
 * read as the counts 3 and 5, which Sudan's "5 ملايين" children "خلال 3 أيام" share. Dot found the Syrian story on Sudan's
 * list (Dec 25); Devon, 12:06 PM ET: "Yes" to building the fix for his review. The six reports are the story's as the
 * public API gave them at 12:10 PM ET (GET /api/v1/stories/43347d5f-...), with their categories, tags and places from search.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ raws: [] as Array<{ sql: string; bindings: unknown[] }> }))
vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})
vi.mock('../../lib/postgres', () => ({
  db: Object.assign(vi.fn(), {
    raw: vi.fn(async (sql: string, bindings: unknown[] = []) => { h.raws.push({ sql, bindings }); return { rowCount: 2, rows: [] } }),
  }),
}))

const { isSameStory, storyWords } = await import('../correlate')
const { splitSudanPolioFromSyria, POLIO_STORY } = await import('../repairs')
type Candidate = Parameters<typeof isSameStory>[0]

const SY = ['news', 'rss', 'sy', 'geopolitics', 'low', 'syria', 'middle-east', 'arabic-language']
const SD = ['news', 'rss', 'sd', 'geopolitics', 'low', 'sudan', 'east-africa']
const report = (id: string, source: string, at: string, category: string, title: string, tags: string[], place: string,
  lat: number, lng: number): Candidate => ({ id, source_id: source, published_at: at, category, title, tags: [...tags],
  location_name: place, lat, lng, severity: 'low', reliability_score: 0.6, language: 'ar' })

const SANA = report('43347d5f-5b06-431a-9905-376a65192be6', 'sana', '2026-12-24T14:35:51Z', 'geopolitics',
  'الصحة تطلق حملة وطنية للتلقيح ضد شلل الأطفال في 3 كانون الثاني', ['sana-sy-ar', ...SY], 'Damascus, Syria', 33.51, 36.29)
const ZAMAN = report('9e589876-87b6-4a80-9b7e-1c88a347d01b', 'zaman', '2026-12-24T17:53:14Z', 'geopolitics',
  'وزارة الصحة تطلق حملة تلقيح ضد شلل الأطفال تستهدف أكثر من 3.5 ملايين طفل', ['zaman-alwasl-sy-ar', ...SY], 'Syria', 33.51, 36.29)
const TRIBUNE = report('97752cb8-0da0-4b7f-bc9a-5e7b0f6af8d8', 'tribune', '2026-12-24T20:39:59Z', 'health',
  'السودان :تطعيم أكثر من (5) ملايين طفل ضد شلل الأطفال', ['sudan-tribune-ar', ...SD], 'Sudan', 15.5, 32.56)
const SUDANINET = report('6dfb6ed0-157c-4e6a-b7ac-13bb3ada3c6e', 'sudaninet', '2026-12-25T07:35:14Z', 'health',
  'الصحة الاتحادية تطعيم أكثر من 5 ملايين طفل ضد شلل الأطفال خلال 3 أيام', ['sudanese-net-sd', ...SD], 'Sudan', 15.5, 32.56)
const SANA_2 = report('6d93045f-7020-4c4b-947b-abbb0f933c0f', 'sana', '2026-12-25T13:08:28Z', 'health',
  'أكثر من 3.5 ملايين طفل تستهدفهم الحملة الوطنية للتلقيح ضد شلل الأطفال', ['sana-sy-ar', ...SY], 'Damascus, Syria', 33.51, 36.29)
const WATAN = report('68a8921a-99cd-4264-89d5-f2a419dfeff2', 'watan', '2026-12-25T15:16:22Z', 'geopolitics',
  '«من بيت لبيت» حملة وطنية للتلقيح ضد شلل الأطفال تستهدف 3.5 ملايين طفل', ['al-watan-sy-ar', ...SY], 'Damascus, Syria', 33.51, 36.29)
const SYRIA = [SANA, ZAMAN, SANA_2, WATAN]
const SUDAN = [TRIBUNE, SUDANINET]

describe('a figure with a decimal or a word that multiplies it is read whole', () => {
  it('"3.5 ملايين" is #3, #3000000* and #3.5: not #3, #5 and the word "millions"', () => {
    const words = storyWords(ZAMAN.title)
    for (const w of ['#3', '#3000000*', '#3.5']) expect(words.has(w), w).toBe(true)
    expect(words.has('#5')).toBe(false)
    expect([...words].some(w => w.startsWith('ملا'))).toBe(false)
    const sudan = storyWords(TRIBUNE.title) // "(5) ملايين"
    expect(sudan.has('#5') && sudan.has('#5000000*')).toBe(true)
  })

  it('as written with a comma or the Arabic decimal sign, in other languages, and a decimal alone', () => {
    const has = (title: string, ...ws: string[]) => { const words = storyWords(title); return ws.every(w => words.has(w)) }
    expect(has('Vacunan a 3,5 millones de niños contra la polio', '#3', '#3000000*', '#3.5')).toBe(true)
    expect(has('حملة لتطعيم ٣٫٥ مليون طفل', '#3', '#3000000*', '#3.5')).toBe(true)
    expect(has('Fund raises $2.5bn for new reactors', '#2', '#2000000000*', '#2.5')).toBe(true)
    expect(has('Centre approves Rs.401.15 crore for roads and bridges in Telangana', '#401', '#4010000000*', '#401.15')).toBe(true)
    const quake = storyWords('Strong 6.2-magnitude quake shakes Hualien')
    expect(quake.has('#6.2') && quake.has('#6') && !quake.has('#2')).toBe(true) // its whole part read as before, not its "2"
  })

  it('leaves whole numbers, three digits after a point, dates and Indian groupings as they were', () => {
    expect(storyWords('Gunmen kill 12 in Borno').has('#12')).toBe(true)
    expect(storyWords('Más de 2.000 muertos por las lluvias').has('#2')).toBe(true)
    expect([...storyWords('Elections set for 25.12.2026 in the region')].some(w => w.includes('.'))).toBe(false)
    const lakh = storyWords('Rs 1,50,000 aid for each family')
    expect(lakh.has('#1') && lakh.has('#50000') && !lakh.has('#1.5')).toBe(true)
    expect(storyWords('COVID-19 cases rise again').has('#19')).toBe(true)
  })

  it('gives the same or close figures of one event what they shared, and other figures only their whole parts', () => {
    const shared = (a: string, b: string) => { const wb = storyWords(b); return [...storyWords(a)].filter(w => w.startsWith('#') && wb.has(w)).sort() }
    // (live headlines of Dec 24-25, 2026)
    expect(shared('Decomisan 8.2 millones de cigarros apócrifos procedentes de Camboya',
      'Aseguran 8 millones de cigarros pirata procedentes de Camboya en Aduana de Lázaro Cárdenas')).toEqual(['#8', '#8000000*'])
    expect(shared('ABVP membership hits record 82.84 lakh', 'ABVP hits highest-ever 82.83 lakh membership')).toEqual(['#82', '#8200000*'])
    expect(shared('India Records 1.84 Lakh Citizenship Renunciations in 2025, MEA Data Reveals',
      'Over 1.84 lakh Indians gave up Indian citizenship in 2025: Govt to Parliament')).toEqual(['#1', '#1.84', '#100000*', '#2025'])
    expect(shared(TRIBUNE.title, SUDANINET.title)).toEqual(['#5', '#5000000*'])
    expect(shared(ZAMAN.title, SUDANINET.title)).toEqual(['#3']) // 3.5's whole part and "3 أيام", as before: no "5", no "ملايين"
    expect(shared(SANA_2.title, TRIBUNE.title)).toEqual([])
    expect(shared('اليابان تعلن تسريب بيانات 300 ألف شخص إثر هجوم إلكتروني',
      'الجمارك الكورية: احتمال تسرب بيانات نحو 860 ألف شخص في هجوم إلكتروني')).toEqual([])
  })
})

describe("Syria's polio campaign and Sudan's are two stories", () => {
  const pairs = (a: Candidate[], b: Candidate[]) => a.flatMap(x => b.map(y => [x, y] as const))

  it('no Syrian report reads as one story with a Sudanese one', () => {
    for (const [x, y] of pairs(SYRIA, SUDAN)) {
      expect(isSameStory(x, y), `${x.title} / ${y.title}`).toBe(false)
      expect(isSameStory(y, x)).toBe(false)
    }
  })

  it("while each campaign's own reports still join", () => {
    expect(isSameStory(SANA, ZAMAN)).toBe(true)
    expect(isSameStory(ZAMAN, SANA_2)).toBe(true)
    expect(isSameStory(ZAMAN, WATAN)).toBe(true)
    expect(isSameStory(SANA_2, WATAN)).toBe(true) // they share 3.5, now one count
    expect(isSameStory(TRIBUNE, SUDANINET)).toBe(true)
  })
})

describe('splitSudanPolioFromSyria (once, Dec 25, 2026)', () => {
  beforeEach(() => { h.raws.length = 0 })

  it("moves the story's reports placed in Sudan or naming it to a story of their own, under the oldest, never its first", async () => {
    expect(await splitSudanPolioFromSyria()).toBe(2)
    expect(h.raws).toHaveLength(1)
    const { sql, bindings } = h.raws[0]!
    expect(sql).toMatch(/WHERE story_id = \?::uuid AND id <> \?::uuid AND \(country_code = 'SD' OR title ~ \?\)/)
    expect(sql).toMatch(/ORDER BY created_at ASC, id ASC LIMIT 1/)
    expect(bindings.slice(0, 2)).toEqual([POLIO_STORY, POLIO_STORY])
    expect(POLIO_STORY).toBe('43347d5f-5b06-431a-9905-376a65192be6')
    const names = new RegExp(String(bindings[2]))
    expect(names.test(TRIBUNE.title)).toBe(true)
    for (const r of SYRIA) expect(names.test(r.title)).toBe(false)
  })
})
