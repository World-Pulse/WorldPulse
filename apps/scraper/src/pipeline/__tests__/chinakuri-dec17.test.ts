/** The Chinakuri mine blast's reports read as China (repairs.ts moveChinakuriReports): the 24 of Dec 16, and the two the
 * morning check of Dec 17 found, each moved to Asansol once and only while still in China */
import { describe, it, expect, vi } from 'vitest'

const h = vi.hoisted(() => ({ raws: [] as Array<{ sql: string; params?: unknown[] }> }))
vi.mock('../../lib/postgres', () => ({
  db: Object.assign(vi.fn(), {
    raw: vi.fn(async (sql: string, params?: unknown[]) => {
      h.raws.push({ sql, params })
      return { rows: ((params?.[4] as string[]) ?? []).map(id => ({ id })) }
    }),
  }),
  pgPool: { query: vi.fn() },
}))
vi.mock('../../lib/redis', () => ({ redis: { sadd: vi.fn(async () => 1), expire: vi.fn(async () => 1) } }))

const { moveChinakuriReports, CHINAKURI_REPORTS, CHINAKURI_REPORTS_DEC17, ASANSOL } = await import('../repairs')

describe('the Chinakuri reports to Asansol', () => {
  it('moves the 24 of Dec 16 by default, and the 2 of Dec 17 when given them, only while in China', async () => {
    expect(CHINAKURI_REPORTS).toHaveLength(24)
    expect(CHINAKURI_REPORTS_DEC17).toEqual(['048dbedc-c146-4561-bb0f-3df94a83f6de', 'a8536c18-1c47-480d-9d1d-29383b160d9e'])
    expect(CHINAKURI_REPORTS.some(id => CHINAKURI_REPORTS_DEC17.includes(id))).toBe(false)
    expect(await moveChinakuriReports()).toBe(24)
    expect(await moveChinakuriReports(CHINAKURI_REPORTS_DEC17)).toBe(2)
    const last = h.raws.at(-1)!
    expect(last.sql).toMatch(/AND country_code = 'CN'/)
    expect(last.params).toEqual([ASANSOL.lng, ASANSOL.lat, 'Asansol', 'IN', [...CHINAKURI_REPORTS_DEC17]])
  })
})
