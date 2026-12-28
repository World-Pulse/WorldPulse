/**
 * A split story's parts keep none of each other's article links (story-split.ts dropOtherPartsLinks, Dec 25, 2026; Devon,
 * 6:40 PM ET: "Yes"): after the day's splits, Syria's polio story showed 5 outlets from its 3 and Nepal's gold of Dec 20 15
 * from 8, as every report of a joined story is given the group's links and a split left them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ raws: [] as Array<{ sql: string; params: unknown[] }>, undo: [] as string[] }))
vi.mock('../../lib/redis', () => ({
  redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK'), lrange: vi.fn(async () => h.undo) },
}))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})
vi.mock('../../lib/postgres', () => ({
  db: Object.assign(vi.fn(), {
    raw: vi.fn((sql: string, params: unknown[] = []) => { h.raws.push({ sql, params }); return Promise.resolve({ rowCount: 3, rows: [] }) }),
  }),
}))

const { POLIO_STORIES } = await import('../repairs')
const { dropOtherPartsLinks, cleanSplitLinks } = await import('../story-split')

describe("a split story's parts keep none of each other's article links", () => {
  beforeEach(() => { h.raws.length = 0; h.undo = [] })

  it('drops from each part the links that are another part\'s reports\' own, keeping each report\'s own and its copies', async () => {
    // (the query itself was run on Postgres 16 with the polio stories' shape: each side lost the other's links, a copy stayed,
    // a report outside them was untouched)
    expect(await dropOtherPartsLinks(POLIO_STORIES)).toBe(3)
    const { sql, params } = h.raws[0]!
    expect(sql).toMatch(/COALESCE\(story_id, id\) AS part, original_urls\[1\] AS own/)
    expect(sql).toMatch(/JOIN m o ON o\.own = l\.u AND o\.part <> l\.part/)
    expect(sql).toMatch(/WHERE l\.i > 1/)
    expect(sql).toMatch(/cardinality\(kept\.urls\) < cardinality\(s\.original_urls\)/)
    expect(params).toEqual([POLIO_STORIES, POLIO_STORIES])
  })

  it('needs two parts at least', async () => {
    expect(await dropOtherPartsLinks([POLIO_STORIES[0]!])).toBe(0)
    expect(h.raws).toHaveLength(0)
  })

  it('cleans every split kept for undo, and the stories a repair split', async () => {
    h.undo = [
      JSON.stringify({ at: '2026-12-25T16:05:00Z', story: 'f700f1d2-3ecf-41e7-a416-00634f360fd0',
        groups: [{ root: 'd991d4d9-384e-4595-9294-bf94296dcc2a', ids: ['d991d4d9-384e-4595-9294-bf94296dcc2a'] },
          { root: null, ids: ['e0000000-0000-4000-8000-000000000009'] }] }),
      'not json',
    ]
    const t = await cleanSplitLinks([POLIO_STORIES])
    expect(t).toEqual({ splits: 2, reports: 6 })
    expect(h.raws[0]!.params).toEqual([
      ['f700f1d2-3ecf-41e7-a416-00634f360fd0', 'd991d4d9-384e-4595-9294-bf94296dcc2a'],
      ['f700f1d2-3ecf-41e7-a416-00634f360fd0', 'd991d4d9-384e-4595-9294-bf94296dcc2a', 'e0000000-0000-4000-8000-000000000009'],
    ])
    expect(h.raws[1]!.params).toEqual([POLIO_STORIES, POLIO_STORIES])
  })
})
