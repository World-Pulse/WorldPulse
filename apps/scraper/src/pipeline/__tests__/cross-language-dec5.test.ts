/**
 * One story across languages (Dec 5, 2026; Devon: "The China tunnel fire appears twice in the top 5, once in English
 * (56 outlets) and once in Spanish (26 outlets). One event is being split into two stories by language."). The
 * headlines below are the two stories' own, as WorldPulse read them that day.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'), set: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { isSameStory, storyWords, translatedStoryWords, titleMatchIds, addRecentTitle, RecentTitles, storiesToJoin } = await import('../correlate')
const { inEnglishWords, crossLanguage, lexiconConflicts } = await import('../cross-language')
import type { CorrelationCandidate, StoryMember, JoinStats } from '../correlate'

const now = new Date('2026-12-05T12:00:00Z')
let n = 0
function report(title: string, language: string, over: Partial<CorrelationCandidate> = {}): CorrelationCandidate {
  n++
  return {
    id: `r${n}`, title, category: 'disaster', severity: 'high', source_id: `outlet${n}.example`, location_name: 'China',
    lat: null, lng: null, published_at: now.toISOString(), reliability_score: 0.7, tags: [], language, ...over,
  }
}

describe('headlines in English words (cross-language.ts)', () => {
  it('puts the words of the news in English and leaves names, places and digits as written', () => {
    expect(inEnglishWords('Incendio en un túnel deja 26 muertos en China', 'es')).toBe('fire en un tunnel deja 26 killed en China')
    expect(inEnglishWords('Chine : l’incendie d’un camion dans un tunnel autoroutier fait 26 morts', 'fr'))
      .toBe('Chine : l’fire d’un truck dans un tunnel highway fait 26 killed')
    expect(inEnglishWords('Incêndio em túnel causa 26 mortos no leste da China', 'pt')).toBe('fire em tunnel causa 26 killed no leste da China')
    expect(inEnglishWords('Brand im Tunnel in China: 26 Tote', 'de')).toBe('fire im tunnel in China: 26 killed')
    expect(inEnglishWords('Incendio in una galleria in Cina, 26 morti', 'it')).toBe('fire in una tunnel in China, 26 killed')
  })

  it('gives English headlines one word for each thing, and their compound numbers in digits', () => {
    expect(inEnglishWords('Blaze in China expressway tunnel leaves 26 dead', 'en')).toBe('fire in China highway tunnel leaves 26 killed')
    expect(inEnglishWords('Twenty-six killed in fire at tunnel in China\'s Fujian province', 'en')).toBe('26 killed in fire at tunnel in China\'s Fujian province')
  })

  it('reads numbers in words, nationalities and phrases', () => {
    expect(inEnglishWords('Cinco empleados mueren en un incidente en un centro de investigación nuclear ruso', 'es'))
      .toBe('5 workers killed en un incidente en un research center nuclear Russian')
    expect(inEnglishWords('Alto el fuego en Gaza', 'es')).toBe('ceasefire en Gaza')
    expect(inEnglishWords('Cessez-le-feu à Gaza', 'fr')).toBe('ceasefire à Gaza')
    expect(inEnglishWords('EE.UU. fusiló a Nidal Hasan por la masacre de Fort Hood', 'es')).toBe('US executed firing squad a Nidal Hasan por la massacre de Fort Hood')
  })

  it('knows its languages, and lists no word as two things in one language', () => {
    expect(crossLanguage('es ')).toBe('es')
    expect(crossLanguage('EN')).toBe('en')
    expect(crossLanguage('ru')).toBeNull()
    expect(crossLanguage(null)).toBeNull()
    expect(lexiconConflicts()).toEqual([])
  })
})

describe('the translated look (isSameStory)', () => {
  const english = [
    'Highway tunnel fire in China kills 26, state media reports',
    'China tunnel fire kills 26',
    'Truck fire in China highway tunnel kills 26 people',
    'Blaze in China expressway tunnel kills 26 trapped motorists',
  ]
  const others: Array<[string, string]> = [
    ['Incendio en un túnel deja 26 muertos en China', 'es'],
    ['Incendio de un camión en un túnel de una autopista causa 26 muertos en China', 'es'],
    ['Chine : au moins 26 morts après un incendie dans un tunnel autoroutier', 'fr'],
    ['Incêndio em túnel rodoviário na China deixa ao menos 26 mortos', 'pt'],
  ]

  it('finds Fujian\'s tunnel fire one story in English, Spanish, French and Portuguese', () => {
    for (const [title, lang] of others) {
      const matched = english.filter(e => isSameStory(report(title, lang), report(e, 'en')))
      expect(matched.length, `${title} matched ${matched.join(' | ')}`).toBeGreaterThanOrEqual(2)
    }
  })

  it('says so in its look', () => {
    const look: { name?: string } = {}
    expect(isSameStory(report(others[0]![0], 'es'), report(english[1]!, 'en'), { look: look as never })).toBe(true)
    expect(look.name).toBe('translated')
  })

  it('finds the execution of Fort Hood\'s shooter and the Russian nuclear centre\'s deaths across languages', () => {
    const us = { category: 'security', location_name: 'United States' }
    expect(isSameStory(report('EE.UU. fusiló a Nidal Hasan por la masacre de Fort Hood', 'es', us),
      report('Fort Hood shooter Nidal Hasan executed by firing squad', 'en', us))).toBe(true)
    const ru = { location_name: 'Russia' }
    expect(isSameStory(report('Cinco empleados mueren en un incidente en un centro de investigación nuclear ruso', 'es', ru),
      report('Five employees killed in incident at Russian nuclear research center', 'en', ru))).toBe(true)
  })

  it('keeps two events apart: another country, another toll, another kind of place', () => {
    const es = report('Incendio en un túnel deja 26 muertos en China', 'es')
    expect(isSameStory(es, report('Tunnel fire kills 3 in Norway', 'en', { location_name: 'Norway' }))).toBe(false)
    expect(isSameStory(es, report('Factory fire kills 26 in Bangladesh', 'en', { location_name: 'Bangladesh' }))).toBe(false)
    expect(isSameStory(report('Incendio en una fábrica deja 5 muertos en México', 'es', { location_name: 'Mexico' }),
      report('China tunnel fire kills 26', 'en'))).toBe(false)
    // a ceasefire is no fire
    expect(isSameStory(report('Alto el fuego en Gaza tras 26 días de combates', 'es', { location_name: 'Gaza', category: 'conflict' }),
      report('Fire in Gaza kills 26 after strikes', 'en', { location_name: 'Gaza', category: 'conflict' }))).toBe(false)
  })

  it('is only for two languages: two headlines in one language are read word for word, as before', () => {
    const a = report('Incendio en un túnel deja 26 muertos en China', 'es')
    const b = report('Mueren 26 personas tras incendiarse un camión dentro de un túnel chino', 'es')
    expect(isSameStory(a, b)).toBe(isSameStory({ ...a, language: null }, { ...b, language: null }))
    // and an English pair is untouched by the English words
    expect(isSameStory(report('China tunnel fire kills 26', 'en'), report('Blaze in expressway tunnel leaves 26 dead in China', 'en')))
      .toBe(isSameStory(report('China tunnel fire kills 26', 'en', { language: null }), report('Blaze in expressway tunnel leaves 26 dead in China', 'en', { language: null })))
  })

  it('reads a language it doesn\'t know as before', () => {
    expect(translatedStoryWords('Пожар в тоннеле', 'ru')).toBeNull()
    expect(isSameStory(report('Пожар в тоннеле в Китае: 26 погибших', 'ru'), report('China tunnel fire kills 26', 'en'))).toBe(false)
    expect([...storyWords('China tunnel fire kills 26')].sort()).toEqual(['#26', '@CN', 'fir', 'kill', 'tunnel'])
  })
})

describe('the headline search across languages (titleMatchIds)', () => {
  it('finds the English reports for a Spanish one, and the Spanish ones for an English one', () => {
    const titles = new RecentTitles()
    const translated = new RecentTitles()
    const at = Date.now()
    for (const [id, title, lang] of [
      ['en1', 'Highway tunnel fire in China kills 26, state media reports', 'en'],
      ['en2', 'China tunnel fire kills 26', 'en'],
      ['es1', 'Incendio en un túnel deja 26 muertos en China', 'es'],
      ['fr1', 'Chine : au moins 26 morts après un incendie dans un tunnel autoroutier', 'fr'],
      ['other', 'Parliament passes budget for 2027', 'en'],
    ] as const) addRecentTitle(id, title, lang, at - 60_000, titles, translated)
    const es = titleMatchIds({ id: 'new-es', title: 'Incendio de un camión en un túnel de una autopista causa 26 muertos en China', language: 'es' }, at, titles, translated)
    expect(es).toEqual(expect.arrayContaining(['en1', 'en2', 'es1', 'fr1']))
    expect(es).not.toContain('other')
    const en = titleMatchIds({ id: 'new-en', title: 'Truck fire in China highway tunnel kills 26 people', language: 'en' }, at, titles, translated)
    expect(en).toEqual(expect.arrayContaining(['en1', 'en2', 'es1', 'fr1']))
    // a report in a language the file doesn't read searches as before
    expect(titleMatchIds({ id: 'new-ru', title: 'China tunnel fire kills 26 people', language: 'ru' }, at, titles, translated))
      .toEqual(titleMatchIds({ id: 'new-ru', title: 'China tunnel fire kills 26 people', language: null }, at, titles, translated))
  })
})

describe('stories told in two languages, joined (storiesToJoin)', () => {
  const member = (story: string, title: string, language: string): StoryMember => ({ ...report(title, language), story })
  const noPause = async () => {}

  it('joins the English and the Spanish story of one event, and nothing else', async () => {
    const members = [
      member('EN', 'Highway tunnel fire in China kills 26, state media reports', 'en'),
      member('EN', 'China tunnel fire kills 26', 'en'),
      member('EN', 'Truck fire in China highway tunnel kills 26 people', 'en'),
      member('ES', 'Incendio en un túnel deja 26 muertos en China', 'es'),
      member('ES', 'Incendio de un camión en un túnel de una autopista causa 26 muertos en China', 'es'),
      member('ES', 'Chine : au moins 26 morts après un incendie dans un tunnel autoroutier', 'fr'),
      member('OTHER', 'Factory fire kills 26 in Bangladesh', 'en'),
      member('OTHER', 'Bangladesh factory blaze leaves 26 dead', 'en'),
      member('OTHER', 'Dhaka factory fire: 26 killed', 'en'),
    ]
    expect(await storiesToJoin(members, 2, noPause)).toEqual([['EN', 'ES']])
  })

  it('leaves two stories in the same language to the word-for-word look, and asks two matches', async () => {
    const same = [
      member('A', 'China tunnel fire kills 26', 'en'), member('A', 'Highway tunnel fire in China kills 26', 'en'),
      member('B', 'Truck fire in China highway tunnel kills 26 people', 'en'), member('B', 'China highway tunnel blaze kills 26', 'en'),
    ]
    expect(await storiesToJoin(same, 2, noPause)).toEqual([])
    const one = [
      member('EN', 'China tunnel fire kills 26', 'en'), member('EN', 'Parliament passes budget', 'en'),
      member('ES', 'Incendio en un túnel deja 26 muertos en China', 'es'), member('ES', 'Otra noticia del día sobre economía', 'es'),
    ]
    expect(await storiesToJoin(one, 2, noPause)).toEqual([])
    expect(await storiesToJoin(one, 1, noPause)).toEqual([['EN', 'ES']])
  })
})

/**
 * The joining pass's first run (Dec 5, 6:08 PM ET) joined the tunnel fire and left the Fort Hood execution two
 * stories: its English one (149 outlets) and one of Portuguese and French reports (18 outlets), #6 of the day.
 * The headlines below are the two stories' own, with the times WorldPulse read them (UTC).
 */
