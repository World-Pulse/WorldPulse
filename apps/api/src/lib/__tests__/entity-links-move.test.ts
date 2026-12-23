/**
 * moveLinks (Dec 13, 2026): one entity's reports folded into another in the links table, the API's counterpart of the
 * scraper's cleanup (apps/scraper/src/pipeline/entity-links.ts moveLinks).
 */
import { describe, it, expect } from 'vitest'
import { moveLinks } from '../entity-links'

const R1 = '0a1b2c3d-0000-4000-8000-000000000001'
const R2 = '0a1b2c3d-0000-4000-8000-000000000002'

/** A query runner that answers each statement by its kind and keeps what it was asked */
function runner(reports: string[], added: string[]) {
  const calls: Array<{ sql: string; bindings: unknown[] }> = []
  const raw = async (sql: string, bindings: unknown[] = []) => {
    calls.push({ sql, bindings })
    if (/^\s*SELECT/i.test(sql)) return { rows: reports.map(id => ({ id })) }
    if (/INSERT INTO entity_signals/.test(sql)) return { rows: added.map(id => ({ id })) }
    return { rows: [] }
  }
  return { q: { raw } as never, calls }
}

describe('moveLinks', () => {
  it("gives the kept entity the other's reports, then deletes the other's rows, in that order", async () => {
    const { q, calls } = runner([R1, R2], [R2])
    const got = await moveLinks(q, 'person:short', 'person:full')
    expect(got).toEqual({ reports: [R1, R2], added: [R2] })
    expect(calls).toHaveLength(3)
    expect(calls[0]!.bindings).toEqual(['person:short'])
    expect(calls[1]!.sql).toContain('ON CONFLICT DO NOTHING')
    expect(calls[1]!.sql).toContain('RETURNING signal_id::text AS id')
    expect(calls[1]!.bindings).toEqual(['person:full', 'person:short'])
    expect(calls[2]!.sql).toContain('DELETE FROM entity_signals WHERE entity_id = ?')
    expect(calls[2]!.bindings).toEqual(['person:short'])
  })

  it('asks nothing more when the other entity has no reports', async () => {
    const { q, calls } = runner([], [])
    expect(await moveLinks(q, 'person:short', 'person:full')).toEqual({ reports: [], added: [] })
    expect(calls).toHaveLength(1)
  })

  it('does nothing for the same entity or a missing id', async () => {
    const { q, calls } = runner([R1], [R1])
    expect(await moveLinks(q, 'person:a', 'person:a')).toEqual({ reports: [], added: [] })
    expect(await moveLinks(q, '', 'person:a')).toEqual({ reports: [], added: [] })
    expect(calls).toHaveLength(0)
  })
})
