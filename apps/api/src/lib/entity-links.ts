/**
 * The reports each person, place and organisation is named in, read from the links table (Dec 2, 2026): one row per
 * report and name, entity_signals (entity_id, signal_id, signal_at = the report's created_at), filled by the scraper
 * (apps/scraper/src/pipeline/entity-links.ts) from every new mention and, once, from the old lists.
 *
 * Until now every reader unpacked entity_nodes.signal_ids, one list per entity of every report naming it (the United
 * States' held about 40,000 ids on Nov 25): the trending list, the sitemap and the directory unpacked all of them and
 * matched each id with signals by text, a profile looked every one of an entity's reports up by id, and the scraper
 * rewrote a whole list at each mention. The table answers each of these from an index:
 *   - (signal_id): a report's names (the story page, a timeline's co-entities);
 *   - (entity_id, signal_at DESC) INCLUDE (signal_id): an entity's newest reports, or those of a window;
 *   - (signal_at, entity_id): every entity's count in a window.
 *
 * The API still answers `signal_ids` where it did (the knowledge graph's nodes): the entity's newest 100 report ids,
 * as the field was first meant to hold, with `report_count`, how many reports name it in all.
 */

import type { Knex } from 'knex'

type Q = Knex | Knex.Transaction
type Row = Record<string, unknown>
const rowsOf = (result: unknown): Row[] => ((result as { rows?: Row[] } | undefined)?.rows ?? [])

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** How many report ids a node's `signal_ids` carries: its newest */
export const NODE_REPORT_IDS = 100
/** entity_nodes' columns without the old list (which can be over a megabyte per row) */
export const NODE_COLUMNS = 'id, type, canonical_name, aliases, first_seen, last_seen, mention_count, metadata'

/** Each entity's newest `limit` report ids (newest first), optionally only since `since` */
export async function recentReportIds(q: Q, entityIds: string[], limit: number = NODE_REPORT_IDS, since?: Date | string): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  const ids = [...new Set(entityIds)]
  if (ids.length === 0) return out
  const rows = rowsOf(await q.raw(`
    SELECT w.id, l.ids
      FROM unnest(?::text[]) AS w(id)
      CROSS JOIN LATERAL (
        SELECT array_agg(x.signal_id::text ORDER BY x.signal_at DESC) AS ids
          FROM (SELECT signal_id, signal_at FROM entity_signals
                 WHERE entity_id = w.id ${since ? 'AND signal_at >= ?::timestamptz' : ''}
                 ORDER BY signal_at DESC LIMIT ?) x
      ) l
  `, since ? [ids, new Date(since).toISOString(), limit] : [ids, limit]))
  for (const r of rows) out.set(String(r.id), Array.isArray(r.ids) ? r.ids.map(String) : [])
  return out
}

/** How many reports name each entity, in all */
export async function reportCounts(q: Q, entityIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const ids = [...new Set(entityIds)]
  if (ids.length === 0) return out
  const rows = rowsOf(await q.raw(`
    SELECT entity_id AS id, count(*)::int AS n FROM entity_signals WHERE entity_id = ANY(?::text[]) GROUP BY entity_id
  `, [ids]))
  for (const r of rows) out.set(String(r.id), Number(r.n) || 0)
  return out
}

/** Node rows with `signal_ids` (their newest NODE_REPORT_IDS report ids) and `report_count` from the table */
export async function withReportIds<T extends Row>(q: Q, rows: T[]): Promise<Array<T & { signal_ids: string[]; report_count: number }>> {
  const ids = rows.map(r => String(r.id))
  const [recent, counts] = await Promise.all([recentReportIds(q, ids), reportCounts(q, ids)])
  return rows.map(r => ({ ...r, signal_ids: recent.get(String(r.id)) ?? [], report_count: counts.get(String(r.id)) ?? 0 }))
}

/** An entity's report ids since `since`, newest first (all of them when `since` is null) */
export async function entityReportIds(q: Q, entityId: string, since: Date | null): Promise<string[]> {
  const rows = rowsOf(await q.raw(`
    SELECT signal_id::text AS id FROM entity_signals
     WHERE entity_id = ? ${since ? 'AND signal_at >= ?::timestamptz' : ''}
     ORDER BY signal_at DESC
  `, since ? [entityId, since.toISOString()] : [entityId]))
  return rows.map(r => String(r.id))
}

/**
 * Folds one entity's reports into another (Dec 13, 2026): `fromId`'s rows become `toId`'s and `fromId`'s are deleted,
 * as the scraper's cleanup does when it folds name variants together (apps/scraper/src/pipeline/entity-links.ts
 * moveLinks). Run it in the transaction that deletes `fromId`: nothing else removes a deleted entity's rows. Answers
 * `fromId`'s report ids and the ones `toId` didn't have already, which are what to take back from `toId` to undo it.
 */
export async function moveLinks(q: Q, fromId: string, toId: string): Promise<{ reports: string[]; added: string[] }> {
  if (!fromId || !toId || fromId === toId) return { reports: [], added: [] }
  const reports = rowsOf(await q.raw(
    'SELECT signal_id::text AS id FROM entity_signals WHERE entity_id = ?', [fromId],
  )).map(r => String(r.id))
  if (reports.length === 0) return { reports, added: [] }
  const added = rowsOf(await q.raw(`
    INSERT INTO entity_signals (entity_id, signal_id, signal_at)
    SELECT ?, signal_id, signal_at FROM entity_signals WHERE entity_id = ?
    ON CONFLICT DO NOTHING
    RETURNING signal_id::text AS id
  `, [toId, fromId])).map(r => String(r.id))
  await q.raw('DELETE FROM entity_signals WHERE entity_id = ?', [fromId])
  return { reports, added }
}

/** The reports naming both entities (any age), newest first */
export async function sharedReportIds(q: Q, a: string, b: string): Promise<string[]> {
  const rows = rowsOf(await q.raw(`
    SELECT x.signal_id::text AS id
      FROM entity_signals x
      JOIN entity_signals y ON y.entity_id = ? AND y.signal_id = x.signal_id
     WHERE x.entity_id = ?
     ORDER BY x.signal_at DESC
  `, [b, a]))
  return rows.map(r => String(r.id))
}
