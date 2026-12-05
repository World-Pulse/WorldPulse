/**
 * Places named in the feed's own language (Nov 28, 2026): of the newest 1,000 verified stories, 453 had no pin. A story
 * that would get no pin now gets one where its headline (else its summary) names, in its own language, a city or
 * province of Chinese, Japanese or Korean (cjk-places.ts), one of Taiwan's other counties, or, from the name table
 * (world-names.ts), a city of the outlet's own country or its head of state or government. The table's countries, and
 * its cities and leaders abroad, are left out: among the stories the rules leave unplaced they were right only about
 * half the time. No story that had a pin moves.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { inferGeo, NEWS_SOURCE_REGISTRY } = await import('../news-rss')

const source = (id: string) => {
  const s = NEWS_SOURCE_REGISTRY.find(x => x.id === id)
  if (!s) throw new Error(`no source ${id}`)
  return s
}
const pin = (id: string, title: string, summary = '') => inferGeo(title, summary, source(id))

describe('places named in the outlet’s own language', () => {
  it('pins a Taiwanese county’s election story at the county', () => {
    expect(pin('udn', '屏東市長周佳琪連任成功 讚挑戰者梁育慈「可敬的對手」').locationName).toBe('Pingtung')
    expect(pin('china-times', '新北市長選舉結果出爐 李四川112萬555票 全市投票率64.31％').locationName).toBe('New Taipei')
    expect(pin('upmedia', '快訊／嘉義市長選舉　藍白共推張啓楷自行宣布敗選').locationName).toBe('Chiayi')
  })

  it('reads Taiwan’s counties that cjk-places.ts leaves out', () => {
    const yilan = pin('upmedia', '宜蘭縣長／林國漳自行宣布當選！睽違8年藍天變綠地…律師出身深耕當地30年，「在地連結」贏過藍白合')
    expect(yilan.locationName).toBe('Yilan, Taiwan')
    expect(yilan.countryCode).toBe('TW')
    expect(pin('udn', '民進黨於連江縣獲2鄉代史上最佳 素人曹雅評當選').locationName).toBe('Matsu Islands')
  })

  it('reads the summary when the headline names no place', () => {
    const g = pin('cna-tw-politics', '佀廣洋參選失利　「王妃天崩開局」異軍突起當選',
      '（中央社記者吳睿騏桃園28日電）佀廣洋以無黨籍參選桃園市議員，但從學生時期爭議、放棄國民黨提名到遭檢調偵辦等爭議伴隨，最終未獲選民支持。')
    expect(g.locationName).toBe('Taoyuan')
  })

  it('leaves a nationwide headline’s summary alone', () => {
    const g = pin('ifeng', '下周有的地方能到30℃？全国多地气温将迎来大回暖', '副热带高压核心区的592线直接囊括了海南岛和广东沿海')
    expect(g.lat).toBeNull()
  })

  it('pins a city of the outlet’s own country named in its language', () => {
    expect(pin('prothom-alo', 'রাজশাহীতে আজহারীর মাহফিল ঘিরে পকেটমারের অভিযোগে ৬৫ নারী আটক').locationName).toBe('Rajshahi')
    expect(pin('kommersant', 'Суд арестовал мать погибшей от истощения девочки в Вологде').locationName).toBe('Vologda')
  })

  it('leaves out a city abroad and a country from the name table', () => {
    // "기자" (reporter) is Giza in the table; "اللجنة المالية" (the financial committee) reads as Mali
    expect(pin('newsis-kr', '나무 쓰러지고 간판 흔들…전남광주 강풍 피해 4건', '[전남광주=뉴시스]박기웅 기자 = 전남광주에 강한 바람이 불면서').lat).toBeNull()
    expect(pin('jo24-ar', 'وزير الصحة: تعيين 3435 موظفا في الوزارة العام الحالي',
      'استعرض وزير الصحة الدكتور إبراهيم البدور خلال لقائه اليوم السبت اللجنة المالية في مجلس النواب').lat).toBeNull()
  })

  it('leaves a Japanese surname that is also a city alone', () => {
    // the skater Chiba Mone at the NHK Trophy, not the city of Chiba
    expect(pin('chunichi', '逆転され悔しい2位、GPファイナル進出決定　千葉百音、フィギュアスケートNHK杯').lat).toBeNull()
  })

  it('gives no pin to a text naming places in two countries', () => {
    expect(pin('upmedia', '桃園與大阪締結友好城市').lat).toBeNull()
  })

  it('moves no story the rules already place', () => {
    // the Tamil list reads Madurai; the outlet's own pin is unchanged
    expect(pin('maalaimalar', 'மதுரையில் கனமழை').locationName).toBe('Madurai')
    // an English headline is read as before
    expect(pin('udn', 'Taiwan votes in local elections').countryCode).toBe('TW')
  })
})
