/**
 * The week's story headlines by the headline rule (Dec 13, 2026; Devon, 11:56 AM, of the rule's downsides: "How do we
 * add these new features but avoid the downsides"): the list led the Serbia blasts story with a follow-up and the
 * week's finding quoted it. Each row keeps its lead unless the lead is a follow-up or far from what most of the week's
 * reports say; then it gives, and links to, the report most of them agree on.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  members: {} as Record<string, Array<Record<string, unknown>>>,
  fail: new Set<string>(),
  calls: [] as Array<{ sql: string; bindings: unknown[] }>,
}))
vi.mock('../../db/redis', () => ({ redis: {} }))
vi.mock('../../db/postgres', () => {
  const raw = vi.fn(async (sql: string, bindings: unknown[]) => {
    if (/^SET LOCAL statement_timeout/.test(sql)) return { rows: [{ pid: 1, since: '' }] }
    h.calls.push({ sql, bindings })
    const story = String(bindings[0])
    if (h.fail.has(story)) throw new Error('statement timeout')
    return { rows: h.members[story] ?? [] }
  })
  return { db: Object.assign(vi.fn(), { raw, transaction: vi.fn(async (fn: (trx: { raw: typeof raw }) => unknown) => fn({ raw })) }) }
})

const { weekHeadlines } = await import('../stories')

const row = (id: string, title: string, hour: number, over: Record<string, unknown> = {}) =>
  ({ id, title, status: 'verified', language: 'en', created_at: `2026-12-12T${String(hour).padStart(2, '0')}:00:00Z`, ...over })
const story = (id: string, leadId: string, title: string) => ({
  id, leadId, title, category: null, place: null, severity: 'high', size: 10, outlets: ['apnews.com'], outletCount: 10,
  outletCountAll: 10, country: 'RS', countries: 5, localOutlets: 0, localNames: [], firstSeenAt: '', updatedAt: '',
}) as never
const START = new Date('2026-12-07T00:00:00Z')
const UNTIL = new Date('2026-12-13T16:00:00Z')

beforeEach(() => { h.members = {}; h.fail.clear(); h.calls = [] })

describe('weekHeadlines', () => {
  it("replaces a follow-up lead with the week's main-event report, and links to it", async () => {
    h.members.serbia = [
      row('r1', "Massive blasts rock Serbia's Belgrade in defense factory explosion", 1),
      row('r2', 'Blasts at Serbian explosives plant kill 11, injure more than 1,700', 2),
      row('r3', 'Death toll from Serbian explosives factory blasts rises to 13', 3),
      row('r9', 'Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800', 9),
      row('r10', 'Serbia factory blast: What we know and why it matters', 10),
    ]
    const [s] = await weekHeadlines([story('serbia', 'r9', 'Serbia: Smoke still rises over Barič a day after blasts kill 13 and injure 1,800')], START, UNTIL, true)
    expect(['r1', 'r2', 'r3']).toContain((s as { leadId: string }).leadId)
    expect((s as { title: string }).title).not.toMatch(/still rises|What we know/)
    // the week's reports only, its first 10 and last 40, one story at a time
    expect(h.calls).toHaveLength(1)
    expect(h.calls[0]!.sql).toMatch(/created_at >= \? AND created_at < \?/)
    expect(h.calls[0]!.bindings).toEqual(['serbia', 'serbia', START, UNTIL, 10, 40])
  })

  it('keeps a lead that says what most reports say, and a story whose reports cannot be read', async () => {
    h.members.mcclean = [
      row('m1', 'Don McLean, singer of “American Pie,” dies at 81', 1),
      row('m2', 'American Pie songwriter Don McLean dies at 81', 2),
      row('m3', 'Don McLean, "American Pie" singer, dies at age 81', 3),
    ]
    h.fail.add('broken')
    const lead = story('mcclean', 'm2', 'American Pie songwriter Don McLean dies at 81')
    const broken = story('broken', 'b1', 'Belgian government resigns after budget talks fail')
    const out = await weekHeadlines([lead, broken], START, UNTIL, true)
    expect(out[0]).toBe(lead)
    expect(out[1]).toBe(broken)
  })
})
