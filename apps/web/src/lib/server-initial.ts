import { cachedFetch } from './server-fetch'

const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

/**
 * What a page's view starts from, fetched on the server so it is in the page itself (Dec 14, 2026). The reference pages
 * (food security, labor rights, outages, cables...) fetched their data only in the browser, and AI crawlers, which
 * don't run a page's code, got a frame with none of it. `path` is the API address the view asks for by default, so the
 * API's cache serves both; `pick` takes what the view keeps from the answer. Null when the API doesn't answer within
 * `timeoutMs` or answers something else: the view then fetches it in the browser, as before.
 */
export async function initialData<T>(path: string, pick: (body: unknown) => T | null | undefined, ttlMs = 300_000, timeoutMs = 4_000): Promise<T | null> {
  let value: T | null = null
  try {
    const res = await cachedFetch(`${API_BASE}${path}`, ttlMs, timeoutMs)
    if (res.ok) value = pick(await res.json()) ?? null
  } catch { /* the last good answer below, or the browser fetches it */ }
  if (value !== null) {
    lastGood.set(path, { at: Date.now(), value })
    return value
  }
  // Dec 14, 2026, 10:25 PM: with the website's server busy (84% of a processor, serving crawlers), its asks to the API
  // missed the 4 s limit for about two minutes, and cyber threats, digital rights, AI infrastructure and food security
  // went out with no data (91-256 words, against 1,528-3,545). The last good answer, up to 6 hours old, is better than none
  const kept = lastGood.get(path)
  return kept && Date.now() - kept.at < LAST_GOOD_MS ? kept.value as T : null
}

/** The last good answer of each address, kept up to LAST_GOOD_MS for when a fresh one doesn't come in time */
const lastGood = new Map<string, { at: number; value: unknown }>()
const LAST_GOOD_MS = 6 * 3_600_000

/** For tests: forget the kept answers */
export function forgetLastGood(): void { lastGood.clear() }

/** body.data, when it is a list */
export const dataList = <T,>(body: unknown): T[] | null => {
  const d = (body as { data?: unknown } | null)?.data
  return Array.isArray(d) ? d as T[] : null
}

/** body.data.items, when it is a list */
export const dataItems = <T,>(body: unknown): T[] | null => {
  const d = (body as { data?: { items?: unknown } } | null)?.data?.items
  return Array.isArray(d) ? d as T[] : null
}

/** body.data, when it is an object */
export const dataObject = <T,>(body: unknown): T | null => {
  const d = (body as { data?: unknown } | null)?.data
  return d && typeof d === 'object' && !Array.isArray(d) ? d as T : null
}

/**
 * The shortest of `windows` (hours, shortest first) whose list isn't empty, with that list (Dec 14, 2026): a feed that
 * has been quiet for two days (no space weather alert since Dec 2; no outage stored after Dec 13) showed readers and
 * AI crawlers an empty page, where a longer window had the latest events. The view opens on that window, its button
 * shown as chosen. With nothing in any of them: the first window and its empty list. Null when the API doesn't answer.
 */
export async function firstWindowWithAny<T>(windows: number[], path: (hours: number) => string,
  pick: (body: unknown) => T[] | null | undefined): Promise<{ hours: number; list: T[] } | null> {
  let first: { hours: number; list: T[] } | null = null
  for (const hours of windows) {
    const list = await initialData<T[]>(path(hours), pick)
    if (list === null) return first
    if (list.length > 0) return { hours, list }
    first ??= { hours, list }
  }
  return first
}
