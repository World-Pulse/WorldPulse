import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'), set: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { withLocalNames } = await import('../local-names')
const { placesInText, findGazetteerPlace } = await import('../geo')
const { cjkPlaces, CJK_PLACE_NAMES } = await import('../cjk-places')

/** The places the map finds in a text in its language, as one string ("Belgorod|Kursk") */
const places = (text: string, lang: string) => placesInText(withLocalNames(text, lang), 8).join('|')

// Dec 8, 2026 map sweep (Devon: "add more town names and increase the map accuracy globally"): towns and regions in their
// own languages (local-names.ts; Chinese and Japanese in cjk-places.ts) and towns the English news names (geo.ts).
describe('map sweep, Dec 8, 2026: towns in their own languages', () => {
  it('Russian: towns and regions in their cases', () => {
    const cases: [string, RegExp][] = [
      ['Пожар в Белгороде и Курске', /Belgorod.*Kursk/],
      ['Беспилотники атаковали Белгородскую область', /Belgorod/],
      ['Взрывы в Нижнем Новгороде', /Nizhny Novgorod/],
      ['Суд в Ростове-на-Дону', /Rostov-on-Don/],
      ['В Санкт-Петербурге открылся форум', /Saint Petersburg/],
      ['Мэр Петербурга заявил', /Saint Petersburg/],
      ['Снегопад в Перми', /Perm/],
      ['Завод в Туле', /Tula/],
      ['Глава Чечни', /Chechnya/],
      ['Пожар в Балашихе', /Balashikha/],
      ['В Набережных Челнах', /Naberezhnye Chelny/],
      ['Аэропорт Домодедово закрыт', /Domodedovo/],
      ['Удар по Феодосии', /Feodosia/],
      ['Удар по Харькову', /Kharkiv/],
      ['В Кривом Роге', /Kryvyi Rih/],
      ['В Днепре прогремели взрывы', /Dnipro/],
      ['Экономика Казани', /Kazan/],
      ['В Шымкенте и Караганде', /Shymkent.*Karaganda/],
      ['Протест в Гомеле', /Gomel/],
      ['Приморский край', /Primorsky/],
      ['Новости Кубани', /Krasnodar/],
    ]
    for (const [text, want] of cases) expect(places(text, 'ru'), text).toMatch(want)
  })

  it('Russian: names and words that only look like a town stay out', () => {
    const cases: [string, RegExp][] = [
      ['Владимир Путин провёл совещание', /Vladimir/],
      ['Лодки на Днепре', /Dnipro/],
      ['Фридрих Энгельс и Карл Маркс', /Engels/],
      ['Николаев заявил журналистам', /Mykolaiv/],
      ['Ровно год назад', /Rivne/],
      ['Тверской суд Москвы арестовал', /Tver/],
      ['Мы купили изюм', /Izium/],
      ['На Смоленской площади заявили', /Smolensk/],
    ]
    for (const [text, not] of cases) expect(places(text, 'ru'), text).not.toMatch(not)
  })

  it('Ukrainian: towns with the changes inside the name, regions, and Russia\'s towns', () => {
    const cases: [string, RegExp][] = [
      ['Удар по Кривому Рогу, у Кривому Розі пожежа', /Kryvyi Rih/],
      ['Вибухи у Тернополі', /Ternopil/],
      ['Обстріл у Горлівці', /Horlivka/],
      ['Атака на Сумщині', /Sumy/],
      ['Харківська область під обстрілом', /Kharkiv/],
      ['У Слов\'янську та Краматорську', /Sloviansk.*Kramatorsk/],
      ['Удар по Бєлгороду', /Belgorod/],
      ['Вибухи в Енгельсі', /Engels/],
      ['У Білій Церкві', /Bila Tserkva/],
      ['Сирени у Вінниці', /Vinnytsia/],
    ]
    for (const [text, want] of cases) expect(places(text, 'uk'), text).toMatch(want)
    expect(places('Вони зчинили бучу', 'uk')).not.toMatch(/Bucha/)
    expect(places('Дорога рівне і пряма', 'uk')).not.toMatch(/Rivne/)
  })

  it('Vietnamese: Huế is Huế, Lào Cai is not Laos, and the provinces read as Vietnam until now', () => {
    expect(places('Hủy nổ thành công vật thể nghi thủy lôi trôi dạt vào bờ biển Huế', 'vi')).toMatch(/Huế/)
    expect(places('Hủy nổ thành công vật thể nghi thủy lôi trôi dạt vào bờ biển Huế', 'vi')).not.toMatch(/Vietnam/)
    expect(places('Mưa lũ ở Lào Cai', 'vi')).not.toMatch(/Laos/)
    const cases: [string, RegExp][] = [
      ['Thủ tướng thăm Hưng Yên', /Hung Yen/], ['Án mạng ở An Giang', /An Giang/], ['Du lịch Đà Lạt', /Dalat/],
      ['Phố cổ Hội An', /Hoi An/], ['Đường vượt biển Cần Giờ-Vũng Tàu', /Vung Tau/], ['Mục tiêu của Sơn La', /Son La/],
    ]
    for (const [text, want] of cases) expect(places(text, 'vi'), text).toMatch(want)
    expect(places('Người dân mong muốn một xã hội an toàn', 'vi')).not.toMatch(/Hoi An/)
  })

  it('Chinese and Japanese (cjk-places.ts, for a story nothing else places): the new names, and not inside everyday phrases', () => {
    const cases: [string, string[]][] = [
      ['四川发生地震', ['Sichuan']], ['广东和福建', ['Guangdong', 'Fujian Province']], ['廣東省政府', ['Guangdong']], ['桂林山水', ['Guilin']],
      ['钓鱼岛海域', ['Diaoyu Islands']], ['石川県輪島市で地震', ['Ishikawa Prefecture', 'Wajima']], ['尖閣諸島周辺', ['Senkaku Islands']],
      ['辺野古の埋め立て', ['Henoko']], ['那覇で夏日', ['Naha']], ['能登半島地震', ['Noto Peninsula']], ['大分県', ['Ōita']],
    ]
    for (const [text, want] of cases) expect(cjkPlaces(text), text).toEqual(want)
    for (const text of ['福建舰入列', '山东舰编队', '确保定期检查', '他能登上月球', '钓鱼台国宾馆', '体調は大分良くなった', '石川さんが受賞']) {
      expect(cjkPlaces(text), text).toEqual([])
    }
    // every name the list gives is one the map knows
    for (const name of CJK_PLACE_NAMES) expect(findGazetteerPlace(name), name).not.toBeNull()
  })

  it('Bengali: the district towns, with ড় and য় written either way', () => {
    expect(places('নারায়ণগঞ্জে আগুন', 'bn')).toMatch(/Narayanganj/)
    expect(places('\u09ac\u0997\u09c1\u09dc\u09be\u09df \u09b8\u0982\u0998\u09b0\u09cd\u09b7', 'bn')).toMatch(/Bogura/)   // ড় and য় as one letter each
    expect(places('\u09ac\u0997\u09c1\u09a1\u09bc\u09be\u09af\u09bc \u09b8\u0982\u0998\u09b0\u09cd\u09b7', 'bn')).toMatch(/Bogura/)   // as a letter with a dot below
    expect(places('ফরিদপুরে দুর্ঘটনা', 'bn')).toMatch(/Faridpur District/)
    expect(findGazetteerPlace('Faridpur District')?.coords.country).toBe('BD')
    expect(places('এটা ভোলা যাবে না', 'bn')).not.toMatch(/Bhola/)
  })

  it('Arabic: the other cities, and not the words among them', () => {
    const cases: [string, RegExp][] = [
      ['انفجار في الرياض', /Riyadh/], ['محادثات جدة بشأن السودان', /Jeddah/], ['أمطار في الإسكندرية', /Alexandria/],
      ['غارة على النبطية', /Nabatieh/], ['معارك في مأرب', /Marib/], ['اقتحام الخليل', /Hebron/], ['بيت لحم', /Bethlehem/],
      ['الضاحية الجنوبية لبيروت', /Dahieh/], ['مدينة 6 أكتوبر', /6th of October City/],
    ]
    for (const [text, want] of cases) expect(places(text, 'ar'), text).toMatch(want)
    const not: [string, RegExp][] = [
      ['جدة الطفل', /Jeddah/], ['الحضارة النبطية', /Nabatieh/], ['مآرب سياسية', /Marib/], ['سرت شائعات', /Sirte/],
      ['اللون الرمادي', /Ramadi/], ['مسقط رأسه', /Muscat/], ['سوسة النخيل', /Sousse/], ['الشيخ زايد بن سلطان', /Sheikh Zayed/],
      ['حرب 6 أكتوبر', /October City/], ['إبراهيم الخليل', /Hebron/],
    ]
    for (const [text, no] of not) expect(places(text, 'ar'), text).not.toMatch(no)
    expect(placesInText('Bethlehem, Pa., police said')).toEqual([])   // the American town stays out
  })

  it('Persian, Urdu, Nepali and Kazakh', () => {
    expect(places('انفجار در اراک', 'fa')).toMatch(/Arak/)
    expect(places('تاسیسات نطنز و فردو', 'fa')).toMatch(/Natanz.*Fordow/)
    expect(places('اعتراض در سقز', 'fa')).toMatch(/Saqqez/)
    expect(places('اقلیم کردستان عراق', 'fa')).not.toMatch(/Sanandaj/)
    expect(places('سوات میں دھماکہ', 'ur')).toMatch(/Swat/)
    expect(places('ریکو ڈک پر حملہ', 'ur')).toMatch(/Reko Diq/)
    expect(places('گاڑی راستے میں اٹک گئی', 'ur')).not.toMatch(/Attock/)
    expect(places('नेपालगञ्जमा आगलागी', 'ne')).toMatch(/Nepalgunj/)
    expect(places('भक्तपुरमा जात्रा', 'ne')).toMatch(/Bhaktapur/)
    expect(places('दमकल पुग्यो', 'ne')).not.toMatch(/Damak/)
    expect(places('Таразда жиын өтті', 'kk')).toMatch(/Taraz/)
    expect(places('әділет таразысы', 'kk')).not.toMatch(/Taraz/)
  })
})

