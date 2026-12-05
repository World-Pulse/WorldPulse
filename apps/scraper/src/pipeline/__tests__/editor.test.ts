/**
 * The editor pass: Claude re-files the newest stories (pipeline/editor.ts,
 * Oct 11, 2026).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  raws: [] as Array<{ sql: string; params?: unknown[] }>,
  rows: [] as Array<Record<string, unknown>>,
  /** What the stories re-filed by the last pass carry now */
  current: [] as Array<{ id: string; title: string; category: string }>,
  redis: new Map<string, string>(),
  replies: [] as Array<{ text: string; costMicros: number } | null>,
  failUpdate: null as Error | null,
  lists: new Map<string, string[]>(),
  pinnedSince: new Set<string>(),
}))

vi.mock('../../lib/postgres', () => {
  const raw = vi.fn(async (sql: string, params?: unknown[]) => {
    h.raws.push({ sql, params })
    if (/= ANY\(\?::uuid\[\]\)/.test(sql)) return { rows: h.current }
    if (/^\s*SELECT/.test(sql)) {
      // the window the pass asked for (verified_at > since AND verified_at <= until), oldest first, at most 300
      // (a row given only created_at here is read as verified then)
      const [since, until] = [String(params?.[0]), String(params?.[1])]
      const when = (r: Record<string, unknown>) => String(r.verified_at ?? r.created_at)
      return { rows: h.rows.filter(r => when(r) > since && when(r) <= until).slice(0, 300) }
    }
    if (/^\s*UPDATE/.test(sql)) {
      if (h.failUpdate) throw h.failUpdate
      // a pin is written only where the story has none yet (h.pinnedSince: pinned by something else meanwhile)
      if (/WHERE id = \?::uuid AND location IS NULL/.test(sql)) return { rowCount: h.pinnedSince.has(String(params?.[4])) ? 0 : 1 }
      return { rowCount: (sql.match(/\(\?::uuid/g) ?? []).length }
    }
    return {}
  })
  return { db: { raw, transaction: vi.fn(async (fn: (trx: unknown) => unknown) => fn({ raw })) } }
})
vi.mock('../../lib/redis', () => ({
  redis: {
    get: vi.fn(async (k: string) => h.redis.get(k) ?? null),
    set: vi.fn(async (k: string, v: string, ...rest: unknown[]) => {
      if (rest.includes('NX') && h.redis.has(k)) return null
      h.redis.set(k, v)
      return 'OK'
    }),
    del: vi.fn(async (k: string) => { h.redis.delete(k); return 1 }),
    rpush: vi.fn(async (k: string, ...v: string[]) => { const l = [...(h.lists.get(k) ?? []), ...v]; h.lists.set(k, l); return l.length }),
    ltrim: vi.fn(async (k: string, start: number, stop: number) => {
      const l = h.lists.get(k) ?? []
      const from = start < 0 ? Math.max(0, l.length + start) : start
      const to = stop < 0 ? l.length + stop : stop
      h.lists.set(k, l.slice(from, to + 1))
      return 'OK'
    }),
    expire: vi.fn(async () => 1),
  },
}))
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock('../../lib/claude', () => ({
  claudeConfigured: () => true,
  whyNoAnswer: () => 'spend limit reached',
  askClaude: vi.fn(async () => {
    const next = h.replies.shift()
    return next === undefined ? null : next && { ...next, inputTokens: 0, outputTokens: 0 }
  }),
}))

import { editorPrompt, parseEditorReply, parseEditorPlaces, editorPlace, severityUnder, runEditorPass, catchUpEditor, EDITOR_SYSTEM } from '../editor'
import { askClaude } from '../../lib/claude'

const NOW = new Date('2026-10-11T14:30:00Z')
const at = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString()

describe('editorPrompt and parseEditorReply', () => {
  it('numbers the headlines, with the summary only when it says more', () => {
    expect(editorPrompt([
      { title: 'Pope Leo XIV to undergo surgery', summary: 'Pope Leo XIV to undergo surgery.' },
      { title: 'Au large de Djibouti, 109 migrants meurent', summary: 'Le naufrage a eu lieu samedi.' },
    ])).toBe('1. Pope Leo XIV to undergo surgery\n2. Au large de Djibouti, 109 migrants meurent | Le naufrage a eu lieu samedi.')
  })

  it('reads one category per number and ignores anything else', () => {
    const filed = parseEditorReply('1 health\n2. disaster\n3: Conflict\n4 politics\n9 sports\nSure! Here you go', 4)
    expect([...filed]).toEqual([[1, 'health'], [2, 'disaster'], [3, 'conflict']])
  })

  it('reads the forms a reply drifts to', () => {
    // markdown, a table, "Story n:", the headline repeated before the category
    expect([...parseEditorReply('1. **culture**\n| 2 | sports |\nStory 3: security\n4. New York bids farewell to Calypso King Mighty Sparrow → culture\n5. Election 2026: candidates outline priorities - elections', 5)])
      .toEqual([[1, 'culture'], [2, 'sports'], [3, 'security'], [4, 'culture'], [5, 'elections']])
    // JSON, brackets, several on one line
    expect([...parseEditorReply('{"1": "culture", "2": "Sports"}', 2)]).toEqual([[1, 'culture'], [2, 'sports']])
    expect([...parseEditorReply('(1) culture\n[2] sports', 2)]).toEqual([[1, 'culture'], [2, 'sports']])
    expect([...parseEditorReply('1 culture, 2 sports, 3 conflict', 3)]).toEqual([[1, 'culture'], [2, 'sports'], [3, 'conflict']])
    // bare categories in order, a line each or in a list
    expect([...parseEditorReply('culture\nsports', 2)]).toEqual([[1, 'culture'], [2, 'sports']])
    expect([...parseEditorReply('culture, sports', 2)]).toEqual([[1, 'culture'], [2, 'sports']])
    // a number inside a repeated headline isn't a story number
    expect([...parseEditorReply('1. 109 migrants die off Djibouti → disaster', 1)]).toEqual([[1, 'disaster']])
    // never an Object property name
    expect(parseEditorReply('1 constructor\n2 toString', 2).size).toBe(0)
  })

  it('lists every category for the editor, and never "breaking"', () => {
    expect(EDITOR_SYSTEM).toContain('disaster: earthquakes')
    expect(EDITOR_SYSTEM).not.toMatch(/^breaking:/m)
  })

  it('asks where each story happened, after its category (Nov 28, 2026)', () => {
    expect(EDITOR_SYSTEM).toContain('"7 conflict | Kharkiv, Ukraine"')
    // the categories are read as before from that answer
    expect([...parseEditorReply('1 conflict | Kharkiv, Ukraine\n2 sports | world\n3 elections | Taoyuan, Taiwan', 3)])
      .toEqual([[1, 'conflict'], [2, 'sports'], [3, 'elections']])
  })
})

describe('where the editor says stories happened (Nov 28, 2026)', () => {
  it('asks where only for the stories without a pin', () => {
    expect(editorPrompt([
      { title: '屏東市長周佳琪連任成功', summary: null, pinned: false },
      { title: 'Explosion hits Kharkiv', summary: null, pinned: true },
    ])).toBe('1. 屏東市長周佳琪連任成功 [where?]\n2. Explosion hits Kharkiv')
  })

  it('reads the place after the bar, story by story', () => {
    const places = parseEditorPlaces('1 conflict | Kharkiv, Ukraine\n2. sports | world\n3 elections | Taoyuan, Taiwan |\n4 health\n9 other | Paris, France', 4)
    expect([...places]).toEqual([[1, 'Kharkiv, Ukraine'], [2, 'world'], [3, 'Taoyuan, Taiwan']])
  })

  it('turns an answer into a point the gazetteer knows, in the country it names', () => {
    expect(editorPlace('Kharkiv, Ukraine')).toMatchObject({ countryCode: 'UA' })
    expect(editorPlace('Taoyuan, Taiwan')).toMatchObject({ name: 'Taoyuan', countryCode: 'TW' })
    expect(editorPlace('Tamil Nadu, India')).toMatchObject({ countryCode: 'IN' })
    // no point for a story with no place of its own, or one the editor can't place
    expect(editorPlace('world')).toBeNull()
    expect(editorPlace('?')).toBeNull()
    expect(editorPlace('')).toBeNull()
  })

  it("gives no point for a town the gazetteer doesn't know, rather than its country's capital (Nov 28, 2026)", () => {
    // these four were pinned in Bucharest, Havana, New Delhi and Seoul, hundreds of km off
    expect(editorPlace('Tismana, Romania')).toBeNull()
    expect(editorPlace('Mota, Pilón, Cuba')).toBeNull()
    expect(editorPlace('Rasipuram, India')).toBeNull()
    expect(editorPlace('Gimje, South Korea')).toBeNull()
    // the country alone is still the country, and the capitals and cities the gazetteer knows are still themselves
    expect(editorPlace('Romania')).toMatchObject({ name: 'Romania', countryCode: 'RO' })
    expect(editorPlace('Seoul, South Korea')).toMatchObject({ countryCode: 'KR' })
    expect(editorPlace('Kuwait City, Kuwait')).toMatchObject({ countryCode: 'KW' })
    expect(editorPlace('Mexico City, Mexico')).toMatchObject({ countryCode: 'MX' })
    expect(editorPlace('Singapore')).toMatchObject({ countryCode: 'SG' })
  })
})

describe('severityUnder', () => {
  it('caps "other" at low and culture at medium', () => {
    expect(severityUnder({ title: "Judi Dench 'loathes' being called a national treasure", summary: null, severity: 'medium', source_count: 1 }, 'other')).toBe('low')
    expect(severityUnder({ title: 'Horror film tops the box office', summary: null, severity: 'high', source_count: 1 }, 'culture')).toBe('medium')
  })

  it("rises to what the words earn, within the outlet count's cap", () => {
    // 109 dead: critical earned, one outlet lets a disaster be high
    expect(severityUnder({ title: 'Au large de Djibouti, 109 dead as migrant boat sinks', summary: null, severity: 'low', source_count: 1 }, 'disaster')).toBe('high')
    // never lowered outside the caps
    expect(severityUnder({ title: 'Talks resume', summary: null, severity: 'high', source_count: 1 }, 'geopolitics')).toBe('high')
  })

  it("doesn't lift back a report the second read lowered while fewer than 3 outlets carry it (plan 11a)", () => {
    const sunk = { title: 'Au large de Djibouti, 109 dead as migrant boat sinks', summary: null, severity: 'medium', source_count: 1, read_lowered: true }
    expect(severityUnder(sunk, 'disaster')).toBe('medium')
    expect(severityUnder({ ...sunk, source_count: 3 }, 'disaster')).toBe('critical')
    // the caps still apply
    expect(severityUnder({ ...sunk, title: 'Horror film tops the box office' }, 'other')).toBe('low')
  })
})

describe('runEditorPass', () => {
  beforeEach(() => {
    h.raws.length = 0
    h.redis.clear()
    h.replies.length = 0
    h.current = []
    h.failUpdate = null
    h.lists.clear()
    h.pinnedSince.clear()
    vi.mocked(askClaude).mockClear()
  })

  it('files the stories by the editor, and marks where the next pass starts', async () => {
    h.rows = [
      { id: 'a', title: 'Pope Leo XIV to undergo surgery to remove lump on lung', summary: null, category: 'other', severity: 'low', source_count: 3, created_at: at(30) },
      { id: 'b', title: 'Au large de Djibouti, au moins 109 migrants meurent dans un naufrage', summary: null, category: 'geopolitics', severity: 'medium', source_count: 1, created_at: at(20) },
      { id: 'c', title: 'Markets rally', summary: null, category: 'finance', severity: 'low', source_count: 1, created_at: at(10) },
    ]
    h.replies.push({ text: '1 health\n2 disaster\n3 economy', costMicros: 400 })
    const stats = await runEditorPass(NOW)
    expect(stats).toMatchObject({ read: 3, changed: 2, written: 2, batches: 1, costMicros: 400, stopped: false })
    expect(stats.examples).toEqual([
      { title: 'Pope Leo XIV to undergo surgery to remove lump on lung', from: 'other', to: 'health' },
      { title: 'Au large de Djibouti, au moins 109 migrants meurent dans un naufrage', from: 'geopolitics', to: 'disaster' },
    ])

    const select = h.raws.find(r => /^\s*SELECT/.test(r.sql))!
    const update = h.raws.find(r => /^\s*UPDATE/.test(r.sql))!
    expect(select.sql).toMatch(/tags @> ARRAY\['gdelt'\]/)       // GDELT with a headline, not sensor feeds
    expect(select.params![0]).toBe(at(60))                        // no mark: the last hour
    expect(update.sql).toMatch(/SET category = v\.category::category, severity = v\.severity::signal_severity/)
    // (the severity rules read English: the French "109 migrants meurent" stays at a disaster's medium)
    expect(update.params).toEqual(['a', 'health', 'low', 'b', 'disaster', 'medium'])  // finance ≈ economy: unchanged
    expect(h.raws.some(r => /lock_timeout/.test(r.sql))).toBe(true)
    expect(Number(h.redis.get('ai:editor:verified-since'))).toBe(NOW.getTime() - 60_000)
    expect(JSON.parse(h.redis.get('ai:editor:filed')!)).toEqual([['a', 'health'], ['b', 'disaster']])
    expect(JSON.parse(h.redis.get('ai:editor:last')!)).toMatchObject({ at: NOW.toISOString(), since: at(60), changed: 2, written: 2 })
    expect(h.redis.has('ai:editor:lock')).toBe(false)
  })

  it("counts the last pass's changes that still hold, and those changed back since", async () => {
    h.redis.set('ai:editor:filed', JSON.stringify([['a', 'health'], ['b', 'disaster'], ['c', 'culture']]))
    h.current = [
      { id: 'a', title: 'Pope Leo XIV to undergo surgery', category: 'health' },
      { id: 'b', title: 'Photos of the Week', category: 'breaking' },
      { id: 'c', title: 'A proper paella', category: 'culture' },
    ]
    h.rows = []
    const stats = await runEditorPass(NOW)
    expect(stats).toMatchObject({ held: 2, undone: 1, read: 0 })
    expect(stats.undoneExamples).toEqual([{ title: 'Photos of the Week', filed: 'disaster', now: 'breaking' }])
  })

  it('counts the stories a reply gave no category for, with the start of that reply', async () => {
    h.rows = [
      { id: 'a', title: 'Crime Reports', summary: null, category: 'other', severity: 'low', source_count: 1, created_at: at(30) },
      { id: 'b', title: 'Is This Really My Cow?', summary: null, category: 'other', severity: 'low', source_count: 1, created_at: at(20) },
    ]
    h.replies.push({ text: 'Here are the categories:\n1 security\n2 farming', costMicros: 90 })
    const stats = await runEditorPass(NOW)
    expect(stats).toMatchObject({ read: 2, changed: 1, unparsed: 1, replySample: 'Here are the categories:\n1 security\n2 farming' })
  })

  it('asks once more when a reply has nothing to read (empty, cut short)', async () => {
    h.rows = [{ id: 'a', title: 'Guardians beat White Sox to punch ticket to ALCS', summary: null, category: 'geopolitics', severity: 'low', source_count: 1, created_at: at(30) }]
    h.replies.push({ text: '', costMicros: 40 }, { text: '1 sports', costMicros: 40 })
    const stats = await runEditorPass(NOW)
    expect(vi.mocked(askClaude)).toHaveBeenCalledTimes(2)
    expect(stats).toMatchObject({ read: 1, changed: 1, unparsed: 0, costMicros: 80 })
  })

  it('stops at a failed update, says why, and retries those stories next time', async () => {
    h.rows = [{ id: 'a', title: 'Strike hits port', summary: null, category: 'other', severity: 'low', source_count: 1, created_at: at(30) }]
    h.replies.push({ text: '1 conflict', costMicros: 100 })
    h.failUpdate = new Error('canceling statement due to lock timeout')
    const stats = await runEditorPass(NOW)
    expect(stats).toMatchObject({ stopped: true, changed: 0, written: 0, error: 'update failed: canceling statement due to lock timeout' })
    expect(Number(h.redis.get('ai:editor:verified-since'))).toBe(new Date(at(30)).getTime() - 1)
    expect(h.redis.has('ai:editor:filed')).toBe(false)
  })

  it('stops when Claude gives nothing (the cap, an error) and retries those stories next time', async () => {
    h.rows = Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, title: `Story ${i}`, summary: null, category: 'other', severity: 'low', source_count: 1, created_at: at(59 - i * 0.5) }))
    h.replies.push({ text: Array.from({ length: 25 }, (_, i) => `${i + 1} other`).join('\n'), costMicros: 300 })
    // the second batch (of 25) gets null
    const stats = await runEditorPass(NOW)
    expect(stats.batches).toBe(1)
    expect(stats.stopped).toBe(true)
    expect(stats.error).toBe('no answer from Claude (spend limit reached)')
    // the mark sits just before the first story of the failed batch
    expect(Number(h.redis.get('ai:editor:verified-since'))).toBe(new Date(h.rows[25]!.created_at as string).getTime() - 1)
  })

  it('reads the stories as they turn verified, and records where it says each happened (with the places off the map, writing no pin)', async () => {
    h.rows = [
      { id: 'a', title: '屏東市長周佳琪連任成功', summary: null, category: 'geopolitics', severity: 'low', source_count: 2,
        created_at: at(200), verified_at: at(30), location_name: null, pinned: false },
      { id: 'b', title: 'Explosion hits Kharkiv', summary: null, category: 'conflict', severity: 'medium', source_count: 2,
        created_at: at(40), verified_at: at(20), location_name: 'Kharkiv', pinned: true },
    ]
    h.replies.push({ text: '1 elections | Pingtung, Taiwan\n2 conflict | Kharkiv, Ukraine', costMicros: 200 })
    const stats = await runEditorPass(NOW, undefined, false)
    const select = h.raws.find(r => /^\s*SELECT/.test(r.sql))!
    expect(select.sql).toMatch(/verified_at > \? AND verified_at <= \?/)
    expect(select.sql).toMatch(/status = 'verified'/)
    expect(stats).toMatchObject({ read: 2, changed: 1 })
    expect(stats.places).toEqual([
      { id: 'a', title: '屏東市長周佳琪連任成功', pinned: null, said: 'Pingtung, Taiwan', point: 'Pingtung (TW)' },
      { id: 'b', title: 'Explosion hits Kharkiv', pinned: 'Kharkiv', said: 'Kharkiv, Ukraine', point: expect.stringMatching(/\(UA\)$/) },
    ])
    // only the category is written, no pin
    const updates = h.raws.filter(r => /^\s*UPDATE/.test(r.sql))
    expect(updates).toHaveLength(1)
    expect(updates[0]!.sql).not.toMatch(/location/)
    expect(JSON.parse(h.redis.get('ai:editor:last')!).places).toHaveLength(2)
  })

  it('once the places are on the map, pins each story without a pin where the answer is a known place', async () => {
    h.rows = [
      { id: 'a', title: '屏東市長周佳琪連任成功', summary: null, category: 'elections', severity: 'low', source_count: 2,
        created_at: at(200), verified_at: at(30), location_name: null, pinned: false },
      { id: 'b', title: 'Explosion hits Kharkiv', summary: null, category: 'conflict', severity: 'medium', source_count: 2,
        created_at: at(40), verified_at: at(20), location_name: 'Kharkiv', pinned: true },
      { id: 'c', title: 'Streaming service raises prices', summary: null, category: 'technology', severity: 'low', source_count: 2,
        created_at: at(40), verified_at: at(10), location_name: null, pinned: false },
    ]
    h.replies.push({ text: '1 elections | Pingtung, Taiwan\n2 conflict | Kharkiv, Ukraine\n3 technology | world', costMicros: 200 })
    const stats = await runEditorPass(NOW, undefined, true)
    const pins = h.raws.filter(r => /^\s*UPDATE signals SET location = ST_MakePoint/.test(r.sql))
    // only the story without a pin whose answer is a place: not the pinned one, not the worldwide one
    expect(pins).toHaveLength(1)
    expect(pins[0]!.sql).toMatch(/WHERE id = \?::uuid AND location IS NULL/)
    expect(pins[0]!.params).toEqual([expect.any(Number), expect.any(Number), 'Pingtung', 'TW', 'a'])
    expect(stats.pinned).toBe(1)
    // and each pin is recorded as the editor's, to score apart or take back
    expect((h.lists.get('ai:editor:pins') ?? []).map(v => JSON.parse(v))).toEqual([{ id: 'a', name: 'Pingtung', cc: 'TW', at: NOW.toISOString() }])
  })

  it('puts the places on the map by default (Nov 28, 2026), and records only the pins it wrote', async () => {
    h.rows = [
      { id: 'a', title: '屏東市長周佳琪連任成功', summary: null, category: 'elections', severity: 'low', source_count: 2,
        created_at: at(200), verified_at: at(30), location_name: null, pinned: false },
      { id: 'c', title: '桃園市長選舉結果出爐', summary: null, category: 'elections', severity: 'low', source_count: 2,
        created_at: at(40), verified_at: at(20), location_name: null, pinned: false },
      { id: 'd', title: 'Un copil de 3 ani a murit în urma unui incendiu în Tismana', summary: null, category: 'disaster', severity: 'low', source_count: 2,
        created_at: at(40), verified_at: at(10), location_name: null, pinned: false },
    ]
    // c gained a pin from elsewhere before the editor's was written
    h.pinnedSince.add('c')
    h.replies.push({ text: '1 elections | Pingtung, Taiwan\n2 elections | Taoyuan, Taiwan\n3 disaster | Tismana, Romania', costMicros: 200 })
    const stats = await runEditorPass(NOW)
    const pins = h.raws.filter(r => /^\s*UPDATE signals SET location = ST_MakePoint/.test(r.sql))
    // Tismana is no point (not Bucharest); c's pin isn't written, as it has one
    expect(pins.map(r => r.params?.[4])).toEqual(['a', 'c'])
    expect(stats.pinned).toBe(1)
    expect((h.lists.get('ai:editor:pins') ?? []).map(v => JSON.parse(v).id)).toEqual(['a'])
    expect(stats.places?.find(p => p.id === 'd')).toMatchObject({ said: 'Tismana, Romania', point: null })
  })

  it("doesn't run twice at once", async () => {
    h.redis.set('ai:editor:lock', '1')
    expect((await runEditorPass(NOW)).read).toBe(0)
    expect(h.raws).toHaveLength(0)
  })
})

