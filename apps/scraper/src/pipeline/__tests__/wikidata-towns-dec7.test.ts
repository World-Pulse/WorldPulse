/**
 * The bigger town list from Wikidata (pipeline/wikidata-towns.ts, Dec 7, 2026): recording first, no pin changes.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  strings: new Map<string, string>(),
  expires: new Map<string, number>(),
  hashes: new Map<string, Map<string, string>>(),
  zsets: new Map<string, Map<string, number>>(),
  lists: new Map<string, string[]>(),
}))

vi.mock('../../lib/redis', () => {
  const hash = (k: string) => { if (!h.hashes.has(k)) h.hashes.set(k, new Map()); return h.hashes.get(k)! }
  const zset = (k: string) => { if (!h.zsets.has(k)) h.zsets.set(k, new Map()); return h.zsets.get(k)! }
  const list = (k: string) => { if (!h.lists.has(k)) h.lists.set(k, []); return h.lists.get(k)! }
  const ops = {
    get: async (k: string) => h.strings.get(k) ?? null,
    set: async (k: string, v: string, ...args: unknown[]) => {
      if (args.includes('NX') && h.strings.has(k)) return null
      h.strings.set(k, v)
      const ex = args.indexOf('EX')
      if (ex >= 0) h.expires.set(k, Number(args[ex + 1]))
      return 'OK'
    },
    setex: async (k: string, _s: number, v: string) => { h.strings.set(k, v); return 'OK' },
    del: async (k: string) => (h.strings.delete(k) ? 1 : 0),
    exists: async (k: string) => (h.strings.has(k) ? 1 : 0),
    ttl: async (k: string) => (h.strings.has(k) ? 3600 : -2),
    hset: async (k: string, f: string, v: string) => { hash(k).set(f, v); return 1 },
    hget: async (k: string, f: string) => hash(k).get(f) ?? null,
    hgetall: async (k: string) => Object.fromEntries(hash(k)),
    hincrby: async (k: string, f: string, n: number) => { const m = hash(k); m.set(f, String(Number(m.get(f) ?? 0) + n)); return 1 },
    zincrby: async (k: string, n: number, m: string) => { const z = zset(k); z.set(m, (z.get(m) ?? 0) + n); return 1 },
    zrem: async (k: string, m: string) => (zset(k).delete(m) ? 1 : 0),
    zrevrange: async (k: string, from: number, to: number) => [...zset(k).entries()].sort((a, b) => b[1] - a[1]).slice(from, to + 1).flatMap(([m, s]) => [m, String(s)]),
    lpush: async (k: string, ...v: string[]) => { list(k).unshift(...v.reverse()); return list(k).length },
    ltrim: async (k: string, from: number, to: number) => { h.lists.set(k, list(k).slice(from, to + 1)); return 'OK' },
    expire: async () => 1,
  }
  const multi = () => {
    const queued: Array<() => Promise<unknown>> = []
    const tx: Record<string, unknown> = {
      exec: async () => { for (const q of queued) await q(); return [] },
    }
    for (const name of ['hincrby', 'expire', 'zincrby', 'lpush', 'ltrim'] as const) {
      tx[name] = (...args: unknown[]) => { queued.push(() => (ops[name] as (...a: unknown[]) => Promise<unknown>)(...args)); return tx }
    }
    return tx
  }
  return { redis: { ...ops, multi } }
})
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import {
  townKey, buildTownList, pickTown, findTownIn, answerParts, answerTown, parsePlaces, parseNames, townRows, parseCountry,
  parseSize, placesQuery, namesQuery, countryQuery, sizeQuery, townRecord, runTownChecks, refreshTownLists, countriesInOrder,
  checkCountryPin, checkEditorAnswer, knownToMap, kmBetween, bandsFrom, TOWNS_LIVE, __forTests, startTownLists, type TownRow,
} from '../wikidata-towns'

const RO: TownRow[] = [
  ['Q16898', 44.43, 26.1, 1_716_000, 'Bucharest|București'],
  ['Q193055', 45.05, 23.27, 320_000, 'Gorj County|Județul Gorj'],
  ['Q1066218', 45.05, 22.95, 7_000, 'Tismana'],
  ['Q900001', 46.1, 24.0, 9_000, 'Clinton'],
  ['Q900002', 47.1, 25.0, 8_000, 'Clinton'],
  ['Q900003', 45.6, 25.6, 12_000, 'Union'],
  ['Q900004', 45.3, 24.1, 6_000, 'Saint-Denis Nord'],
  ['Q900005', 44.9, 27.9, 15_000, 'Kafr Qasim'],
  ['Q900006', 45.9, 26.8, 11_000, 'Warren'],
  ['Q900007', 46.5, 26.9, 22_000, '东城|Dongcheng'],
]

beforeEach(() => {
  h.strings.clear(); h.expires.clear(); h.hashes.clear(); h.zsets.clear(); h.lists.clear()
  __forTests.stop()
  __forTests.pace(false)
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('townKey', () => {
  it('reads names as written, without accents, hyphens or full stops', () => {
    expect(townKey('București')).toBe('Bucuresti')
    expect(townKey('Bogotá')).toBe('Bogota')
    expect(townKey('Peña Blanca')).toBe('Peña Blanca')
    expect(townKey('Saint-Denis')).toBe('Saint Denis')
    expect(townKey('St. Louis')).toBe('St Louis')
    expect(townKey('Ma’alot–Tarshiha')).toBe("Ma'alot Tarshiha")
    expect(townKey('Łódź')).toBe('Lodz')
    // capitals count
    expect(townKey('Union')).not.toBe(townKey('union'))
    // other scripts as written: Cyrillic й stays й
    expect(townKey('Покровськ')).toBe('Покровськ')
    expect(townKey('Мирний')).toBe('Мирний')
  })
})

describe('buildTownList and pickTown', () => {
  const list = buildTownList(RO)

  it('keeps each name, a county without its last word, and no names written without spaces', () => {
    expect(list.byName.get('Tismana')?.[0]?.id).toBe('Q1066218')
    expect(list.byName.get('Bucuresti')?.[0]?.id).toBe('Q16898')
    expect(list.byName.get('Gorj County')?.[0]?.id).toBe('Q193055')
    expect(list.byName.get('Gorj')?.[0]).toMatchObject({ id: 'Q193055', area: true })
    expect(list.byName.get('Judetul Gorj')?.[0]?.id).toBe('Q193055')
    expect(list.byName.has('东城')).toBe(false)
    expect(list.byName.get('Dongcheng')?.[0]?.id).toBe('Q900007')
    expect(list.byCapitals.get('TISMANA')?.[0]?.id).toBe('Q1066218')
    expect(list.places).toBe(RO.length)
  })

  it('picks the only place of a name, or one with 5 times the people of the next; else none', () => {
    expect(pickTown(list.byName.get('Tismana')).town?.id).toBe('Q1066218')
    expect(pickTown(list.byName.get('Clinton'))).toEqual({ town: null, alike: 2 })
    expect(pickTown([{ id: 'a', lat: 0, lng: 0, people: 50_000, name: 'X' }, { id: 'b', lat: 1, lng: 1, people: 9_000, name: 'X' }]).town?.id).toBe('a')
    expect(pickTown(undefined)).toEqual({ town: null, alike: 0 })
  })
})

describe('findTownIn', () => {
  const list = buildTownList(RO)

  it('finds a town where a word says it is the place', () => {
    const look = findTownIn('Floods: three dead\nThree people died in Tismana on Sunday after the river rose.', list)
    expect(look.found).toMatchObject({ town: { id: 'Q1066218' }, written: 'Tismana', cue: 'in' })
    expect(findTownIn('Floods hit\nFlooding near Kafr Qasim cut the road.', list).found).toMatchObject({ town: { id: 'Q900005' }, cue: 'near' })
    expect(findTownIn('Inundații\nTrei morți în județ, la Tismana', list).found).toBeNull()   // "la" isn't one of the words
    expect(findTownIn('Inundaciones\nTres muertos en Tismana, Rumanía', list).found).toMatchObject({ cue: 'en' })
  })

  it('reads a dateline in capitals, a Turkish ending and a place word after the name', () => {
    expect(findTownIn('Floods kill three\nTISMANA, Romania (AP) — The river rose overnight.', list).found).toMatchObject({ town: { id: 'Q1066218' }, cue: 'dateline', written: 'TISMANA' })
    expect(findTownIn("Tismana'da sel: 3 ölü", list).found).toMatchObject({ town: { id: 'Q1066218' }, cue: "'da", written: 'Tismana' })
    expect(findTownIn('Storm damage\nRoads were closed across Gorj county.', list).found).toMatchObject({ town: { id: 'Q193055', area: true }, cue: 'across' })
    expect(findTownIn('Storm damage\nThe Gorj county council met.', list).found).toMatchObject({ town: { id: 'Q193055' }, cue: 'county' })
  })

  it('finds nothing where no word says it is the place, or the name is a word, a person or a place the map knows', () => {
    // no word of place
    expect(findTownIn('Tismana mayor resigns\nThe mayor said he would leave.', list).found).toBeNull()
    expect(findTownIn("Tismana's mayor resigns", list).found).toBeNull()
    // a word by itself
    expect(findTownIn('Strike\nWorkers in Union voted to strike.', list).found).toBeNull()
    // a person's name
    expect(findTownIn('Senate\nSenator Elizabeth Warren spoke in Congress.', list).found).toBeNull()
    expect(findTownIn('Rally\nA rally in Warren drew thousands.', list).found).toMatchObject({ town: { id: 'Q900006' } })
    // a place the map already goes by
    expect(findTownIn('Talks\nThe ministers met in Bucharest.', list, name => name === 'Bucharest').found).toBeNull()
    // lower case isn't the name
    expect(findTownIn('Fire\nA fire in tismana', list).found).toBeNull()
  })

  it("reads a word that also joins a name's words only after a word in lower case", () => {
    const brazil = buildTownList([['Q1750383', -27.06, -51.6, 7_000, 'Ouro'], ['Q174', -23.55, -46.63, 11_450_000, 'São Paulo']])
    // "Globo de Ouro" is the Golden Globes, "Copa do Brasil" a cup: no place
    expect(findTownIn("Globo de Ouro esnoba 'Feito Pipa'\nO filme ficou de fora do Globo de Ouro.", brazil).found).toBeNull()
    expect(findTownIn('Chuva\nO temporal atingiu a cidade de Ouro, no oeste.', brazil).found).toMatchObject({ town: { id: 'Q1750383' }, cue: 'de' })
    expect(findTownIn('Chuva\nDeslizamento perto de Ouro deixa feridos.', brazil).found).toMatchObject({ cue: 'perto de' })
    expect(findTownIn('Talks\nThe Bank of Tismana', list).found).toBeNull()
    expect(findTownIn('Talks\nThe mayor of Tismana resigned.', list).found).toMatchObject({ town: { id: 'Q1066218' }, cue: 'of' })
    expect(findTownIn('Banjir\nBanjir melanda di Tismana', list).found).toMatchObject({ cue: 'di' })
  })

  it('says when the name is several places, none much bigger', () => {
    const look = findTownIn('Crash\nA bus crashed near Clinton.', list)
    expect(look.found).toBeNull()
    expect(look.alike).toEqual({ written: 'Clinton', places: 2 })
  })

  it('reads a name as one place whatever joins its words, and the longest name first', () => {
    expect(findTownIn('Fire\nA fire in Saint-Denis Nord', list).found).toMatchObject({ town: { id: 'Q900004' }, written: 'Saint-Denis Nord' })
    expect(findTownIn('Fire\nA fire in Saint Denis Nord', list).found).toMatchObject({ town: { id: 'Q900004' } })
  })

  it("takes one word in Latin letters only where its capital means a name, and the name doesn't go on", () => {
    const us = buildTownList([
      ['Q1', 42.65, -73.75, 899_262, 'Capital District'], ['Q2', 34.0, -97.2, 10_146, 'Love County'],
      ['Q3', 47.49, -121.84, 2_269_675, 'King County'], ['Q4', 41.4, -87.4, 498_700, 'Lake County'],
      ['Q5', 29.2, -99.8, 15_217, 'Uvalde'], ['Q6', 33.3, -105.7, 7_679, 'Ruidoso'],
    ])
    // the start of a longer name
    expect(findTownIn('Κυρ. Μητσοτάκης\nΕλλάδας στο μήνυμα του πρωθυπουργού στο Capital Link', us).found).toBeNull()
    expect(findTownIn("Speech\nThe tribute in King Charles's speech", us).found).toBeNull()
    expect(findTownIn('Snow\nA storm in Lake Placid closed roads.', us).found).toBeNull()
    expect(findTownIn('Parade\nA parade in Uvalde Memorial Park drew families.', us).found).toBeNull()
    // A Headline In Title Case: the capital says nothing
    expect(findTownIn('Why Millions Are Falling In Love', us).found).toBeNull()
    expect(findTownIn('School Board Meets In Uvalde', us).found).toBeNull()
    // ...the same names where they are the place
    expect(findTownIn('School board meets\nThe board met in Uvalde on Tuesday.', us).found).toMatchObject({ town: { id: 'Q5' }, cue: 'in' })
    expect(findTownIn('Fire\nA fire near Ruidoso, New Mexico, forced evacuations.', us).found).toMatchObject({ town: { id: 'Q6' }, cue: 'near' })
    expect(findTownIn('Fire\nThe fire in Ruidoso Village spread.', us).found).toMatchObject({ town: { id: 'Q6' } })
    // what's left of an area's name without its last word is a word
    expect(findTownIn('Votes\nTurnout in Capital was high.', us).found).toBeNull()
    expect(findTownIn('Votes\nTurnout in Lake County was high.', us).found).toMatchObject({ town: { id: 'Q4' }, written: 'Lake County' })
  })

  it('reads Hindi, whose word of place comes after the name', () => {
    const india = buildTownList([['Q207064', 11.65, 78.16, 829_267, 'Salem|सेलम']])
    expect(findTownIn('सेलम में भारी बारिश', india).found).toMatchObject({ town: { id: 'Q207064' }, cue: 'में' })
    expect(findTownIn('सेलम की सड़कें', india).found).toBeNull()
  })
})

describe("the editor's answers", () => {
  const list = buildTownList(RO)

  it('reads the place and its country', () => {
    expect(answerParts('Tismana, Romania')).toEqual({ name: 'Tismana', country: 'RO' })
    expect(answerParts('Gimje, North Jeolla, South Korea')).toEqual({ name: 'Gimje', country: 'KR' })
    expect(answerParts('near Tismana (Gorj), Romania')).toEqual({ name: 'Tismana', country: 'RO' })
    expect(answerParts('Tismana and Targu Jiu, Romania')).toEqual({ name: 'Tismana', country: 'RO' })
    expect(answerParts('Romania')).toBeNull()
    expect(answerParts('world')).toBeNull()
    expect(answerParts('?')).toBeNull()
    expect(answerParts('Tismana, Atlantis')).toBeNull()
    // the editor's answers of Dec 7 that the gazetteer couldn't pin
    expect(answerParts('Didcot, UK')).toEqual({ name: 'Didcot', country: 'GB' })
    expect(answerParts('Stonehenge, England, UK')).toEqual({ name: 'Stonehenge', country: 'GB' })
    expect(answerParts('Gunungkidul, Indonesia')).toEqual({ name: 'Gunungkidul', country: 'ID' })
  })

  it('finds the town in the list', () => {
    expect(answerTown('Tismana, Romania', list).town?.id).toBe('Q1066218')
    expect(answerTown('Gorj County, Romania', list).town?.id).toBe('Q193055')
    expect(answerTown('Clinton, Romania', list)).toEqual({ town: null, alike: 2 })
    expect(answerTown('Nowhere, Romania', list)).toEqual({ town: null, alike: 0 })
    // a regency found without its last word
    const id = buildTownList([['Q12442', -7.98, 110.6, 747_161, 'Gunungkidul Regency|Kabupaten Gunungkidul']])
    expect(answerTown('Gunungkidul, Indonesia', id).town).toMatchObject({ id: 'Q12442', area: true })
  })
})

describe('the Wikidata queries and answers', () => {
  it('asks for a country by its code, Kosovo by its item, with its languages and people; and how many items it has', () => {
    expect(countryQuery('RO')).toContain('?country wdt:P297 "RO"')
    expect(countryQuery('RO')).toContain('?country wdt:P1082 ?pop')
    expect(countryQuery('XK')).toContain('VALUES ?country { wd:Q1246 }')
    expect(countryQuery('R"O')).toContain('"RO"')
    expect(sizeQuery('Q30')).toBe('SELECT (COUNT(*) AS ?n) WHERE { ?item wdt:P17 wd:Q30 }')
    expect(sizeQuery('x')).toContain('wd:Q0')
    expect(parseSize({ results: { bindings: [{ n: { type: 'literal', value: '2271846' } }] } })).toBe(2_271_846)
    expect(parseSize({})).toBeNull()
  })

  it("asks for the country's largest places, in the order written, then their names a few hundred at a time", () => {
    const q = placesQuery(['Q218', 'bad'], 5_000, 6_000)
    expect(q).toContain('hint:Query hint:optimizer "None"')
    expect(q).toContain('VALUES ?country { wd:Q218 }')
    // (a decimal, as the values are)
    expect(q).toContain('FILTER(?p >= "5000"^^xsd:decimal)')
    expect(q).toContain('LIMIT 6000')
    // from the country's items
    expect(q.indexOf('wdt:P17 ?country')).toBeLessThan(q.indexOf('wdt:P1082 ?p'))
    expect(q).not.toContain('rangeSafe')
    // a country with many items: from the places of the world with that many people
    const wide = placesQuery(['Q30'], 20_000, 20_000, true)
    expect(wide.indexOf('wdt:P1082 ?p')).toBeLessThan(wide.indexOf('wdt:P17 ?country'))
    expect(wide).toContain('?item wdt:P1082 ?p .\n  hint:Prior hint:rangeSafe true .\n  FILTER(?p >= "20000"^^xsd:decimal)')
    // the names apart: asked together, the service ran out of time even for a small country
    expect(q).not.toContain('rdfs:label')
    const n = namesQuery(['Q1066218', 'Q16898', 'x y'], ['en', 'mul', 'ro', 'x"y'])
    expect(n).toContain('VALUES ?item { wd:Q1066218 wd:Q16898 }')
    expect(n).toContain('FILTER(LANG(?name) IN ("en", "mul", "ro"))')
    expect(n).not.toContain('x"y')
  })

  it("reads the country's items, languages and people", () => {
    const json = { results: { bindings: [
      { country: { type: 'uri', value: 'http://www.wikidata.org/entity/Q218' }, codes: { type: 'literal', value: 'ro|mo' }, people: { type: 'literal', value: '19053815' } },
    ] } }
    expect(parseCountry(json)).toEqual({ qids: ['Q218'], langs: ['ro', 'mo'], people: 19_053_815 })
    expect(parseCountry({})).toEqual({ qids: [], langs: [], people: 0 })
  })

  it('reads the places and their names, the English name first, the most people first', () => {
    const uri = (q: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${q}` })
    const places = parsePlaces({ results: { bindings: [
      { item: uri('Q1066218'), people: { type: 'literal', value: '7000' }, coord: { type: 'literal', value: 'Point(22.951 45.0543)' } },
      { item: uri('Q16898'), people: { type: 'literal', value: '1716961.0' }, coord: { type: 'literal', value: 'Point(26.1025 44.4325)' } },
      { item: uri('Q3'), people: { type: 'literal', value: '6000' }, coord: { type: 'literal', value: 'Point(24 46)' } },
      // no point, no people, the same place twice: left out
      { item: uri('Q1'), people: { type: 'literal', value: '9000' } },
      { item: uri('Q2'), coord: { type: 'literal', value: 'Point(1 2)' } },
      { item: uri('Q16898'), people: { type: 'literal', value: '5' }, coord: { type: 'literal', value: 'Point(26 44)' } },
    ] } })
    expect(places.map(p => p.id)).toEqual(['Q1066218', 'Q16898', 'Q3'])
    const name = (q: string, value: string, lang: string) => ({ item: uri(q), name: { type: 'literal', value, 'xml:lang': lang } })
    const names = parseNames({ results: { bindings: [
      name('Q1066218', 'Comuna Tismana', 'ro'), name('Q1066218', 'Tismana', 'en'),
      name('Q16898', 'București', 'ro'), name('Q16898', 'București', 'mul'), name('Q16898', 'Bucharest', 'de'),
    ] } })
    // (asked in parts: each part's names are added)
    parseNames({ results: { bindings: [name('Q1066218', 'Tismana', 'mul')] } }, names)
    // Q3 has no name in the languages asked for: left out
    expect(townRows(places, names)).toEqual([
      ['Q16898', 44.4325, 26.1025, 1_716_961, 'București|Bucharest'],
      ['Q1066218', 45.0543, 22.951, 7_000, 'Tismana|Comuna Tismana'],
    ])
  })
})

describe('townRecord', () => {
  const list = buildTownList(RO)
  const now = new Date('2026-12-07T17:00:00Z')

  it('records the town a story pinned at its country would have, and how far from its pin', () => {
    const { record, count } = townRecord({ via: 'intake', id: 's1', title: 'Floods: three dead', cc: 'RO', text: 'Floods: three dead\nThree people died in Tismana.', pinned: 'Romania' }, 'RO', list, now)
    expect(count).toBe('intake_found')
    expect(record).toMatchObject({ via: 'intake', id: 's1', cc: 'RO', now: 'Romania', to: 'Tismana', q: 'Q1066218', pp: 7_000, cue: 'in' })
    expect(record!.km).toBe(kmBetween({ lat: 44.43, lng: 26.1 }, { lat: 45.05, lng: 22.95 }))
    expect(record!.km).toBeGreaterThan(200)
  })

  it("records the editor's town, and counts what it can't place", () => {
    const found = townRecord({ via: 'editor', id: 's2', title: 'Flood', said: 'Tismana, Romania', pinned: null }, 'RO', list, now)
    expect(found).toMatchObject({ count: 'editor_found', record: { to: 'Tismana', cue: 'editor', said: 'Tismana, Romania' } })
    expect(townRecord({ via: 'editor', id: 's3', title: 'Crash', said: 'Clinton, Romania' }, 'RO', list, now))
      .toMatchObject({ count: 'editor_alike', record: { to: null, alike: 2 } })
    expect(townRecord({ via: 'editor', id: 's4', title: 'Crash', said: 'Nowhere, Romania' }, 'RO', list, now)).toEqual({ record: null, count: 'editor_not_found' })
  })

  it('counts a story with no town in it', () => {
    expect(townRecord({ via: 'intake', id: 's5', title: 'Romania budget', cc: 'RO', text: 'Romania budget\nThe government passed it.' }, 'RO', list, now))
      .toEqual({ record: null, count: 'intake_nothing' })
  })
})

describe('the checks, once a minute', () => {
  const now = new Date('2026-12-07T17:00:00Z')

  it('keeps lists of at most 50,000 places in all in memory, the least recently used let go first', async () => {
    __forTests.start()
    const rows = (n: number, q: number): TownRow[] => Array.from({ length: n }, (_, i) => [`Q${q + i}`, 45, 23, 6_000 + i, `Placeton${q + i}`])
    h.strings.set('wdtowns:v1:US', JSON.stringify({ rows: rows(20_000, 1_000_000) }))
    h.strings.set('wdtowns:v1:CN', JSON.stringify({ rows: rows(20_000, 2_000_000) }))
    h.strings.set('wdtowns:v1:IN', JSON.stringify({ rows: rows(15_000, 3_000_000) }))
    h.strings.set('wdtowns:v1:RO', JSON.stringify({ rows: RO }))
    for (const cc of ['US', 'CN', 'RO', 'IN']) checkCountryPin({ id: cc, title: 'News', body: 'Nothing', countryCode: cc, name: null })
    await runTownChecks(now)
    // 55,010 places held after India's: the United States' let go (the least recently used)
    expect([...__forTests.lists.keys()]).toEqual(['CN', 'RO', 'IN'])
  })

  it('takes no checks until started (the tests of other parts, and a process that never started it)', () => {
    checkCountryPin({ id: 's1', title: 'Floods', body: 'in Tismana', countryCode: 'RO', name: 'Romania' })
    expect(__forTests.waiting).toHaveLength(0)
  })

  it('takes only stories pinned at their country, and answers that name a place in a country', () => {
    __forTests.start()
    checkCountryPin({ id: 's1', title: 'Floods', body: 'in Tismana', countryCode: 'RO', name: 'Romania' })
    checkCountryPin({ id: 's2', title: 'Floods', body: 'in Tismana', countryCode: 'RO', name: 'Craiova' })
    checkCountryPin({ id: 's3', title: 'Floods', body: 'in Tismana', countryCode: null, name: null })
    checkEditorAnswer({ id: 's4', title: 'Floods' }, 'Tismana, Romania')
    checkEditorAnswer({ id: 's5', title: 'Floods' }, 'world')
    expect(__forTests.waiting.map(c => c.id)).toEqual(['s1', 's4'])
  })

  it("wants the list of a country it has none for, and records what a country's list finds", async () => {
    __forTests.start()
    checkCountryPin({ id: 's1', title: 'Floods: three dead', body: 'Three people died in Tismana.', countryCode: 'RO', name: 'Romania' })
    expect(await runTownChecks(now)).toBe(0)
    expect(h.zsets.get('wdtowns:v1:wanted')?.get('RO')).toBe(1)
    expect(h.hashes.get('wdtowns:v1:counts:2026-12-07')?.get('intake_no_list')).toBe('1')

    h.strings.set('wdtowns:v1:RO', JSON.stringify({ at: now.toISOString(), rows: RO }))
    __forTests.missing.clear()
    checkCountryPin({ id: 's1', title: 'Floods: three dead', body: 'Three people died in Tismana.', countryCode: 'RO', name: 'Romania' })
    checkEditorAnswer({ id: 's2', title: 'Floods' }, 'Tismana, Romania')
    expect(await runTownChecks(now)).toBe(2)
    const records = (h.lists.get('wdtowns:v1:shadow') ?? []).map(r => JSON.parse(r))
    expect(records.map(r => [r.via, r.id, r.to])).toEqual([['editor', 's2', 'Tismana'], ['intake', 's1', 'Tismana']])
    expect(h.hashes.get('wdtowns:v1:counts:2026-12-07')?.get('intake_found')).toBe('1')
    expect(h.hashes.get('wdtowns:v1:counts:2026-12-07')?.get('editor_found')).toBe('1')
    expect(__forTests.waiting).toHaveLength(0)
  })

  it('changes no pin while recording', () => {
    expect(TOWNS_LIVE).toBe(false)
  })
})

describe('asking for the lists', () => {
  const now = new Date('2026-12-07T17:00:00Z')
  const uri = (q: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${q}` })
  const place = (q: string, people: number) => ({ item: uri(q), people: { type: 'literal', value: String(people) }, coord: { type: 'literal', value: 'Point(22.95 45.05)' } })
  const country = (q: string, people?: number) => ({ results: { bindings: [{ country: uri(q), codes: { type: 'literal', value: 'ro' },
    ...(people ? { people: { type: 'literal', value: String(people) } } : {}) }] } })
  const size = (n: number) => ({ results: { bindings: [{ n: { type: 'literal', value: String(n) } }] } })
  /** Which ask a query is */
  const askOf = (q: string) => q.includes('wdt:P37 ') ? 'country' : q.includes('COUNT(*)') ? 'size' : q.includes('rdfs:label') ? 'names' : 'places'
  /**
   * The service: the country (Romania, or `people` set), how many items it has (`items`), its places, and the names of
   * the places asked for (each named after its item)
   */
  const answers = (places: unknown, status = 200, items = 1_000, people?: number) => vi.fn(async (url: string) => {
    if (status !== 200) return new Response('no', { status, headers: { 'retry-after': '7200' } })
    const q = decodeURIComponent(url.split('query=')[1] ?? '')
    const ask = askOf(q)
    const body = ask === 'country' ? country('Q218', people)
      : ask === 'size' ? size(items)
        : ask === 'names'
          ? { results: { bindings: [...q.matchAll(/wd:(Q\d+)/g)].map(m => ({ item: uri(m[1]!), name: { type: 'literal', value: m[1] === 'Q1066218' ? 'Tismana' : `Town ${m[1]}`, 'xml:lang': 'en' } })) } }
          : places
    return new Response(JSON.stringify(body), { status: 200 })
  })
  const queries = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.map(c => decodeURIComponent(String(c[0]).split('query=')[1] ?? ''))
  const asks = (fetchMock: ReturnType<typeof vi.fn>) => queries(fetchMock).map(askOf)

  it('reads the world\'s places in bands of people, from the smallest asked for', () => {
    expect(bandsFrom(5_000)).toEqual([[5_000, 7_000], [7_000, 10_000], [10_000, 18_000], [18_000, 30_000], [30_000, 60_000], [60_000, undefined]])
    expect(bandsFrom(18_000)).toEqual([[18_000, 30_000], [30_000, 60_000], [60_000, undefined]])
    expect(bandsFrom(60_000)).toEqual([[60_000, undefined]])
  })

  it('waits after each ask twice as long as it took, at least five seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    __forTests.pace(true)
    h.zsets.set('wdtowns:v1:wanted', new Map([['RO', 5]]))
    const service = answers({ results: { bindings: [place('Q1066218', 7_000)] } })
    const starts: number[] = []
    // the places take 4 seconds, the other asks none
    const fetchMock = vi.fn(async (url: string, init?: unknown) => {
      starts.push(Date.now())
      if (askOf(decodeURIComponent(url.split('query=')[1] ?? '')) === 'places') await new Promise(r => setTimeout(r, 4_000))
      return service(url, init)
    })
    vi.stubGlobal('fetch', fetchMock)
    const run = refreshTownLists(now)
    await vi.advanceTimersByTimeAsync(30_000)
    expect((await run)[0]).toMatchObject({ cc: 'RO', places: 1 })
    const gaps = starts.slice(1).map((t, i) => t - starts[i]!)
    // country → size: 5 s; size → places: 5 s; places (4 s) → names: 4 s of asking, then 8 s of waiting
    expect(gaps).toEqual([5_000, 5_000, 12_000])
  })

  it('orders the countries: the most wanted without a list, then the oldest lists', () => {
    const day = 86_400_000
    const t = now.getTime()
    const meta = { FR: { at: new Date(t - 40 * day).toISOString() }, DE: { at: new Date(t - 35 * day).toISOString() }, IT: { at: new Date(t - 2 * day).toISOString() } }
    expect(countriesInOrder([['RO', 9], ['IT', 5], ['UA', 3], ['bad', 2]], meta, t)).toEqual(['RO', 'UA', 'FR', 'DE'])
  })

  it('asks for the most wanted country, keeps its list and writes the status', async () => {
    h.zsets.set('wdtowns:v1:wanted', new Map([['RO', 5], ['MD', 2], ['UA', 1]]))
    const fetchMock = answers({ results: { bindings: [place('Q1066218', 7_000)] } })
    vi.stubGlobal('fetch', fetchMock)
    const results = await refreshTownLists(now)
    expect(results.map(r => [r.cc, r.places, r.error])).toEqual([['RO', 1, undefined]])
    expect(asks(fetchMock)).toEqual(['country', 'size', 'places', 'names'])
    // a country with few items: its places read from its items
    expect(queries(fetchMock)[2]).not.toContain('rangeSafe')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }]
    expect(url.startsWith('https://query.wikidata.org/sparql?format=json&query=')).toBe(true)
    expect(init.headers['User-Agent']).toBe('WorldPulse/1.0 (https://world-pulse.io)')
    expect(JSON.parse(h.strings.get('wdtowns:v1:RO')!).rows).toEqual([['Q1066218', 45.05, 22.95, 7_000, 'Tismana']])
    expect(h.zsets.get('wdtowns:v1:wanted')?.has('RO')).toBe(false)
    expect(h.zsets.get('wdtowns:v1:wanted')?.has('MD')).toBe(true)
    const status = JSON.parse(h.strings.get('wdtowns:v1:status')!)
    expect(status).toMatchObject({ live: false, lists: 1, places: 1, wanted: { MD: 2, UA: 1 }, fails: [], today: { list_kept: 1 } })
    expect(status.last.map((l: { cc: string }) => l.cc)).toEqual(['RO'])
    expect(h.strings.has('wdtowns:v1:lock')).toBe(false)
  })

  it('asks for the names of many places a few hundred at a time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    h.zsets.set('wdtowns:v1:wanted', new Map([['RO', 5]]))
    const fetchMock = answers({ results: { bindings: Array.from({ length: 300 }, (_, i) => place(`Q${1000 + i}`, 900_000 - i)) } })
    vi.stubGlobal('fetch', fetchMock)
    const run = refreshTownLists(now)
    await vi.advanceTimersByTimeAsync(5_000)
    expect((await run)[0]).toMatchObject({ cc: 'RO', places: 300 })
    expect(asks(fetchMock)).toEqual(['country', 'size', 'places', 'names', 'names'])
    const rows = JSON.parse(h.strings.get('wdtowns:v1:RO')!).rows as TownRow[]
    expect(rows).toHaveLength(300)
    expect(rows[0]).toEqual(['Q1000', 45.05, 22.95, 900_000, 'Town Q1000'])
  })

  it('stops asking for an hour or as long as told when refused, and a failed country waits', async () => {
    h.zsets.set('wdtowns:v1:wanted', new Map([['RO', 5], ['MD', 2]]))
    vi.stubGlobal('fetch', answers(null, 429))
    const results = await refreshTownLists(now)
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ cc: 'RO', places: 0, people: 5_000, error: 'HTTP 429', step: 'country', status: 429, said: 'no' })
    expect(h.strings.has('wdtowns:v1:pause')).toBe(true)
    expect(h.expires.get('wdtowns:v1:pause')).toBe(7_200)
    expect(h.strings.get('wdtowns:v1:wait4:RO')).toBe('HTTP 429')
    expect(h.expires.get('wdtowns:v1:wait4:RO')).toBe(3_600)
    // paused: nothing asked
    const again = vi.fn()
    vi.stubGlobal('fetch', again)
    expect(await refreshTownLists(now)).toEqual([])
    expect(again).not.toHaveBeenCalled()
    const status = JSON.parse(h.strings.get('wdtowns:v1:status')!)
    expect(status.fails).toHaveLength(1)
    expect(status.fails[0]).toMatchObject({ cc: 'RO', step: 'country', why: 'HTTP 429', said: 'no' })
    expect(status.today).toMatchObject({ list_failed: 1 })
  })

  it('reads the places of a country with many items from the places with enough people, none bigger than the country', async () => {
    h.zsets.set('wdtowns:v1:wanted', new Map([['US', 5]]))
    // "Southeast Asia", in the United States' list with 684 million people
    const fetchMock = answers({ results: { bindings: [place('Q11708', 684_414_205), place('Q60', 8_804_190), place('Q65', 3_898_747)] } }, 200, 2_271_846, 340_110_988)
    vi.stubGlobal('fetch', fetchMock)
    expect((await refreshTownLists(now))[0]).toMatchObject({ cc: 'US', places: 2, byPeople: true })
    // a band of people at a time, from 5,000 up
    expect(asks(fetchMock)).toEqual(['country', 'size', 'places', 'places', 'places', 'places', 'places', 'places', 'names'])
    expect(queries(fetchMock)[2]).toContain('hint:Prior hint:rangeSafe true')
    expect(queries(fetchMock)[2]).toContain('FILTER(?p >= "5000"^^xsd:decimal)\n  FILTER(?p < "7000"^^xsd:decimal)')
    expect(queries(fetchMock)[7]).toContain('FILTER(?p >= "60000"^^xsd:decimal)\n  ?item wdt:P17 ?country')
    expect(JSON.parse(h.strings.get('wdtowns:v1:US')!).rows.map((r: TownRow) => r[0])).toEqual(['Q60', 'Q65'])
    expect(JSON.parse(h.hashes.get('wdtowns:v1:meta')!.get('US')!)).toMatchObject({ places: 2, items: 2_271_846, byPeople: true })
    expect(JSON.parse(h.strings.get('wdtowns:v1:status')!).last).toEqual([expect.objectContaining({ cc: 'US', places: 2, byPeople: true })])
  })

  /** The service: the country and its size answer (`items`), the places fail after `ms` (Date moved on) with `failure` */
  const placesFail = (ms: number, failure: () => Response, items: number) => vi.fn(async (url: string) => {
    const q = decodeURIComponent(url.split('query=')[1] ?? '')
    if (askOf(q) === 'country') return new Response(JSON.stringify(country('Q30')), { status: 200 })
    if (askOf(q) === 'size') return new Response(JSON.stringify(size(items)), { status: 200 })
    vi.setSystemTime(Date.now() + ms)
    return failure()
  })

  it('asks for bigger places only after the places read from those with enough people ran out of time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    h.zsets.set('wdtowns:v1:wanted', new Map([['US', 5]]))
    vi.stubGlobal('fetch', placesFail(65_000, () => new Response('upstream request timeout', { status: 504 }), 2_271_846))
    const results = await refreshTownLists(now)
    expect(results[0]).toMatchObject({ cc: 'US', error: 'HTTP 504', step: 'places by people', said: 'upstream request timeout' })
    expect(results[0]!.ms).toBeGreaterThanOrEqual(65_000)
    expect(h.hashes.get('wdtowns:v1:size3')?.get('US')).toBe('18000')
    expect(h.expires.get('wdtowns:v1:wait4:US')).toBe(6 * 3_600)
    expect(h.strings.has('wdtowns:v1:pause')).toBe(false)
    // (nothing read to keep: the places failed)
    expect(h.strings.has('wdtowns:v1:found4:US')).toBe(false)
    // the next time, bigger places only
    h.strings.delete('wdtowns:v1:wait4:US')
    const fetchMock = answers({ results: { bindings: [place('Q60', 8_000_000)] } }, 200, 2_271_846)
    vi.stubGlobal('fetch', fetchMock)
    await refreshTownLists(now)
    expect(queries(fetchMock)[2]).toContain('FILTER(?p >= "18000"^^xsd:decimal)\n  FILTER(?p < "30000"^^xsd:decimal)')
    expect(asks(fetchMock)).toEqual(['country', 'size', 'places', 'places', 'places', 'names'])
  })

  it('takes a timeout the same way; read from the country\'s items, the same size; an error that came quickly: the service busy, an hour', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] })
    const refresh = async () => { const run = refreshTownLists(now); await vi.advanceTimersByTimeAsync(60_000); return run }
    h.zsets.set('wdtowns:v1:wanted', new Map([['US', 5]]))
    vi.stubGlobal('fetch', placesFail(75_000, () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }) }, 2_271_846))
    expect((await refresh())[0]).toMatchObject({ cc: 'US', error: 'timed out', step: 'places by people' })
    expect(h.hashes.get('wdtowns:v1:size3')?.get('US')).toBe('18000')

    // read from the country's own items: the same size (bigger places don't make its items fewer), in bands of people
    // next time, an hour later
    h.strings.clear(); h.expires.clear(); h.hashes.clear()
    vi.stubGlobal('fetch', placesFail(65_000, () => new Response('upstream request timeout', { status: 504 }), 40_000))
    expect((await refresh())[0]).toMatchObject({ cc: 'US', error: 'HTTP 504', step: 'places' })
    expect(h.hashes.get('wdtowns:v1:size3')?.get('US')).toBeUndefined()
    expect(h.hashes.get('wdtowns:v1:bands3')?.get('US')).toBe('1')
    expect(h.expires.get('wdtowns:v1:wait4:US')).toBe(3_600)
    h.strings.delete('wdtowns:v1:wait4:US')
    const again = answers({ results: { bindings: [place('Q60', 8_000_000)] } }, 200, 40_000)
    vi.stubGlobal('fetch', again)
    expect((await refresh())[0]).toMatchObject({ cc: 'US', places: 1, byPeople: true })
    expect(asks(again)).toEqual(['country', 'size', 'places', 'places', 'places', 'places', 'places', 'places', 'names'])

    // a quick 503, asked twice more (5, then 30 seconds later): busy again, an hour
    h.strings.clear(); h.expires.clear(); h.hashes.clear()
    h.zsets.set('wdtowns:v1:wanted', new Map([['US', 5]]))
    const busy = placesFail(2_000, () => new Response('busy', { status: 503 }), 2_271_846)
    vi.stubGlobal('fetch', busy)
    expect((await refresh())[0]).toMatchObject({ cc: 'US', error: 'HTTP 503', step: 'places by people' })
    expect(asks(busy)).toEqual(['country', 'size', 'places', 'places', 'places'])
    expect(h.hashes.get('wdtowns:v1:size3')?.get('US')).toBeUndefined()
    expect(h.expires.get('wdtowns:v1:wait4:US')).toBe(3_600)
  })

  it('asks again after an answer garbled on the way; if it stays garbled, the next try asks only for the names left', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    h.zsets.set('wdtowns:v1:wanted', new Map([['US', 5]]))
    const service = answers({ results: { bindings: Array.from({ length: 300 }, (_, i) => place(`Q${1000 + i}`, 900_000 - i)) } })
    // the second ask for names comes back cut off, three times (the United States' names, Dec 7 evening)
    let names = 0
    const garbled = vi.fn(async (url: string, init?: unknown) => {
      if (askOf(decodeURIComponent(url.split('query=')[1] ?? '')) === 'names' && names++ >= 1) {
        return new Response('{"head":{"vars":["item","name"]},"results":{"bindings":[{"item":', { status: 200 })
      }
      return service(url, init)
    })
    vi.stubGlobal('fetch', garbled)
    let run = refreshTownLists(now)
    await vi.advanceTimersByTimeAsync(60_000)
    expect((await run)[0]).toMatchObject({ cc: 'US', error: 'not JSON', step: 'names', status: 0 })
    expect(asks(garbled)).toEqual(['country', 'size', 'places', 'names', 'names', 'names', 'names'])
    // lost on the way, no fault of the country's: an hour, with the places and the first 250 names kept
    expect(h.expires.get('wdtowns:v1:wait4:US')).toBe(3_600)
    expect(h.expires.get('wdtowns:v1:found4:US')).toBe(6 * 3_600)
    const kept = JSON.parse(h.strings.get('wdtowns:v1:found4:US')!)
    expect(kept).toMatchObject({ people: 5_000, asked: 250, langs: ['en', 'mul', 'ro'] })
    expect(kept.places).toHaveLength(300)
    expect(kept.names).toHaveLength(250)
    expect(h.strings.has('wdtowns:v1:US')).toBe(false)

    // the next try: the 50 names left, nothing else asked
    h.strings.delete('wdtowns:v1:wait4:US')
    const fetchMock = answers({ results: { bindings: [] } })
    vi.stubGlobal('fetch', fetchMock)
    run = refreshTownLists(now)
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await run)[0]).toMatchObject({ cc: 'US', places: 300, kept: true })
    expect(asks(fetchMock)).toEqual(['names'])
    expect(queries(fetchMock)[0]).toContain('wd:Q1250 ')
    expect(queries(fetchMock)[0]).not.toContain('wd:Q1249 ')
    const rows = JSON.parse(h.strings.get('wdtowns:v1:US')!).rows as TownRow[]
    expect(rows).toHaveLength(300)
    expect(rows[0]).toEqual(['Q1000', 45.05, 22.95, 900_000, 'Town Q1000'])
    expect(rows[299]).toEqual(['Q1299', 45.05, 22.95, 899_701, 'Town Q1299'])
    expect(h.strings.has('wdtowns:v1:found4:US')).toBe(false)
    expect(JSON.parse(h.strings.get('wdtowns:v1:status')!).last).toEqual([expect.objectContaining({ cc: 'US', places: 300, kept: true })])
  })

  it("lets go of a run's lock left by the process before it (stopped mid-run by a deploy) when it starts", async () => {
    vi.useFakeTimers()
    h.strings.set('wdtowns:v1:lock', '1')
    startTownLists()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.strings.has('wdtowns:v1:lock')).toBe(false)
  })

  it('reads the places again when those kept were read for another size', async () => {
    h.zsets.set('wdtowns:v1:wanted', new Map([['RO', 5]]))
    h.strings.set('wdtowns:v1:found4:RO', JSON.stringify({ people: 18_000, qids: ['Q218'], langs: ['en'], items: 10, byPeople: false, places: [], asked: 0, names: [] }))
    const fetchMock = answers({ results: { bindings: [place('Q1066218', 7_000)] } })
    vi.stubGlobal('fetch', fetchMock)
    expect((await refreshTownLists(now))[0]).toMatchObject({ cc: 'RO', places: 1 })
    expect(asks(fetchMock)).toEqual(['country', 'size', 'places', 'names'])
    expect(h.strings.has('wdtowns:v1:found4:RO')).toBe(false)
  })

  it('asks once more after a quick 502, and keeps the list when the second ask is answered', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    h.zsets.set('wdtowns:v1:wanted', new Map([['RO', 5]]))
    const service = answers({ results: { bindings: [place('Q1066218', 7_000)] } })
    let names = 0
    const fetchMock = vi.fn(async (url: string, init?: unknown) => {
      if (askOf(decodeURIComponent(url.split('query=')[1] ?? '')) === 'names' && names++ === 0) return new Response('<html>502 Bad Gateway</html>', { status: 502 })
      return service(url, init)
    })
    vi.stubGlobal('fetch', fetchMock)
    const run = refreshTownLists(now)
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await run)[0]).toMatchObject({ cc: 'RO', places: 1 })
    expect(asks(fetchMock)).toEqual(['country', 'size', 'places', 'names', 'names'])
    expect(JSON.parse(h.strings.get('wdtowns:v1:status')!).fails).toEqual([])
  })
})

describe('knownToMap', () => {
  it('knows the gazetteer and the countries', () => {
    expect(knownToMap('Paris')).toBe(true)
    expect(knownToMap('Romania')).toBe(true)
    expect(knownToMap('Tismana')).toBe(false)
  })
})