describe('the joining pass reads the biggest stories first (Dec 5 evening)', () => {
  const noPause = async () => {}
  let k = 0
  const member = (story: string, size: number, at: string, title: string, language: string): StoryMember => ({
    id: `m${++k}`, title, category: 'security', severity: 'high', source_id: `site${k}.example`, location_name: 'United States',
    lat: null, lng: null, published_at: `2026-12-${at}:00Z`, reliability_score: 0.7, tags: [], language, story, size,
  })
  const english: Array<[string, string, string]> = [
    ['05T21:50', 'EEUU ejecutó por fusilamiento a Nidal Hasan, autor de la masacre de Fort Hood', 'es'],
    ['05T21:50', 'Nidal Hasan: Erschießungskommando richtet Fort-Hood-Attentäter hin', 'de'],
    ['05T21:52', 'Pelotão de fuzilamento executa Nidal Hasan em Fort Hood', 'pt'],
    ['05T21:52', 'Estados Unidos ejecuta por fusilamiento a Nidal Hasan, primera ejecución militar de este tipo desde 1961', 'es'],
    ['05T22:14', 'Fort Hood shooter Nidal Hasan executed by firing squad', 'en'],
    ['05T22:30', 'Army firing squad executes Nidal Hasan for fatally shooting 13 at Fort Hood in 2009', 'en'],
    ['05T22:30', 'Fort Hood shooter Nidal Hasan executed by US Army firing squad', 'en'],
    ['05T22:36', 'EE.UU. fusila al autor de la matanza en base militar de Texas en 2009: su primera ejecución militar en 65 años', 'es'],
    ['05T22:40', 'U.S. Military Executes Fort Hood Shooter by Firing Squad', 'en'],
    ['05T22:42', 'US Army executes Fort Hood shooter Nidal Hasan by firing squad', 'en'],
    ['05T22:43', 'EE. UU. fusila a Nidal Hasan, autor de una matanza en 2009 en una base militar en Texas', 'es'],
    ['05T23:10', 'Witnesses Describe Fort Hood Shooter Nidal Hasan’s Final Moments Before Execution', 'en'],
  ]
  const portuguese: Array<[string, string, string]> = [
    ['04T21:18', 'Suprema Corte dos EUA autoriza execução por fuzilamento de autor de massacre em base militar', 'pt'],
    ['05T07:54', "Nidal Hasan fusillé par l'armée américaine, une première depuis 1945", 'fr'],
    ['05T10:07', "Exécution de Nidal Hasan : pourquoi l'armée américaine n'a jamais fusillé un condamné à mort depuis 1961 ?", 'fr'],
    ['05T14:07', 'Quem é Nidal Hasan, ex-major que deve ser o 1º militar fuzilado pelas Forças Armadas dos EUA desde 1945', 'pt'],
    ['05T18:57', 'Exército dos EUA se prepara para executar por fuzilamento Nidal Hasan', 'pt'],
    ['05T19:51', 'Exército dos EUA executa por fuzilamento autor de ataque à base militar', 'pt'],
    ['05T19:51', 'EUA executa por fuzilamento ex-major Nidal Hasan, que matou 13 pessoas', 'pt'],
    ['05T21:20', 'Le soldat Nidal Hasan a été fusillé par un peloton militaire au Texas, une première pour l’armée américaine depuis le précédent désastreux de 1945', 'fr'],
    ['05T21:53', 'Autor de ataque contra militares norte-americanos executado por fuzilamento', 'pt'],
    ['05T21:53', 'Pelotão de fuzilamento executa autor de ataque contra base militar', 'pt'],
    ['05T21:53', 'Fuzilamento de Nidal Hasan é o primeiro nos EUA desde a 2ª Guerra Mundial', 'pt'],
  ]

  it('joins Fort Hood\'s Portuguese and French story to its English one', async () => {
    const members = [
      ...english.map(([at, t, l]) => member('FORT-HOOD', 237, at, t, l)),
      ...portuguese.map(([at, t, l]) => member('FUZILAMENTO', 28, at, t, l)),
    ]
    const stats: JoinStats = { stories: 0, members: 0, candidatePairs: 0, comparisons: 0, capped: false, pairs: 0 }
    expect(await storiesToJoin(members, 2, noPause, { stats })).toEqual([['FORT-HOOD', 'FUZILAMENTO']])
    expect(stats).toMatchObject({ stories: 2, members: 23, candidatePairs: 1, capped: false, pairs: 1 })
    // pairs of reports in one language, or sharing fewer than 3 words, aren't compared
    expect(stats.comparisons).toBeLessThan(english.length * portuguese.length / 2)
  })

  it('compares the biggest stories first, so a run that reaches its limit has joined those', async () => {
    const members = [
      member('small-en', 3, '05T10:00', 'Bridge collapse in Peru kills 9 people', 'en'),
      member('small-en', 3, '05T10:05', 'Peru bridge collapse kills 9', 'en'),
      member('small-es', 4, '05T10:10', 'Colapso de un puente en Perú deja 9 muertos', 'es'),
      member('small-es', 4, '05T10:20', 'Perú: 9 muertos por el colapso de un puente', 'es'),
      ...english.slice(4, 8).map(([at, t, l]) => member('big-en', 237, at, t, l)),
      ...portuguese.slice(1, 7).map(([at, t, l]) => member('big-pt', 28, at, t, l)),
    ]
    const stats: JoinStats = { stories: 0, members: 0, candidatePairs: 0, comparisons: 0, capped: false, pairs: 0 }
    const pairs = await storiesToJoin(members, 2, noPause, { maxComparisons: 4, stats })
    expect(pairs[0]).toEqual(['big-en', 'big-pt'])
    expect(stats.capped).toBe(true)
    // with room for every comparison, both pairs
    expect(await storiesToJoin(members, 2, noPause)).toEqual([['big-en', 'big-pt'], ['small-en', 'small-es']])
  })

  it('joins two stories in the same languages when their reports in different languages are one story', async () => {
    const members = [
      member('A', 40, '05T10:00', 'Highway tunnel fire in China kills 26, state media reports', 'en'),
      member('A', 40, '05T10:30', 'Incendio en un túnel deja 26 muertos en China', 'es'),
      member('B', 20, '05T11:00', 'China tunnel fire kills 26', 'en'),
      member('B', 20, '05T11:10', 'Incendio de un camión en un túnel de una autopista causa 26 muertos en China', 'es'),
    ]
    // until Dec 5's evening two stories in the same languages (here English and Spanish) weren't compared at all
    expect(await storiesToJoin(members, 2, noPause)).toEqual([['A', 'B']])
  })
})

