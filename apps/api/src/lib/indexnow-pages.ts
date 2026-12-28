/**
 * IndexNow for the country pages and the Daily Briefing (Dec 24, 2026; Dot's AI-answer checks in the shared Notion
 * queue, Devon, 1:08 AM ET: "Yes"). AI answers quoted Sudan's country page from a copy ten days old (Dec 14) and,
 * asked for a daily world news briefing, linked the home page rather than /briefing. lib/indexnow.ts sends the story
 * pages and lib/indexnow-reports.ts the coverage-gap reports; this sends the other pages that change every day, in the
 * same 10-minute tick:
 *
 * - A country's page (/countries/<CC>), for the countries on the sitemap's 7-day list (GET /api/v1/countries?window=7d
 *   &limit=200, as the countries route keeps it in Redis: nothing is queried for them here), when its newest verified
 *   report is newer than at its last send, at most once in COUNTRY_RESEND_MS: its counts move all day.
 * - The Daily Briefing (/briefing) once each new briefing is written (PULSE's newest daily_briefing post, the one the
 *   page shows), at most once in BRIEFING_RESEND_MS.
 *
 * The pages due go in one IndexNow request. A page is marked sent only when IndexNow answers 200 or 202; one it didn't
 * take is tried again after RETRY_MS, and after a 429 every IndexNow request waits an hour (PAUSE_KEY). Every
 * submission is logged page by page: GET /api/v1/public/indexnow, sitePages.
 */
import { redis } from '../db/redis'
import { logger } from './logger'
import { INDEXNOW_HOST, PAUSE_KEY, submitToIndexNow } from './indexnow'

const SITE = `https://${INDEXNOW_HOST}`

/** page → its state (JSON PageState) */
export const PAGES_STATE_KEY = 'indexnow:pages:state'
/** Every submission, newest first (JSON PageLogEntry), the last LOG_KEEP */
export const PAGES_LOG_KEY = 'indexnow:pages:log'
export const LOG_KEEP = 300
/** The last pass, for GET /api/v1/public/indexnow */
export const PAGES_LAST_KEY = 'indexnow:pages:last'
/** One pass at a time across processes, so a page can't go twice */
export const PAGES_LOCK_KEY = 'indexnow:pages:lock'

/** A country's page goes again at most once a day */
export const COUNTRY_RESEND_MS = 24 * 3_600_000
/** The briefing is written once a day; a little under a day, so each new one goes within a tick of being written */
export const BRIEFING_RESEND_MS = 20 * 3_600_000
/** A request IndexNow didn't take is tried again an hour later */
export const RETRY_MS = 3_600_000

/** The sitemap's country list as the countries route keeps it (routes/countries.ts: window 7d, limit 200, all categories) */
export const COUNTRY_LIST_KEY = 'countries:index:v2:7d:200:all'
/** Codes the API counts reports under that are not a country with a page (apps/web lib/country-list.ts NOT_A_COUNTRY) */
const NOT_A_COUNTRY = new Set(['UK', 'ZZ', 'EU', 'UN'])

export type PageKind = 'country' | 'briefing'

export interface PageState {
  /** What the page showed when IndexNow last took it: a country's newest verified report, the briefing's written time */
  mark: string
  /** When IndexNow last took it (ms), 0 for never */
  sentAt: number
  /** IndexNow's last answer for it */
  status: number | null
  /** When IndexNow last didn't take it (ms) */
  failedAt?: number
}

export interface PageLogEntry {
  url: string
  kind: PageKind
  /** When it went (ISO) */
  at: string
  /** IndexNow's answer (HTTP status), null when the request couldn't be sent */
  status: number | null
  /** IndexNow took it (200 or 202) */
  accepted: boolean
  /** new: never sent; changed: a newer verified report or a new briefing since it was sent */
  reason: 'new' | 'changed'
  mark: string
}

export interface PageCandidate { url: string; kind: PageKind; mark: string }

export function countryPage(code: string): string {
  return `${SITE}/countries/${code.toUpperCase()}`
}

export const BRIEFING_PAGE = `${SITE}/briefing`

/**
 * The country pages to look at, from the kept list: the real countries (a two-letter code the API knows by name, as
 * the sitemap takes them), each marked with its newest verified report
 */
export function countryCandidates(list: unknown): PageCandidate[] {
  const countries = (list as { countries?: unknown } | null)?.countries
  if (!Array.isArray(countries)) return []
  const out: PageCandidate[] = []
  const seen = new Set<string>()
  for (const c of countries as Array<Record<string, unknown> | null>) {
    const code = typeof c?.code === 'string' ? c.code.toUpperCase() : ''
    if (!/^[A-Z]{2}$/.test(code) || NOT_A_COUNTRY.has(code) || seen.has(code)) continue
    // the API names a stray code by the code itself: no page of its own
    const name = typeof c?.name === 'string' ? c.name : ''
    if (!name || name.toUpperCase() === code) continue
    const t = Date.parse(String(c?.latest_signal_at ?? ''))
    if (!Number.isFinite(t)) continue
    seen.add(code)
    out.push({ url: countryPage(code), kind: 'country', mark: new Date(t).toISOString() })
  }
  return out
}

/**
 * Whether a page should go now: never taken and not failed within RETRY_MS ('new'), or taken, changed since (a newer
 * mark) and past its resend gap ('changed'). Null otherwise.
 */
export function pageDue(kind: PageKind, st: PageState | undefined, mark: string, now: number): 'new' | 'changed' | null {
  if (!mark) return null
  if (st?.failedAt && now - st.failedAt < RETRY_MS) return null
  if (!st || !st.sentAt) return 'new'
  if (st.mark === mark) return null
  return now - st.sentAt >= (kind === 'country' ? COUNTRY_RESEND_MS : BRIEFING_RESEND_MS) ? 'changed' : null
}

