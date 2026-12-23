/**
 * The "related reports" counts on the reference pages' lists (/water-security, /digital-rights, /governance), made
 * in one pass and kept ready (Dec 14, 2026: Devon saw /water-security stuck on "Loading water security data...").
 *
 * Those lists counted one row at a time, one query after another: 47 counts over every report kept for water
 * security, 50 title searches for digital rights. A visitor who came once the list's hour in the cache had run out
 * waited 18 to 32 s (17.9, 28.3 and 32.2 s on Dec 14, at a load of 5.2 on 4 processors), and with few visitors that
 * was most of them. Now one grouped query per kind of count, kept in Redis and remade in the background
 * (lib/swr-cache.ts): no visitor waits for it, and before the first one is made a list answers at once without
 * counts (the routes then keep it a minute, not the hour).
 *
 * The title counts also stop matching a country's two-letter code anywhere in a headline. "%IN%" counted every
 * technology report with "in" in its title for India (14,997 in 30 days on Dec 14), "%AR%" counted "war" and "are"
 * for Argentina (10,088). A name now counts at the start of a word, so "Russian" still counts for Russia, as it
 * did, but "Somalia" no longer counts for Mali; the abbreviations headlines use for a few countries (US, UK, UAE)
 * count as whole words in capitals. Governance's counts asked for a "governance" category the reports don't have,
 * so they were always 0; they now count politics and elections reports.
 */
import type { Knex } from 'knex'
import { db } from '../db/postgres'
import { staleWhileRevalidate } from './swr-cache'

export type Counts = Record<string, number>

/** Fresh for an hour; then served while the next is made, up to a week old; one process makes it at a time */
export const COUNT_OPTS = { freshSeconds: 3_600, staleSeconds: 7 * 86_400, lockSeconds: 300 }

/** How long a route keeps a list made before any counts were (the counts then show within a minute) */
export const LIST_TTL_WITHOUT_COUNTS = 60

/** Reports per country code, every report kept: one grouped query */
export async function countByCountry(conn: Knex = db): Promise<Counts> {
  const rows = await conn('signals')
    .whereNotNull('country_code')
    .select('country_code')
    .count('id as n')
    .groupBy('country_code') as Array<{ country_code: unknown; n: unknown }>
  const out: Counts = {}
  for (const r of rows) {
    const code = String(r.country_code ?? '').trim().toUpperCase()
    if (code) out[code] = (out[code] ?? 0) + (Number(r.n) || 0)
  }
  return out
}

/** Reports per country code, every report kept (water security's "related_signals"), kept ready; null until first made */
export function reportsByCountry(): Promise<Counts | null> {
  return staleWhileRevalidate<Counts | null>('counts:by-country:v1', COUNT_OPTS, () => countByCountry(), async () => null)
}

/**
 * What a row's reports name in their titles: `names` at the start of a word, in any case ("Russia" in "Russian
 * hackers"), and `abbreviations` as whole words in exactly that case ("US", never "us")
 */
export interface Mention { id: string; names: string[]; abbreviations?: string[] }

/** The abbreviations headlines use for a few countries, by ISO code */
const ABBREVIATIONS: Record<string, string[]> = { US: ['US', 'USA', 'U.S.'], GB: ['UK', 'U.K.'], AE: ['UAE'] }
/** Other names headlines use for a country */
const OTHER_NAMES: Record<string, string[]> = { GB: ['Britain'] }

/** A country's Mention: its name, its other names and its abbreviations; never its two-letter code alone */
export function countryMention(code: string, name: string): Mention {
  const c = code.toUpperCase()
  return { id: c, names: [name, ...(OTHER_NAMES[c] ?? [])], abbreviations: [...(ABBREVIATIONS[c] ?? [])] }
}

const WORD = /[\p{L}\p{N}_]/u
const escape = (s: string) => s.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&')

/**
 * A Postgres regular expression (ARE) that matches any of `terms` and captures the match: each at the start of a
 * word (\m), and when `wholeWord`, also at its end (\M); a term that begins or ends with punctuation ("U.S.") skips
 * that side's mark, which would never match there. Null with no terms
 */
