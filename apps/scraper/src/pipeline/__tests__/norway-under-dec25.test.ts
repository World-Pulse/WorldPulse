/**
 * "Under-fire Nepal minister quits after weeks in office" (GDELT, Apr 22, 2026; report 02c7c7ad) sat at "under",
 * Norway: the geocoder was asked for the headline's first word. Dot found it on Dec 25, 2026 (the shared Notion queue);
 * Devon, 12:06 PM ET: "Yes" to building the fix for his review. The words that join a sentence are never asked about
 * now (geo.ts COMMON_WORDS), and the reports they pinned are read again once (repairs.ts repinCommonWordPins).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  first: '2026-03-01T00:00:00.000Z' as string | null,
  rows: [] as Array<{ id: string; title: string | null; summary: string | null; location_name: string; created_at: string }>,
  raws: [] as Array<{ sql: string; bindings: unknown[] }>,
  queued: [] as string[][],
}))
vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})
vi.mock('../../lib/postgres', () => ({
  db: Object.assign(vi.fn(), {
    raw: vi.fn(async (sql: string, bindings: unknown[] = []) => {
      h.raws.push({ sql, bindings })
      if (/SELECT MIN\(created_at\)/.test(sql)) return { rows: [{ first: h.first }] }
      if (/^\s*SELECT id::text AS id/.test(sql)) {
        const [from, to] = bindings as [string, string]
        return { rows: h.rows.filter(r => r.created_at >= from && r.created_at < to) }
      }
      if (/UPDATE signals SET/.test(sql)) {
        h.rows = h.rows.filter(r => r.id !== bindings[bindings.length - 1]) // it no longer has the word for a name
        return { rowCount: 1 }
      }
      return { rows: [] }
    }),
  }),
}))
vi.mock('../reindex', () => ({
  queueReindex: vi.fn(async (ids: string[]) => { h.queued.push(ids); return ids.length }),
  reindexLater: vi.fn(),
}))

const { extractGeo, placeFromText, isCommonPlaceWord } = await import('../geo')
const { repinCommonWordPins } = await import('../repairs')

const fetchMock = vi.fn()
const under = { place_id: 1, osm_type: 'node', osm_id: 1, lat: '58.0408052', lon: '7.1546864', name: 'Under', display_name: 'Under, Lindesnes, Agder, Norway',
  addresstype: 'hamlet', type: 'hamlet', class: 'place', importance: 0.3, address: { country_code: 'no', country: 'Norway' } }

describe('the words that join a sentence', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => [under] })
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('are never a place the geocoder is asked about', async () => {
    for (const word of ['under', 'over', 'after', 'amid', 'despite', 'against', 'behind', 'beyond', 'during', 'without'])
      expect(isCommonPlaceWord(word), word).toBe(true)
    expect(isCommonPlaceWord('doncaster')).toBe(false)
  })

  it('leave "Under-fire" off the map, the headline naming no country', async () => {
    const geo = await extractGeo('Under-fire minister quits after weeks in office')
    expect(geo.countryCode).not.toBe('NO')
    expect(fetchMock.mock.calls.some(c => /[?&]q=under\b/i.test(String(c[0])))).toBe(false)
  }, 15_000)

  it("and Nepal's minister is Nepal's", async () => {
    const geo = await extractGeo('Under-fire Nepal minister quits after weeks in office',
      "Nepal's home minister Sudan Gurung resigned amid financial scrutiny, marking the second cabinet departure in weeks.")
    expect(geo.countryCode).toBe('NP')
  }, 15_000)
})

describe('repinCommonWordPins (once, Dec 25, 2026)', () => {
  const MINISTER = '02c7c7ad-fc39-46c4-9772-00b3ebc882a2'
  const FLOOD = 'b0000000-0000-4000-8000-000000000001'
  const BEFORE = new Date('2026-12-25T17:00:00.000Z')
  const selects = () => h.raws.filter(r => /^\s*SELECT id::text AS id/.test(r.sql))
  const updateOf = (id: string) => h.raws.find(r => /UPDATE signals SET/.test(r.sql) && r.bindings[r.bindings.length - 1] === id)!

  beforeEach(() => {
    h.raws.length = 0
    h.queued.length = 0
    h.first = '2026-03-01T00:00:00.000Z'
    h.rows = [
      { id: MINISTER, title: 'Under-fire Nepal minister quits after weeks in office', location_name: 'under', created_at: '2026-04-22T17:19:43.000Z',
        summary: "Nepal's home minister Sudan Gurung resigned amid financial scrutiny, marking the second cabinet departure in weeks." },
      { id: FLOOD, title: 'Over a thousand flee as river bursts its banks', summary: 'Rescue teams were sent overnight.', location_name: 'over',
        created_at: '2026-12-20T10:00:00.000Z' },
    ]
  })

  it("reads the pins of those words again with today's place reader, the geocoder not asked", async () => {
    const t = await repinCommonWordPins(placeFromText, BEFORE, 0)
    const select = selects()[0]!
    expect(select.sql).toMatch(/created_at >= \? AND created_at < \?/) // two weeks at a time, on the times index
    expect(select.sql).toMatch(/lower\(location_name\) = ANY\(\?::text\[\]\)/)
    expect(select.sql).toMatch(/location_name ~ '\^\[a-z\]/) // the geocoder's lowercase names only, not a gazetteer place
    expect(select.bindings[2]).toEqual(expect.arrayContaining(['under', 'over', 'batman', 'council']))
    // the minister's report goes to Nepal (its capital); the flood report names no place, so it loses its pin
    expect(updateOf(MINISTER).sql).toMatch(/location = ST_MakePoint/)
    expect(updateOf(MINISTER).bindings).toContain('NP')
    expect(updateOf(FLOOD).sql).toMatch(/location_name = NULL, location = NULL/)
    expect(t).toEqual({ repinned: 1, cleared: 1, windows: 22, ids: [FLOOD, MINISTER] })
    expect(h.queued).toEqual([[FLOOD], [MINISTER]])
  })

  it('reads every day from the first report to its first attempt, newest first, with no gap or overlap', async () => {
    await repinCommonWordPins(placeFromText, BEFORE, 0)
    const windows = selects().map(r => r.bindings.slice(0, 2) as [string, string])
    expect(windows[0]![1]).toBe(BEFORE.toISOString())
    expect(windows.at(-1)![0]).toBe(h.first)
    for (let i = 1; i < windows.length; i++) expect(windows[i]![1]).toBe(windows[i - 1]![0])
    for (const [from, to] of windows) expect(Date.parse(to) - Date.parse(from)).toBeLessThanOrEqual(14 * 86_400_000)
  })

  it('changes nothing once none is left, or with no reports at all', async () => {
    h.rows = []
    expect(await repinCommonWordPins(placeFromText, BEFORE, 0)).toEqual({ repinned: 0, cleared: 0, windows: 22, ids: [] })
    h.first = null
    expect(await repinCommonWordPins(placeFromText, BEFORE, 0)).toEqual({ repinned: 0, cleared: 0, windows: 0, ids: [] })
    expect(h.queued).toEqual([])
  })
})