describe('catchUpEditor', () => {
  beforeEach(() => {
    h.raws.length = 0
    h.redis.clear()
    h.replies.length = 0
    h.current = []
    h.failUpdate = null
    h.lists.clear()
    h.pinnedSince.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => { vi.useRealTimers() })

  it('reads the last hours again, 300 stories a pass, until it has caught up', async () => {
    // 400 stories over the last 10 hours, all "other"
    h.rows = Array.from({ length: 400 }, (_, i) => ({ id: `s${i}`, title: `Story ${i}`, summary: null, category: 'other', severity: 'low', source_count: 1, created_at: at(600 - i * 1.5) }))
    for (let b = 0; b < 16; b++) h.replies.push({ text: Array.from({ length: 25 }, (_, i) => `${i + 1} other`).join('\n'), costMicros: 150 })
    h.redis.set('ai:editor:lock', '1')   // left by a stopped process
    const total = await catchUpEditor(12)
    expect(total).toEqual({ passes: 2, read: 400, changed: 0, stopped: false })
    expect(vi.mocked(askClaude)).toHaveBeenCalledTimes(16)   // 25 stories a call
    expect(Number(h.redis.get('ai:editor:verified-since'))).toBe(NOW.getTime() - 60_000)
    // each pass in brief, newest first
    const history = JSON.parse(h.redis.get('ai:editor:last')!).history as Array<{ read: number; since: string }>
    expect(history.map(p => p.read)).toEqual([100, 300])
    expect(history[1]!.since).toBe(new Date(NOW.getTime() - 12 * 3_600_000).toISOString())
  })
})