describe('map sweep, Dec 8, 2026: towns the English news names', () => {
  it('finds them, in the right country', () => {
    const cases: [string, string][] = [
      ['Rocket hits building in Holon', 'IL'], ['Christmas in Nazareth', 'IL'], ['Drone strike on oil depot in Feodosia', 'UA'],
      ['Explosion near Arak heavy water reactor', 'IR'], ['Protests in Saqqez', 'IR'], ['Attack on Reko Diq mine camp', 'PK'],
      ['Floods in Simferopol', 'UA'], ['Kadyrov speaks in Chechnya', 'RU'], ['Storm hits Bavaria', 'DE'], ['Fire in Potsdam', 'DE'],
      ['Earthquake felt in Shinjuku', 'JP'], ['Shooting in Zapopan', 'MX'], ['Flooding in Osasco', 'BR'], ['Factory fire in Helwan', 'EG'],
      ['Body found on Kadıköy shore', 'TR'], ['Strike near Uman', 'UA'], ['Clashes in Bandarban', 'BD'], ['Market fire in Narsingdi', 'BD'],
    ]
    for (const [text, country] of cases) expect(findGazetteerPlace(text)?.coords.country, text).toBe(country)
  })

  it('leaves words and names alone', () => {
    for (const text of ['SWAT team storms building', 'She wore a silk sari', 'They drank arak at dinner']) {
      expect(placesInText(text), text).toEqual([])
    }
  })
})