export interface PagesPass { at: string; looked: number; due: number; sent: number; status: number | null; paused?: boolean; busy?: boolean }

export interface PagesDeps {
  fetchFn?: typeof fetch
  /** The sitemap's country list (default: as the countries route keeps it) */
  countryList?: () => Promise<unknown>
  /** When the newest Daily Briefing was written (ISO), null when there is none */
  latestBriefingAt?: () => Promise<string | null>
}

async function keptCountryList(): Promise<unknown> {
  const raw = await redis.get(COUNTRY_LIST_KEY)
  if (!raw) return null
  try { return (JSON.parse(raw) as { value?: unknown }).value ?? null } catch { return null }
}

/** When PULSE wrote its newest Daily Briefing: the post GET /api/v1/pulse/latest?content_type=daily_briefing gives */
async function latestBriefingAt(): Promise<string | null> {
  // imported here, so the route that reads the log doesn't load the database to start
  const [{ db }, { PULSE_USER_ID }] = await Promise.all([import('../db/postgres.js'), import('./pulse/constants.js')])
  const row = await db('posts')
    .where('author_id', PULSE_USER_ID)
    .where('deleted_at', null)
    .where('pulse_content_type', 'daily_briefing')
    .orderBy('created_at', 'desc')
    .first('created_at') as { created_at?: Date | string } | undefined
  const t = row?.created_at ? new Date(row.created_at).getTime() : NaN
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

async function readStates(): Promise<Record<string, PageState>> {
  const raw = (await redis.hgetall(PAGES_STATE_KEY)) ?? {}
  const out: Record<string, PageState> = {}
  for (const [url, v] of Object.entries(raw)) {
    try { out[url] = JSON.parse(v) as PageState } catch { /* a broken record is made again */ }
  }
  return out
}

/** Newest submission first; one submission's pages in the order they went (LPUSH puts its last value first) */
async function writeLog(entries: PageLogEntry[]): Promise<void> {
  if (!entries.length) return
  await redis.lpush(PAGES_LOG_KEY, ...entries.map(e => JSON.stringify(e)).reverse())
  await redis.ltrim(PAGES_LOG_KEY, 0, LOG_KEEP - 1)
}

/** The newest submissions and the last pass, for GET /api/v1/public/indexnow */
export async function readPagesLog(limit = 100): Promise<{ submissions: PageLogEntry[]; pass: PagesPass | null }> {
  const [rows, last] = await Promise.all([redis.lrange(PAGES_LOG_KEY, 0, Math.max(0, limit - 1)), redis.get(PAGES_LAST_KEY)])
  const submissions: PageLogEntry[] = []
  for (const r of rows ?? []) {
    try { submissions.push(JSON.parse(r) as PageLogEntry) } catch { /* skip */ }
  }
  let pass: PagesPass | null = null
  try { pass = last ? JSON.parse(last) as PagesPass : null } catch { /* none */ }
  return { submissions, pass }
}

/** One pass: the country pages and the briefing that are due go in one IndexNow request */
export async function runPagesIndexNow(now = Date.now(), deps: PagesDeps = {}): Promise<PagesPass> {
  const at = new Date(now).toISOString()
  if (await redis.get(PAUSE_KEY)) return { at, looked: 0, due: 0, sent: 0, status: null, paused: true }
  const mine = await redis.set(PAGES_LOCK_KEY, '1', 'EX', 300, 'NX')
  if (!mine) return { at, looked: 0, due: 0, sent: 0, status: null, busy: true }
  try {
    const [list, briefingAt] = await Promise.all([
      (deps.countryList ?? keptCountryList)().catch(() => null),
      (deps.latestBriefingAt ?? latestBriefingAt)().catch(() => null),
    ])
    const candidates = countryCandidates(list)
    if (briefingAt) candidates.push({ url: BRIEFING_PAGE, kind: 'briefing', mark: briefingAt })
    const states = await readStates()
    const due: Array<PageCandidate & { reason: 'new' | 'changed' }> = []
    for (const c of candidates) {
      const reason = pageDue(c.kind, states[c.url], c.mark, now)
      if (reason) due.push({ ...c, reason })
    }

    let status: number | null = null
    if (due.length > 0) {
      status = await submitToIndexNow(due.map(d => d.url), deps.fetchFn)
      const accepted = status === 200 || status === 202
      const marks: Record<string, string> = {}
      for (const d of due) {
        const prev = states[d.url]
        const st: PageState = accepted
          ? { mark: d.mark, sentAt: now, status }
          : { mark: prev?.mark ?? '', sentAt: prev?.sentAt ?? 0, status, failedAt: now }
        marks[d.url] = JSON.stringify(st)
      }
      await redis.hset(PAGES_STATE_KEY, marks)
      if (status === 429) await redis.set(PAUSE_KEY, '1', 'EX', 3_600)
      await writeLog(due.map(d => ({ url: d.url, kind: d.kind, at, status, accepted, reason: d.reason, mark: d.mark })))
    }

    const pass: PagesPass = { at, looked: candidates.length, due: due.length, sent: status === 200 || status === 202 ? due.length : 0, status }
    await redis.set(PAGES_LAST_KEY, JSON.stringify(pass), 'EX', 7 * 86_400)
    if (due.length > 0 && pass.sent === 0) logger.warn(pass, 'IndexNow did not take the country pages and briefing')
    else if (due.length > 0) logger.info(pass, 'IndexNow: country pages and briefing sent')
    return pass
  } finally {
    await redis.del(PAGES_LOCK_KEY).catch(() => {})
  }
}