export function anyOf(terms: string[], wholeWord: boolean): string | null {
  const list = [...new Set(terms.map(t => t.trim()).filter(Boolean))].sort((a, b) => b.length - a.length || a.localeCompare(b))
  if (!list.length) return null
  const one = (t: string) =>
    (WORD.test(t[0]) ? '\\m' : '') + escape(t) + (wholeWord && WORD.test(t[t.length - 1]) ? '\\M' : '')
  return `(${list.map(one).join('|')})`
}

/** Limit a query on signals to titles that name the row, as reportsMentioning counts them */
export function whereMentions(q: Knex.QueryBuilder, m: Mention): Knex.QueryBuilder {
  const names = anyOf(m.names, false)
  const abbreviations = anyOf(m.abbreviations ?? [], true)
  return q.where(function () {
    if (names) this.orWhereRaw('title ~* ?', [names])
    if (abbreviations) this.orWhereRaw('title ~ ?', [abbreviations])
    if (!names && !abbreviations) this.whereRaw('false')
  })
}

/**
 * Reports of `categories` published in the last `days` days whose title names each row, by its id: one pass over
 * those reports for every row (two with abbreviations: one ignoring case, one in exact case)
 */
export async function countMentions(categories: string[], rows: Mention[], days = 30, conn: Knex = db): Promise<Counts> {
  const names = anyOf(rows.flatMap(r => r.names), false)
  const abbreviations = anyOf(rows.flatMap(r => r.abbreviations ?? []), true)
  if (!names && !abbreviations) return {}
  // What each match stands for: a name, lowercase (it matched in any case), or an abbreviation as written
  const keys: string[] = []
  const ids: string[] = []
  const exact: boolean[] = []
  for (const r of rows) {
    for (const n of r.names) if (n.trim()) { keys.push(n.trim().toLowerCase()); ids.push(r.id); exact.push(false) }
    for (const a of r.abbreviations ?? []) if (a.trim()) { keys.push(a.trim()); ids.push(r.id); exact.push(true) }
  }
  const passes: string[] = []
  const bindings: unknown[] = [categories, days]
  if (names) {
    passes.push(`SELECT r.id, lower(m[1]) AS k, false AS exact FROM recent r CROSS JOIN LATERAL regexp_matches(r.title, ?, 'gi') AS m`)
    bindings.push(names)
  }
  if (abbreviations) {
    passes.push(`SELECT r.id, m[1] AS k, true AS exact FROM recent r CROSS JOIN LATERAL regexp_matches(r.title, ?, 'g') AS m`)
    bindings.push(abbreviations)
  }
  bindings.push(keys, ids, exact)
  const res = await conn.raw(`
    WITH recent AS (
      SELECT id, title FROM signals
      WHERE category = ANY(?::category[]) AND published_at > now() - make_interval(days => ?) AND title IS NOT NULL
    ), hits AS (
      ${passes.join('\n      UNION ALL\n      ')}
    )
    SELECT t.id AS row_id, count(DISTINCT h.id)::int AS n
    FROM hits h
    JOIN unnest(?::text[], ?::text[], ?::boolean[]) AS t(k, id, exact) ON t.k = h.k AND t.exact = h.exact
    GROUP BY t.id`, bindings) as { rows?: Array<{ row_id: unknown; n: unknown }> }
  const out: Counts = {}
  for (const r of res.rows ?? []) out[String(r.row_id)] = Number(r.n) || 0
  return out
}

/**
 * countMentions, kept ready as reportsByCountry is; `list` names the list in the Redis key. Null until first made
 */
export function reportsMentioning(list: string, categories: string[], rows: Mention[], days = 30): Promise<Counts | null> {
  return staleWhileRevalidate<Counts | null>(`counts:mentions:v1:${list}:${days}`, COUNT_OPTS,
    () => countMentions(categories, rows, days), async () => null)
}

/**
 * Make counts a while after the API starts, so the first visitors find them ready (not in tests). Each call goes
 * through the counts' own function: with nothing kept it answers at once and makes them in the background
 */
export function warmCountsSoon(afterMs: number, ...makes: Array<() => Promise<unknown>>): void {
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return
  const timer = setTimeout(() => {
    for (const make of makes) void make().catch(() => { /* the next visitor tries again */ })
  }, afterMs)
  timer.unref?.()
}