/**
 * The F-16 down near the Strait of Hormuz (Dec 5, 2026, evening): 100 outlets in English and 31 in Spanish, two
 * stories, #2 and #4 of the day. The Spanish headlines' words for a fighter ("caza"), its pilot ("piloto"), the strait
 * ("estrecho de Ormuz"), crashing ("se estrelló"), coming down ("cae", "derribo") and friendly fire ("fuego amigo")
 * weren't read in English; 1 of 23 Spanish headlines matched one of 23 English ones, 22 do now.
 */
describe('the F-16 down near Hormuz in English and Spanish', () => {
  const noPause = async () => {}
  let k = 0
  const member = (story: string, title: string, language: string): StoryMember => ({
    id: `h${++k}`, title, category: 'conflict', severity: 'high', source_id: `hz${k}.example`, location_name: 'Strait of Hormuz',
    lat: null, lng: null, published_at: '2026-12-05T10:00:00Z', reliability_score: 0.7, tags: [], language, story, size: 30,
  })
  const english = [
    'US F-16 fighter jet goes down near Strait of Hormuz',
    'US fighter jet crashes near Strait of Hormuz, pilot rescued — WSJ',
    'F-16 downed near Strait of Hormuz, pilot rescued',
    'Iran says US fighter jet downed by friendly fire near Strait of Hormuz',
  ]
  const spanish = [
    'Un caza F-16 de EE.UU. es estrelló en el estrecho de Ormuz y un dron naval rescató al piloto',
    'Avión de combate F-16 de EU cae en el estrecho de Ormuz; rescatan al piloto',
    'Irán atribuye a fuego amigo el derribo de un caza F-16 de EE UU cerca de Ormuz',
    'Piloto de F-16 de EE.UU. rescatado tras caer su avión cerca del Estrecho de Ormuz',
  ]

  it('reads the Spanish words of the story in English', () => {
    expect(inEnglishWords('Un caza F-16 se estrelló en el estrecho de Ormuz', 'es')).toBe('Un fighter F-16 crash en el Strait of Hormuz')
    expect(inEnglishWords('Irán atribuye a fuego amigo el derribo de un caza F-16 de EE UU', 'es')).toBe('Iran atribuye a friendly fire el downed de un fighter F-16 de US')
    expect(inEnglishWords('F-16 fighter jet goes down over Hormuz', 'en')).toBe('F-16 fighter plane downed over Hormuz')
    expect(inEnglishWords('Un pilote américain de F-16 secouru après un crash près du détroit d’Ormuz', 'fr'))
      .toBe('Un pilot American de F-16 rescue après un crash près du Strait of Hormuz')
    expect(lexiconConflicts()).toEqual([])
  })

  it('finds each Spanish headline the English story\'s, and joins the two stories', async () => {
    for (const title of spanish) {
      const matched = english.filter(e => isSameStory(member('ES', title, 'es'), member('EN', e, 'en')))
      expect(matched.length, `${title} matched ${matched.join(' | ')}`).toBeGreaterThanOrEqual(1)
    }
    const members = [...english.map(t => member('EN', t, 'en')), ...spanish.map(t => member('ES', t, 'es'))]
    expect(await storiesToJoin(members, 2, noPause)).toEqual([['EN', 'ES']])
  })

  it('leaves other stories with those words apart', () => {
    const pairs: Array<[string, string]> = [
      ['Cae la bolsa de Madrid un 3% por la guerra comercial', 'US stocks go down 3% as tech shares fall'],
      ['Un caza F-16 de EE.UU. se estrelló en el estrecho de Ormuz', 'Iran seizes oil tanker in Strait of Hormuz'],
      ['Rescatan a 12 mineros atrapados en una mina de Perú', 'Pilot rescued after F-16 crash near Iran'],
      ['Piloto de Fórmula 1 sufre un accidente en Mónaco', 'F-16 pilot rescued after crash near Hormuz'],
      ['Irán amenaza con cerrar el estrecho de Ormuz', 'US fighter jet crashes near Strait of Hormuz, pilot rescued'],
    ]
    for (const [es, en] of pairs) expect(isSameStory(member('A', es, 'es'), member('B', en, 'en')), `${es} | ${en}`).toBe(false)
  })
})
