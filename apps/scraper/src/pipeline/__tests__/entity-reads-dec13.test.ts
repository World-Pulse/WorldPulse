/**
 * The graph's last readers of the old lists (Dec 13, 2026). Since step B (Dec 2: pipeline/entity-links.ts) a mention
 * is written to the links table only and each entity's list of reports (entity_nodes.signal_ids) stopped growing.
 * Trending counted the window's reports in those lists, so every count was 0, and the neighbours and the search
 * returned the frozen lists. All three read the table now.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const query = vi.fn()
vi.mock('../../lib/postgres', () => ({
  db: Object.assign(vi.fn(), { raw: vi.fn() }),
  pgPool: { query: (...a: unknown[]) => query(...a), connect: vi.fn() },
}))
vi.mock('../../lib/redis', () => ({
  redis: { get: vi.fn(async () => null), set: vi.fn(async () => 'OK'), setex: vi.fn(async () => 'OK'), del: vi.fn(async () => 1), on: vi.fn() },
}))
vi.mock('../../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { detectTrendingEntities, getEntityNeighbors, searchEntities } from '../entity-graph'
import { recentReportIds, NODE_REPORT_IDS } from '../entity-links'

const R1 = '0a1b2c3d-0000-4000-8000-000000000001'
const R2 = '0a1b2c3d-0000-4000-8000-000000000002'
const node = (id: string, name: string) => ({
  id, type: 'person', canonical_name: name, aliases: [name], first_seen: '2026-11-01T00:00:00Z',
  last_seen: '2026-12-13T12:00:00Z', mention_count: 40, metadata: {},
})

/** Answers the newest-reports read from the links table; `other` answers every other statement */
function answer(other: (sql: string) => unknown[]) {
  query.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes('CROSS JOIN LATERAL') && sql.includes('FROM entity_signals')) {
      return { rows: (params[0] as string[]).map(id => ({ id, ids: [R2, R1] })) }
    }
    return { rows: other(sql) }
  })
}

const sqls = () => query.mock.calls.map(c => String(c[0]))

beforeEach(() => { query.mockReset() })

describe('recentReportIds', () => {
  it("reads each entity's newest reports from the table's (entity_id, signal_at) index, the API's way", async () => {
    answer(() => [])
    const got = await recentReportIds(['person:a', 'person:a', 'person:b'])
    expect(got.get('person:a')).toEqual([R2, R1])
    const [sql, params] = query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('WHERE entity_id = w.id ORDER BY signal_at DESC LIMIT $2')
    expect(params).toEqual([['person:a', 'person:b'], NODE_REPORT_IDS])
  })
  it('asks nothing for no entities', async () => {
    expect((await recentReportIds([])).size).toBe(0)
    expect(query).not.toHaveBeenCalled()
  })
})

describe('detectTrendingEntities', () => {
  it("counts each name's reports of the window in the links table, not in the frozen lists", async () => {
    answer(sql => sql.includes('recent_mentions') ? [{ ...node('person:a', 'Kabila'), recent_mentions: 12, spike_ratio: 4.5 }] : [])
    const got = await detectTrendingEntities(5)
    const sql = sqls()[0]!
    expect(sql).toContain('FROM entity_signals es')
    expect(sql).toContain('WHERE es.signal_at >= $1')
    expect(sql).toContain('AND s.published_at >= $1')   // the window stays the reports' publish time
    expect(sql).toContain('JOIN entity_nodes n ON n.id = r.entity_id')
    expect(sql).not.toContain('signal_ids')
    expect(sql).not.toContain('unnest')
    expect(got).toHaveLength(1)
    expect(got[0]!.recent_mentions).toBe(12)
    expect(got[0]!.spike_ratio).toBe(4.5)
    expect(got[0]!.entity.canonical_name).toBe('Kabila')
    expect(got[0]!.entity.signal_ids).toEqual([R2, R1])
  })
})

describe('getEntityNeighbors', () => {
  it("returns the neighbours with their newest reports from the table, and never reads the old list", async () => {
    answer(sql => {
      if (sql.includes('FROM entity_edges')) {
        return [{ id: 'e1', source_entity_id: 'person:a', target_entity_id: 'person:b', predicate: 'co_occurs_with', weight: 3, signal_ids: [R1], first_seen: 'x', last_seen: 'y' }]
      }
      if (sql.includes('FROM entity_nodes')) return [node('person:b', 'Tshisekedi')]
      return []
    })
    const { nodes, edges } = await getEntityNeighbors('person:a')
    expect(edges).toHaveLength(1)
    expect(nodes.map(n => n.id)).toEqual(['person:b'])
    expect(nodes[0]!.signal_ids).toEqual([R2, R1])
    const nodeSql = sqls().find(s => s.includes('FROM entity_nodes'))!
    expect(nodeSql).not.toContain('SELECT *')
    expect(nodeSql).not.toContain('signal_ids')
  })
})

describe('searchEntities', () => {
  it('finds names without reading the old lists, their reports from the table', async () => {
    answer(sql => sql.includes('LIKE $1') ? [node('person:a', 'Kabila')] : [])
    const got = await searchEntities('kab', 'person', 5)
    expect(got.map(n => n.canonical_name)).toEqual(['Kabila'])
    expect(got[0]!.signal_ids).toEqual([R2, R1])
    const sql = sqls()[0]!
    expect(sql).not.toContain('SELECT *')
    expect(sql).not.toContain('signal_ids')
    expect(query.mock.calls[0]![1]).toEqual(['%kab%', 'person', 5])
  })
})
