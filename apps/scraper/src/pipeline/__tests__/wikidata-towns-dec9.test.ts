/**
 * The bigger town list's first 58 records, read by hand (Dec 9, 2026): 29 right, 5 likely right, 7 at the right
 * province or the next district, 12 wrong and 5 left without a town. The fixes here are for the wrong and the
 * unpinned, each tried on the stories that showed it: parts of the world wider than a town out of the lists ("Southeast
 * Asia", "Central Asia", "North India"), a town and its municipality one place (Kallithea, Chalandri, Sânnicolau
 * Mare), "the Justice Department" and "Sanders, Warren rule out..." no longer places, and no town for a sports story
 * (Chelsea's players read as Chelsea, London).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  strings: new Map<string, string>(),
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
    hincrby: async (k: string, f: string, n: number) => { const m = hash(k); m.set(f, String(Number(m.get(f) ?? 0) + n)); return 1 },
    zincrby: async (k: string, n: number, m: string) => { const z = zset(k); z.set(m, (z.get(m) ?? 0) + n); return 1 },
    lpush: async (k: string, ...v: string[]) => { list(k).unshift(...v.reverse()); return list(k).length },
    ltrim: async (k: string, from: number, to: number) => { h.lists.set(k, list(k).slice(from, to + 1)); return 'OK' },
    expire: async () => 1,
  }
  const multi = () => {
    const queued: Array<() => Promise<unknown>> = []
    const tx: Record<string, unknown> = { exec: async () => { for (const q of queued) await q(); return [] } }
    for (const name of ['hincrby', 'expire', 'zincrby', 'lpush', 'ltrim'] as const) {
      tx[name] = (...args: unknown[]) => { queued.push(() => (ops[name] as (...a: unknown[]) => Promise<unknown>)(...args)); return tx }
    }
    return tx
  }
  return { redis: { ...ops, multi } }
})
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
const pg = vi.hoisted(() => ({ raw: vi.fn(async (_sql: string, _b: unknown[]) => ({ rowCount: 1 })) }))
vi.mock('../../lib/postgres', () => ({ db: { raw: pg.raw } }))
const re = vi.hoisted(() => ({ reindexLater: vi.fn() }))
vi.mock('../reindex', () => ({ reindexLater: re.reindexLater }))

import {
  wideRegion, buildTownList, pickTown, findTownIn, answerTown, runTownChecks, checkCountryPin, checkEditorAnswer, moveStoryPin,
  SAME_PLACE_KM, TOWNS_LIVE, __forTests, type TownRow,
} from '../wikidata-towns'

beforeEach(() => {
  h.strings.clear(); h.hashes.clear(); h.zsets.clear(); h.lists.clear()
  __forTests.stop()
  __forTests.pace(false)
  __forTests.live(false)
  pg.raw.mockClear()
  re.reindexLater.mockClear()
})

describe('parts of the world wider than a town', () => {
  it("are a continent with a direction, a region of the world by name, or a direction and the country's name, that big", () => {
    expect(wideRegion('Southeast Asia', 684_414_205, 'IN')).toBe(true)
    expect(wideRegion('Southeast Asia', 684_414_205, 'CN')).toBe(true)
    expect(wideRegion('Central Asia', 80_072_970, 'CN')).toBe(true)
    expect(wideRegion('North India', 504_196_432, 'IN')).toBe(true)
    expect(wideRegion('Sub-Saharan Africa', 1_150_000_000)).toBe(true)
    expect(wideRegion('Latin America', 660_000_000, 'BR')).toBe(true)
    expect(wideRegion('Middle East', 400_000_000, 'IR')).toBe(true)
    expect(wideRegion('South Africa', 62_000_000, 'LS')).toBe(true)
    expect(wideRegion('Asia', 9_000, 'PE')).toBe(true)
  })

  it('are never a province or a state, whatever its name starts with', () => {
    expect(wideRegion('Western Australia', 2_900_000, 'AU')).toBe(false)
    expect(wideRegion('South Australia', 1_800_000, 'AU')).toBe(false)
    expect(wideRegion('West Bengal', 91_276_115, 'IN')).toBe(false)
    expect(wideRegion('East Java', 41_000_000, 'ID')).toBe(false)
    expect(wideRegion('Northern Ireland', 1_900_000, 'GB')).toBe(false)
    expect(wideRegion('Caribbean Netherlands', 30_000, 'NL')).toBe(false)
    // without the country, only the names of the world's regions count
    expect(wideRegion('North India', 504_196_432)).toBe(false)
  })

  it("no longer pin India's stories on Southeast Asia or North India (the records of Dec 9)", () => {
    const IN: TownRow[] = [
      ['Q1058785', 27.0, 79.0, 504_196_432, 'North India|उत्तर भारत'],
      ['Q11708', 13.0, 105.0, 684_414_205, 'Southeast Asia|दक्षिण पूर्व एशिया'],
      ['Q1356', 22.57, 88.36, 91_276_115, 'West Bengal|पश्चिम बंगाल'],
    ]
    // (without the country's code only the world's regions go: "North India" stays)
    const before = buildTownList(IN)
    const after = buildTownList(IN, Date.now(), 'IN')
    expect(before.byName.has('Southeast Asia')).toBe(false)
    expect(before.byName.has('दक्षिण पूर्व एशिया')).toBe(false)
    const english = 'Four in five developers in Southeast Asia and India now work under AI usage limits, Agoda finds\nThe survey asked developers how they work.'
    expect(findTownIn(english, after).found).toBeNull()
    const hindi = 'तूफान ‘कानी’ का कहर, 120 की रफ्तार से चलेंगी हवाएं; उत्तर भारत में कोहरा व ठंड का डबल अटैक'
    expect(findTownIn(hindi, before).found?.town.name).toBe('North India')
    expect(findTownIn(hindi, after).found).toBeNull()
    expect(after.byName.get('West Bengal')?.[0]?.id).toBe('Q1356')
  })
})

describe('a town and its municipality, one place', () => {
  // the items' points as Wikidata gives them (Dec 9): each municipality 0.25 and 1.8 km from its town
  const GR: TownRow[] = [
    ['Q21622408', 37.9522, 23.7008, 100_641, 'Kallithea Municipality|Δήμος Καλλιθέας'],
    ['Q478518', 37.95, 23.7, 97_616, 'Kallithea|Καλλιθέα Αττικής|Καλλιθέα'],
    ['Q992265', 38.0167, 23.8, 77_102, 'Chalandri|Χαλάνδρι'],
    ['Q21622200', 38.0328, 23.8, 74_192, 'Chalandri Municipality|Δήμος Χαλανδρίου'],
  ]
  const list = buildTownList(GR, Date.now(), 'GR')

  it("pins the editor's Kallithea and Chalandri at the town, by its own name", () => {
    expect(answerTown('Kallithea, Greece', list)).toEqual({ town: expect.objectContaining({ id: 'Q478518', name: 'Kallithea' }), alike: 2 })
    expect(answerTown('Chalandri, Greece', list)).toEqual({ town: expect.objectContaining({ id: 'Q992265', name: 'Chalandri' }), alike: 2 })
    expect(findTownIn('Τροχαίο στην Καλλιθέα μεταξύ δύο οχημάτων', list).found?.town.id).toBe('Q478518')
  })

  it('pins Sânnicolau Mare, which Wikidata has twice at one point', () => {
    const ro = buildTownList([['Q837161', 46.0722, 20.6294, 10_627, 'Sânnicolau Mare'], ['Q16898603', 46.0722, 20.6294, 10_627, 'Sânnicolau Mare']], Date.now(), 'RO')
    expect(pickTown(ro.byName.get('Sannicolau Mare'))).toEqual({ town: expect.objectContaining({ id: 'Q837161' }), alike: 2 })
  })

  it('still pins nothing where the places of a name are far apart (Rusk County, Texas and Wisconsin)', () => {
    const us = buildTownList([['Q110773', 32.11, -94.76, 52_214, 'Rusk County'], ['Q500861', 45.48, -91.14, 14_188, 'Rusk County']], Date.now(), 'US')
    expect(answerTown('Rusk County, United States', us)).toEqual({ town: null, alike: 2 })
    expect(SAME_PLACE_KM).toBeLessThanOrEqual(25)
  })

  it('keeps a county over a small town of its name inside it', () => {
    expect(pickTown([
      { id: 'county', lat: 45.05, lng: 23.27, people: 320_000, name: 'Gorj County', area: true },
      { id: 'town', lat: 45.1, lng: 23.3, people: 6_000, name: 'Gorj' },
    ]).town?.id).toBe('county')
  })
})

describe('names that are not the place', () => {
  it('reads "the Justice Department" as an office, and "the Gironde department" as a place', () => {
    const list = buildTownList([['Q2456850', 41.74, -87.83, 12_600, 'Justice'], ['Q12526', 44.83, -0.57, 1_600_000, 'Gironde']])
    expect(findTownIn('US says Chinese CEO diverted Nvidia AI chips\nThe allegations are part of an indictment by the Justice Department on Tuesday.', list).found).toBeNull()
    expect(findTownIn('Floods\nRivers rose across the Gironde department on Sunday.', list).found).toMatchObject({ town: { id: 'Q12526' }, cue: 'department' })
  })

  it('reads "Sanders, Warren rule out..." at a line\'s start as two people, and a dateline as a dateline', () => {
    const list = buildTownList([
      ['Q490734', 47.68, -114.97, 12_400, 'Sanders County'],
      ['Q3037', 27.71, 85.32, 1_442_271, 'Kathmandu'],
      ['Q1066218', 45.05, 22.95, 7_000, 'Tismana'],
    ])
    expect(findTownIn('Without AOC, US progressives can’t find presidential candidate\nSanders, Warren rule out another White House run, leaving the field open.', list).found).toBeNull()
    expect(findTownIn('Floods in the valley\nKathmandu, Dec 8 (RSS): rivers rose overnight across the valley.', list).found).toMatchObject({ town: { id: 'Q3037' }, cue: 'dateline' })
    expect(findTownIn('Floods kill three\nTismana, Romania — the river rose overnight and three people died.', list).found).toMatchObject({ town: { id: 'Q1066218' }, cue: 'dateline' })
    expect(findTownIn('Floods kill three\nTISMANA, Romania (AP) — The river rose overnight.', list).found).toMatchObject({ town: { id: 'Q1066218' }, cue: 'dateline' })
  })
})

describe('sports stories', () => {
  const now = new Date('2026-12-09T09:00:00Z')

  it('get no town looked for, and are counted', async () => {
    __forTests.start()
    h.strings.set('wdtowns:v1:GB', JSON.stringify({ rows: [['Q743535', 51.4875, -0.1687, 41_440, 'Chelsea']] }))
    checkEditorAnswer({ id: 's1', title: '(Video) Kendry Páez anotó su primer gol con el Chelsea sub-21', category: 'sports' }, 'Chelsea, England')
    checkEditorAnswer({ id: 's2', title: 'Fire at a block of flats in Chelsea', category: 'disaster' }, 'Chelsea, England')
    checkCountryPin({ id: 's3', title: 'Stokes signs flexible Durham deal for 2027 season', body: 'He signed at Durham.', countryCode: 'GB', name: null, category: 'sports' })
    await runTownChecks(now)
    const records = (h.lists.get('wdtowns:v1:shadow') ?? []).map(r => JSON.parse(r) as { id: string; to: string | null })
    expect(records.map(r => [r.id, r.to])).toEqual([['s2', 'Chelsea']])
    const counts = h.hashes.get('wdtowns:v1:counts:2026-12-09')
    expect(counts?.get('editor_sports')).toBe('1')
    expect(counts?.get('intake_sports')).toBe('1')
    expect(counts?.get('editor_found')).toBe('1')
  })
})


describe('the live path (written Dec 9, 2026; off until TOWNS_LIVE)', () => {
  const kallithea = { name: 'Kallithea', lat: 37.95, lng: 23.7 }

  it('is off in the code', () => {
    expect(TOWNS_LIVE).toBe(false)
  })

  it('moves a story pinned at its country to the town, only while it still sits there', async () => {
    const raw = vi.fn(async () => ({ rowCount: 1 }))
    expect(await moveStoryPin({ via: 'intake', id: 'a1', pinned: 'Greece' }, kallithea, 'GR', { raw })).toBe(true)
    expect(raw.mock.calls[0]).toEqual([
      'UPDATE signals SET location = ST_MakePoint(?, ?), location_name = ?, country_code = ? WHERE id = ?::uuid AND location_name = ?',
      [23.7, 37.95, 'Kallithea', 'GR', 'a1', 'Greece'],
    ])
    // the editor's answer: a story with no pin yet
    expect(await moveStoryPin({ via: 'editor', id: 'b1', pinned: null }, kallithea, 'GR', { raw })).toBe(true)
    expect(String((raw.mock.calls[1] as unknown[])[0])).toMatch(/AND location IS NULL$/)
    // moved by something else since: left alone
    expect(await moveStoryPin({ via: 'intake', id: 'a1', pinned: 'Greece' }, kallithea, 'GR', { raw: vi.fn(async () => ({ rowCount: 0 })) })).toBe(false)
    // nothing to check against, a bad code or place, or the database down: not moved, nothing thrown
    expect(await moveStoryPin({ via: 'intake', id: 'c1', pinned: null }, kallithea, 'GR', { raw })).toBe(false)
    expect(await moveStoryPin({ via: 'intake', id: 'c1', pinned: 'Greece' }, kallithea, 'Greece', { raw })).toBe(false)
    expect(await moveStoryPin({ via: 'intake', id: 'c1', pinned: 'Greece' }, { ...kallithea, lat: NaN }, 'GR', { raw })).toBe(false)
    expect(await moveStoryPin({ via: 'intake', id: 'c1', pinned: 'Greece' }, kallithea, 'GR', { raw: vi.fn(async () => { throw new Error('down') }) })).toBe(false)
    expect(raw).toHaveBeenCalledTimes(2)
  })

  it('moves pins only when live, counts each move and has the moved stories indexed again', async () => {
    const now = new Date('2026-12-09T09:00:00Z')
    h.strings.set('wdtowns:v1:GB', JSON.stringify({ rows: [['Q743535', 51.4875, -0.1687, 41_440, 'Chelsea']] }))
    __forTests.start()
    checkEditorAnswer({ id: 's2', title: 'Fire at a block of flats in Chelsea', category: 'disaster' }, 'Chelsea, England')
    await runTownChecks(now)
    expect(pg.raw).not.toHaveBeenCalled()
    __forTests.live(true)
    checkEditorAnswer({ id: 's3', title: 'Fire at a block of flats in Chelsea', category: 'disaster' }, 'Chelsea, England')
    await runTownChecks(now)
    expect(pg.raw).toHaveBeenCalledTimes(1)
    expect(pg.raw.mock.calls[0]![1]).toEqual([-0.1687, 51.4875, 'Chelsea', 'GB', 's3'])
    expect(h.hashes.get('wdtowns:v1:counts:2026-12-09')?.get('editor_moved')).toBe('1')
    expect(re.reindexLater).toHaveBeenCalledWith(['s3'])
  })
})
