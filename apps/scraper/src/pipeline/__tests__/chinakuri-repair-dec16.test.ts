/**
 * The Chinakuri mine blast's reports read as China go to Asansol, once (repairs.ts moveChinakuriReports, Dec 16, 2026;
 * Devon, 5:32 PM ET: "You have my OK to put both live once tested")
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  raws: [] as Array<{ sql: string; params?: unknown[] }>,
  queued: [] as string[][],
  stillInChina: 24,
}))

vi.mock('../../lib/postgres', () => ({
  db: Object.assign(vi.fn(), {
    raw: vi.fn(async (sql: string, params?: unknown[]) => {
      h.raws.push({ sql, params })
      return { rows: (params?.[4] as string[]).slice(0, h.stillInChina).map(id => ({ id })) }
    }),
  }),
}))
vi.mock('../reindex', () => ({
  queueReindex: vi.fn(async (ids: string[]) => { h.queued.push(ids); return ids.length }),
  reindexLater: vi.fn(),
}))

import { moveChinakuriReports, CHINAKURI_REPORTS, ASANSOL } from '../repairs'
import { WORLD_TOWNS } from '../world-gazetteer'

describe('moveChinakuriReports (Dec 16, 2026)', () => {
  beforeEach(() => { h.raws.length = 0; h.queued.length = 0; h.stillInChina = 24 })

  it('moves the 24 reports still in China to Asansol and sends them to the search index again', async () => {
    expect(CHINAKURI_REPORTS).toHaveLength(24)
    expect(new Set(CHINAKURI_REPORTS).size).toBe(24)
    expect(await moveChinakuriReports()).toBe(24)
    expect(h.raws).toHaveLength(1)
    const [{ sql, params }] = h.raws
    expect(sql).toMatch(/UPDATE signals SET location = ST_MakePoint\(\?, \?\), location_name = \?, country_code = \?/)
    expect(sql).toMatch(/WHERE id = ANY\(\?::uuid\[\]\) AND country_code = 'CN'/)
    expect(sql).toMatch(/RETURNING id/)
    expect(params?.slice(0, 4)).toEqual([86.9814, 23.6853, 'Asansol', 'IN'])
    expect(params?.[4]).toEqual([...CHINAKURI_REPORTS])
    expect(h.queued).toEqual([[...CHINAKURI_REPORTS]])
  })

  it('changes nothing, and queues nothing, once they are out of China', async () => {
    h.stillInChina = 0
    expect(await moveChinakuriReports()).toBe(0)
    expect(h.queued).toEqual([])
  })

  it('puts them where the gazetteer has Asansol, as the mine\'s other reports are', () => {
    const town = WORLD_TOWNS['Asansol']!
    expect([ASANSOL.lat, ASANSOL.lng, ASANSOL.name, ASANSOL.country]).toEqual([town.lat, town.lng, town.name, town.country])
  })
})
