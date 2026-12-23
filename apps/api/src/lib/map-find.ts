/**
 * Finding a plane or a ship anywhere by what a reader types (Dec 9, 2026; the map's search box. Devon, Dec 8: "can I
 * search a flight number or ship or satellite and find it anywhere on the map?"). Planes by call sign (BAW117), by
 * flight number as a ticket shows it (BA117: each airline using BA, from the standing data's airlines file), by
 * registration or by transponder code; ships by name, MMSI, IMO number or call sign. Only what the API already holds is
 * read (the planes' and ships' snapshots); each column searched is made into keys once per snapshot, so a search costs
 * a few milliseconds after the first.
 */

import { standingFile } from './aircraft-route'

/** What text is compared on: capitals, letters and digits only, accents gone ("Maersk Essen" → "MAERSKESSEN") */
export function findKey(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return ''
  return String(v).normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** How well a key fits what was asked: 3 the same, 2 starting with it, 1 holding it (3 characters or more), 0 not */
export function foldedScore(key: string, query: string): number {
  if (!key || !query) return 0
  if (key === query) return 3
  if (key.startsWith(query)) return 2
  if (query.length >= 3 && key.includes(query)) return 1
  return 0
}

const folded = new WeakMap<object, Map<number, string[]>>()

/** One column of a snapshot's rows as keys, made once for that rows array */
export function foldedColumn(rows: unknown[][], index: number): string[] {
  let byIndex = folded.get(rows)
  if (!byIndex) { byIndex = new Map(); folded.set(rows, byIndex) }
  let col = byIndex.get(index)
  if (!col) {
    col = rows.map(r => (Array.isArray(r) ? findKey(r[index]) : ''))
    byIndex.set(index, col)
  }
  return col
}

export interface FindColumn { index: number; name: string }
export interface FindMatch { row: unknown[]; score: number; on: string }

/**
 * The rows that fit any of the queries best (each row's best score over the columns, the column it was found on in
 * `on`), ties to the row ranked higher (`rank`, then the snapshot's order), at most `limit`
 */
export function bestMatches(rows: unknown[][], columns: FindColumn[], queries: string[], limit: number, rank: (row: unknown[]) => number = () => 0): FindMatch[] {
  const asked = [...new Set(queries.filter(q => q.length >= 2))]
  if (!asked.length || !rows.length) return []
  const keys = columns.map(c => ({ name: c.name, keys: foldedColumn(rows, c.index) }))
  const found: Array<FindMatch & { at: number; rank: number }> = []
  for (let n = 0; n < rows.length; n++) {
    let best = 0, on = ''
    for (const c of keys) {
      const key = c.keys[n]!
      if (!key) continue
      for (const q of asked) {
        const s = foldedScore(key, q)
        if (s > best) { best = s; on = c.name }
      }
      if (best === 3) break
    }
    if (best > 0) found.push({ row: rows[n]!, score: best, on, at: n, rank: 0 })
  }
  for (const f of found) f.rank = rank(f.row)
  found.sort((a, b) => b.score - a.score || b.rank - a.rank || a.at - b.at)
  return found.slice(0, limit).map(({ row, score, on }) => ({ row, score, on }))
}

/** What a reader can search for: 2 to 40 characters, at least 2 of them letters or digits (null otherwise) */
export function findQuery(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 40) return null
  const q = findKey(v)
  return q.length >= 2 ? q : null
}

/**
 * The call signs a flight number as a ticket shows it may fly under: BA117 is BAW117 (British Airways) or SHT117 (its
 * shuttle), from the standing data's airlines file (kept a day); leading zeros go, as in call signs (BA0117 → BAW117).
 * Empty when the text isn't such a number or the file can't be read.
 */
export async function ticketCallsigns(query: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const m = /^([A-Z][A-Z0-9]|[0-9][A-Z])(\d{1,4}[A-Z]?)$/.exec(query)
  if (!m) return []
  let rows: Map<string, string[]> | null
  try {
    rows = await standingFile('airlines/schema-01/airlines.csv', fetchImpl)
  } catch {
    return []
  }
  if (!rows) return []
  let byIata = iataIndex.get(rows)
  if (!byIata) {
    byIata = new Map()
    // columns: Code, Name, ICAO, IATA
    for (const f of rows.values()) {
      const icao = f[2], iata = f[3]
      if (!icao || !iata || !/^[A-Z]{3}$/.test(icao)) continue
      const list = byIata.get(iata) ?? []
      list.push(icao)
      byIata.set(iata, list)
    }
    iataIndex.set(rows, byIata)
  }
  const number = m[2]!.replace(/^0+(?=\d)/, '')
  return (byIata.get(m[1]!) ?? []).map(icao => `${icao}${number}`)
}

const iataIndex = new WeakMap<object, Map<string, string[]>>()
