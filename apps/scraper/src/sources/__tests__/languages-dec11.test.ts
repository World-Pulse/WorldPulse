/**
 * Place names in 14 more languages (Dec 11, 2026), before their first feeds (Dec 12 and 13; Devon, Dec 8, 7:45 PM ET: "No
 * it's ok, 10 per day until Sunday deadline"): Zulu, Kyrgyz, Tajik, Tatar, Divehi, Greenlandic, Northern Sami, Bashkir,
 * Occitan, Turkmen, Chechen, Afrikaans, Xhosa and Scottish Gaelic (pipeline/local-names.ts). The examples are the
 * headlines their feeds carried on Dec 9 (Scottish Gaelic's feed doesn't answer this workspace: its examples are written
 * from the language's own names). Tetum, Crimean Tatar and Nigerian Pidgin wait: their codes are three letters and a
 * report's language is CHAR(2) in the database.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: {} }))

const { inferGeo } = await import('../news-rss')
const { LOCAL_NAMES, withLocalNames, nguniPlain } = await import('../../pipeline/local-names')

const outlet = (language: string, countryCode: string) =>
  ({ id: 'no-pin', defaultLat: 0, defaultLng: 0, defaultLocation: 'x', countryCode, language }) as never
const where = (title: string, language: string, countryCode: string) => inferGeo(title, '', outlet(language, countryCode))

const NEW = ['zu', 'ky', 'tg', 'tt', 'dv', 'kl', 'se', 'ba', 'oc', 'tk', 'ce', 'af', 'xh', 'gd']

describe('place names in 14 more languages, Dec 11', () => {
  it('has a list for each, two-letter codes as the feed file takes', () => {
    for (const language of NEW) {
      expect(LOCAL_NAMES[language], language).toBeDefined()
      expect(LOCAL_NAMES[language]!.length, language).toBeGreaterThan(10)
      expect(language, language).toMatch(/^[a-z]{2}$/)
    }
    // Greenlandic has its own list now, not Danish's
    expect(LOCAL_NAMES.kl).not.toBe(LOCAL_NAMES.da)
  })

  it('reads the names as their headlines write them, with their endings', () => {
    const cases: Array<[string, string, string, RegExp]> = [
      // [headline (Dec 9), language, outlet's country, place found]
      ['Сауд өнүктүрүү фондунун колдоосу менен Бишкек жана Чүйдө 14 мектеп курулат', 'ky', 'KG', /^(?:Bishkek|Saudi Arabia)$/],
      ['Ошто заманбап онкологиялык борбор куруу пландалууда', 'ky', 'KG', /^Osh$/],
      ['Адылбек Касымалиев иш сапары менен Москвага келди', 'ky', 'KG', /^Moscow/],
      ['Казанда Яңа ел утларын 11 декабрьдә яндырачаклар', 'tt', 'RU', /^Kazan$/],
      ['Өфөлә 13 шыршы баҙары асыла', 'ba', 'RU', /^Ufa$/],
      ['Аз шаҳрдории Душанбе гуфтанд', 'tg', 'TJ', /^Dushanbe$/],
      ['Эмомалӣ Раҳмон дар Лаос', 'tg', 'TJ', /^Laos$/],
      ['Нохчийчохь наркологашкара лазархойн тептарш схьадехна полицино', 'ce', 'RU', /^Chechnya$/],
      ['Парижехь лаьцна хилла ММА-н латархо', 'ce', 'RU', /^Paris/],
      ['Aşgabatdaky içerki migrantlar ýaşaýan sebitlerine ugradylýar', 'tk', 'TM', /^Ashgabat$/],
      ['NATO-da Russiýanyň wehimlerine nähili jogap bermelidigi barada ylalaşyk ýok', 'tk', 'TM', /^Russia$/],
      ['Danmarkimi navianartorsiortitsisinnaaneq aarlerinarsigaluttuinnarpoq', 'kl', 'GL', /^Denmark$/],
      ['Nuummi ataatsimiinneq', 'kl', 'GL', /^Nuuk$/],
      ['Biilalihkohisvuohta Kárášjogas', 'se', 'NO', /^Finnmark$/],
      ['Deaivva­dedje buriid čikčii­guin Ruoŧas', 'se', 'NO', /^Sweden$/],
      ['ސަން ސިޔާމްގެ ހަރަދުގައި ހުޅުމާލޭގައި މިސްކިތެއް އިމާރާތް ކުރަނީ', 'dv', 'MV', /^Malé$/],
      ['ރާއްޖެ މަތީގައި ތޫފާނުގެ އަސަރު 18 ގަޑިއިރަށް ދެމިގެންދާނެ', 'dv', 'MV', /^Maldives$/],
      ['Kuqashwe izikhulu ukubhekana nenkinga yamanzi eThekwini', 'zu', 'ZA', /^Durban$/],
      ['UMashaba ugcine elithathile iGoli abelibanga noZille', 'zu', 'ZA', /^Johannesburg$/],
      ['Kubhekwe izigidigidi kwezokuvakasha eKZN', 'zu', 'ZA', /^KwaZulu-Natal$/],
      ['Ingozi eMonti', 'xh', 'ZA', /^Eastern Cape$/],
      ['Snikhete vir Wes-Kaap voorspel', 'af', 'ZA', /^Western Cape$/],
      ['Rusland val Oekraïne weer aan', 'af', 'ZA', /^(?:Russia|Ukraine)$/],
      ['Catalonha adòpta una lei de memòria democratica', 'oc', 'FR', /^(?:Catalonia|Spain)$/],
      ['Manifestacion a Tolosa', 'oc', 'FR', /^Toulouse$/],
      ['Tubaist air an rathad ann an Glaschu', 'gd', 'GB', /^Glasgow$/],
      ['Taghadh ann an Dùn Èideann', 'gd', 'GB', /^Edinburgh$/],
    ]
    for (const [title, language, cc, place] of cases) {
      expect(where(title, language, cc).locationName ?? '', `${language}: ${title}`).toMatch(place)
    }
  })

  it('reads a country in its own words', () => {
    expect(withLocalNames('Suopma ja Norga eaba leat ráđđádallan – Norggas leat goit ráhkkananbarggut jođus', 'se')).toMatch(/Finland.*Norway.*Norway/)
    expect(withLocalNames('Боснин а, Герцеговинан кхело сацам бина ГIалгIайчуьра вахархо Оьрсийчоьне', 'ce')).toMatch(/Bosnia.*Ingushetia.*Russia/)
    expect(withLocalNames('Кытай россиялеләр өчен визасыз керү тәртибен озайтты', 'tt')).toContain('China')
    expect(withLocalNames('Башҡорт балы Рәсәйҙә иң яҡшыһы тип танылды', 'ba')).toContain('Russia')
    expect(withLocalNames('Ҷопон ба Тоҷикистон барои маҷмааи ташхиси тиббии сайёр $2,1 млн медиҳад', 'tg')).toMatch(/Japan.*Tajikistan/)
    expect(withLocalNames('Hytaý bilen Eýranyň söwdasy Merkezi Aziýanyň üstünden geçýär', 'tk')).toMatch(/China.*Iran/)
    expect(withLocalNames('Pentagon: ABŞ-nyň başga bir uçary', 'tk')).toContain('United States')
    expect(withLocalNames('އިންޑިއާގެ އެހީ', 'dv')).toContain('India')
    expect(withLocalNames('Angutip timaa Schweizimi nassaarineqartoq', 'kl')).toContain('Switzerland')
  })

  it('takes a Nguni prefix off a name first, and leaves a lowercase word alone', () => {
    expect(nguniPlain('nenkinga yamanzi eThekwini')).toBe('nenkinga yamanzi Thekwini')
    expect(nguniPlain('imeya yeTheku; yaseGoli; kwi-ANC; neBangladesh')).toBe('imeya Theku; Goli; ANC; Bangladesh')
    // "igoli" is a goal in football, not Johannesburg
    expect(withLocalNames('Ushaye igoli lokuqala', 'zu')).not.toContain('Johannesburg')
  })

  it('reads a name through the soft hyphens Ávvir writes inside words', () => {
    expect(withLocalNames('Ohce dearvvašvuođa­guovddáža ássi Guovda­geainnus', 'se')).toContain('Finnmark')
  })

  it("doesn't read the samples' look-alike words as places", () => {
    // Norway's school-application portal; a Bashkir folk band; the cricket ground in Gqeberha; Gauteng's Heidelberg
    expect(where('Vejolaš ohcat go Vigo-portála rahpasa ođđajagimánus', 'se', 'NO').countryCode).not.toBe('ES')
    expect(where('AY YOLA төркөмө донъя йондоҙо менән бергә яңы йыр яҙҙырған', 'ba', 'RU').countryCode).not.toBe('NG')
    expect(where("UMzantsi Afrika udibana neBangladesh eSt George's Park", 'xh', 'ZA').locationName).not.toBe('George')
    expect(where('Laaste sigaret in Heidelberg', 'af', 'ZA').countryCode).toBe('ZA')
    // a name inside a longer word, or a place that only starts the same
    expect(withLocalNames('Ошол күнү', 'ky')).not.toContain('Osh')
    expect(withLocalNames('Самарканд шаарында', 'ky')).not.toContain('Samara')
    expect(withLocalNames('Салауат Юлаев исемендәге', 'ba')).not.toContain('Salavat')
    expect(withLocalNames('Toer deur Suid-Amerika', 'af')).not.toContain('United States')
    expect(withLocalNames('Girona sámeskuvlla viđat luohká', 'se')).toContain('Kiruna')
  })
})
