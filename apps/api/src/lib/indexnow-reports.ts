/**
 * IndexNow for the coverage-gap reports (Dec 12, 2026; Devon, 4:25 PM, approved before Week 50: "Submit each dated
 * report once it's publicly reachable. Resubmit only if the published content materially changes. Do the same for the
 * rolling page, but don't submit it on every job run. Log the URL, time, and response so we can tell what was
 * accepted."). The story job (lib/indexnow.ts) sends story pages only; this runs in the same 10-minute tick.
 *
 * - A finished week's report (/under-reported/<YYYY>-W<ww>, the last WARM_FINISHED_WEEKS, the ones the sitemap lists)
 *   goes once its figures are made and its page answers 200. It goes again only when what it publishes materially
 *   changes: its ranking, a crisis's people displaced or outlets (at home and abroad), the share of articles it shows
 *   or its cite line, at most once in WEEK_RESEND_MS (a finished week is remade once a day).
 * - The last 7 days (/under-reported) goes the same way, but a material change there is a change in its ranking
 *   (which countries, in what order), at most once in ROLLING_RESEND_MS: its counts move all day, and a change in them
 *   alone doesn't send it.
 * - A page sent is looked at again once an hour at most; one never sent, every tick until it can go. A request
 *   IndexNow doesn't take is tried again an hour later; after a 429 every IndexNow request waits an hour (PAUSE_KEY).
 * - Every submission is logged, page by page: the page, when, IndexNow's answer, whether it took it, why it went (new,
 *   changed) and the figures' fingerprint. GET /api/v1/public/indexnow reads the log (routes/indexnow.ts).
 * - The two pages sent by hand at 4:23 PM ET on Dec 12 (IndexNow answered 200) start the log as sent, so they don't
 *   go twice: their fingerprint is taken at the first look, and they go again only on a material change.
 * - From Dec 13, 2026 a report's page leads with its finding in words (lib/coverage-gap-finding.ts): a finished week's
 *   finding is part of what it publishes, and the last 7 days' page changed form, so each page sent before goes once
 *   more, after its resend gap. A page goes only once it shows its finding (FINDING_MARK), so a resend made while the
 *   site is still being deployed waits for the new page rather than sending the old one to be crawled.
 */
import { createHash } from 'node:crypto'
import { redis } from '../db/redis'
import { logger } from './logger'
import { INDEXNOW_HOST, PAUSE_KEY, submitToIndexNow } from './indexnow'
import { keptCoverageGap, WARM_FINISHED_WEEKS, type CoverageGap } from './coverage-gap'
import { coverageGapCitation } from './coverage-gap-citation'
import { coverageGapFinding } from './coverage-gap-finding'
import { isoWeekOf, previousWeek, parseWeek, weekName, type IsoWeek } from './week'

const SITE = `https://${INDEXNOW_HOST}`

/** page → its state (JSON ReportState) */
export const REPORT_STATE_KEY = 'indexnow:reports:state'
/** Every submission, newest first (JSON ReportLogEntry), the last LOG_KEEP */
export const REPORT_LOG_KEY = 'indexnow:reports:log'
export const LOG_KEEP = 200
/** One pass at a time across processes, so a page can't go twice */
export const REPORT_LOCK_KEY = 'indexnow:reports:lock'

/** A sent page's figures are looked at once an hour at most */
export const CHECK_MS = 3_600_000
/** A request IndexNow didn't take is tried again an hour later */
export const RETRY_MS = 3_600_000
/** A finished week's report goes again at most once in 12 hours, as the story pages do (lib/indexnow.ts RESEND_MS) */
export const WEEK_RESEND_MS = 12 * 3_600_000
/** The last 7 days goes again at most once a day */
export const ROLLING_RESEND_MS = 24 * 3_600_000
const REACH_TIMEOUT_MS = 20_000
const USER_AGENT = 'WorldPulse-Autopilot IndexNow check (+https://world-pulse.io)'

export type ReportKind = 'week' | 'rolling'

export interface ReportState {
  /** The figures' fingerprint when IndexNow last took the page; null when sent by hand (taken at the first look) */
  fp: string | null
  /** When IndexNow last took it (ms), 0 for never */
  sentAt: number
  /** IndexNow's last answer for it */
  status: number | null
  /** When its figures were last looked at (ms) */
  checkedAt: number
  /** When IndexNow last didn't take it (ms) */
  failedAt?: number
  /** Its page's answer when it was last due but not reachable */
  unreachable?: number | null
}

export interface ReportLogEntry {
  url: string
  kind: ReportKind
  /** When it went (ISO) */
  at: string
  /** IndexNow's answer (HTTP status), null when the request couldn't be sent */
  status: number | null
  /** IndexNow took it (200 or 202) */
  accepted: boolean
  /** new: never sent; changed: its published figures materially changed; by hand: sent by hand */
  reason: 'new' | 'changed' | 'by hand'
  /** The figures' fingerprint when it went */
  fp: string | null
}

/** A report's page: a finished week's, or the last 7 days' */
export function reportPage(week: string | null): string {
  return week ? `${SITE}/under-reported/${week}` : `${SITE}/under-reported`
}

/** The two pages sent by hand on Dec 12, 2026 at 4:23 PM ET (21:23:14 UTC); IndexNow answered 200 */
export const HAND_SENT: ReadonlyArray<{ url: string; kind: ReportKind; at: string; status: number }> = [
  { url: reportPage('2026-W49'), kind: 'week', at: '2026-12-12T21:23:14.000Z', status: 200 },
  { url: reportPage(null), kind: 'rolling', at: '2026-12-12T21:23:14.000Z', status: 200 },
]

const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16)

/** The share of articles as the page shows it (CoverageGapView): one decimal under 10%, whole above */
export function shownShare(share: number): string {
  const pct = (Number(share) || 0) * 100
  return pct < 10 ? pct.toFixed(1) : String(Math.round(pct))
}

/** What a finished week's page publishes that matters: its ranking and figures, the share it shows, its cite line */
export function weekFingerprint(g: CoverageGap): string {
  return hash({
    week: g.week,
    unhcrYear: g.unhcrYear,
    crises: g.crises.map(c => [c.rank, c.code, c.displaced, c.outlets, c.outletsHome, c.outletsAbroad]),
    share: shownShare(g.totals.crisisShare),
    cite: coverageGapCitation(g).text,
    // the finding the page leads with (Dec 13, 2026): its figures' words, the same for a finished week once made
    finding: coverageGapFinding(g),
  })
}

/** What matters on the last 7 days' page: its ranking (which countries, in what order); its counts move all day */
export function rollingFingerprint(g: CoverageGap): string {
  // the page's form: from Dec 13, 2026 it leads with its finding, so a ranking sent before goes once more
  return hash({ order: g.crises.map(c => c.code), leads: 'finding' })
}

/** The pages looked at: the last 7 days and the last WARM_FINISHED_WEEKS finished weeks (the sitemap's) */
export function reportPages(now: Date): Array<{ url: string; kind: ReportKind; week: IsoWeek | null }> {
  const pages: Array<{ url: string; kind: ReportKind; week: IsoWeek | null }> = [{ url: reportPage(null), kind: 'rolling', week: null }]
  let w = isoWeekOf(now)
  for (let i = 0; i < WARM_FINISHED_WEEKS; i++) {
    w = previousWeek(w)
    pages.push({ url: reportPage(weekName(w)), kind: 'week', week: w })
  }
  return pages
}

export type Due = { url: string; kind: ReportKind; fp: string; reason: 'new' | 'changed'; mark?: string }

/** What a report's page shows when it leads with its finding (CoverageGapView's data-finding paragraph) */
export const FINDING_MARK = 'data-finding'

/**
 * Whether a page should go now, from its state and its figures' fingerprint now (null: not made yet): never taken
 * and not failed within the hour ('new'); or taken, its figures materially changed since, and its resend gap passed
 * ('changed'). Null otherwise.
 */
export function dueReason(kind: ReportKind, st: ReportState | undefined, fp: string | null, now: number): 'new' | 'changed' | null {
  if (!fp) return null
  if (st?.failedAt && now - st.failedAt < RETRY_MS) return null
  if (!st || !st.sentAt) return 'new'
  if (st.fp === null || st.fp === fp) return null
  return now - st.sentAt >= (kind === 'week' ? WEEK_RESEND_MS : ROLLING_RESEND_MS) ? 'changed' : null
}

/**
 * The page's answer to a plain GET (no redirects followed), or null when it didn't answer; with `mark`, whether a page
 * answering 200 shows it (Dec 13, 2026: the finding it leads with)
 */
export async function pageCheck(url: string, fetchFn: typeof fetch = fetch, mark?: string): Promise<{ status: number | null; shows: boolean }> {
  try {
    const res = await fetchFn(url, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(REACH_TIMEOUT_MS) })
    if (res.status === 200 && mark) return { status: 200, shows: (await res.text().catch(() => '')).includes(mark) }
    await res.body?.cancel().catch(() => {})
    return { status: res.status, shows: !mark }
  } catch {
    return { status: null, shows: false }
  }
}

/** The page's answer to a plain GET (no redirects followed), or null when it didn't answer */
export async function pageStatus(url: string, fetchFn: typeof fetch = fetch): Promise<number | null> {
  return (await pageCheck(url, fetchFn)).status
}

export interface ReportPass { at: string; looked: number; due: number; sent: number; status: number | null; paused?: boolean; busy?: boolean }

export interface ReportDeps {
  fetchFn?: typeof fetch
  /** A report's figures as kept (null while a finished week is made) */
  gap?: (week: IsoWeek | null) => Promise<CoverageGap | null>
}

async function readStates(): Promise<Record<string, ReportState>> {
  const raw = (await redis.hgetall(REPORT_STATE_KEY)) ?? {}
  const out: Record<string, ReportState> = {}
  for (const [url, v] of Object.entries(raw)) {
    try { out[url] = JSON.parse(v) as ReportState } catch { /* a broken record is made again */ }
  }
  return out
}

async function writeLog(entries: ReportLogEntry[]): Promise<void> {
  if (!entries.length) return
  await redis.lpush(REPORT_LOG_KEY, ...entries.map(e => JSON.stringify(e)))
  await redis.ltrim(REPORT_LOG_KEY, 0, LOG_KEEP - 1)
}

/** One pass: look at the reports that are due a look, and send the ones that should go in one IndexNow request */
export async function runReportIndexNow(now = Date.now(), deps: ReportDeps = {}): Promise<ReportPass> {
  const at = new Date(now).toISOString()
  const fetchFn = deps.fetchFn ?? fetch
  const gap = deps.gap ?? ((week: IsoWeek | null) => keptCoverageGap(week, new Date(now)))
  if (await redis.get(PAUSE_KEY)) return { at, looked: 0, due: 0, sent: 0, status: null, paused: true }
  if (await redis.set(REPORT_LOCK_KEY, at, 'EX', 300, 'NX') !== 'OK') return { at, looked: 0, due: 0, sent: 0, status: null, busy: true }
  try {
    return await reportPass(now, at, fetchFn, gap)
  } finally {
    await redis.del(REPORT_LOCK_KEY).catch(() => {})
  }
}

async function reportPass(now: number, at: string, fetchFn: typeof fetch, gap: (week: IsoWeek | null) => Promise<CoverageGap | null>): Promise<ReportPass> {
  const states = await readStates()
  const changed: Record<string, ReportState> = {}
  // the pages sent by hand start the log, once
  const handLog: ReportLogEntry[] = []
  for (const h of HAND_SENT) {
    if (states[h.url]) continue
    states[h.url] = changed[h.url] = { fp: null, sentAt: Date.parse(h.at), status: h.status, checkedAt: 0 }
    handLog.push({ url: h.url, kind: h.kind, at: h.at, status: h.status, accepted: true, reason: 'by hand', fp: null })
  }

  let looked = 0
  const due: Due[] = []
  for (const p of reportPages(new Date(now))) {
    const st = states[p.url]
    // a page sent is looked at once an hour; one never sent, every tick until it can go
    if (st?.sentAt && now - st.checkedAt < CHECK_MS) continue
    looked += 1
    let g: CoverageGap | null = null
    try { g = await gap(p.week) } catch (err) { logger.warn({ err, url: p.url }, 'IndexNow reports: figures not available') }
    const fp = g ? (p.kind === 'week' ? weekFingerprint(g) : rollingFingerprint(g)) : null
    const next: ReportState = { ...(st ?? { fp: null, sentAt: 0, status: null, checkedAt: 0 }), checkedAt: now }
    // sent by hand: the fingerprint is the one it has now (a finished week's figures stay; the ranking moves slowly)
    if (fp && next.sentAt && next.fp === null) next.fp = fp
    const reason = dueReason(p.kind, next, fp, now)
    if (fp && reason) due.push({ url: p.url, kind: p.kind, fp, reason, ...(g && coverageGapFinding(g) ? { mark: FINDING_MARK } : {}) })
    states[p.url] = changed[p.url] = next
  }

  // publicly reachable: the page itself answers 200 (a week under way redirects; one not made yet fails)
  const ready: Due[] = []
  for (const d of due) {
    const { status, shows } = await pageCheck(d.url, fetchFn, d.mark)
    if (status === 200 && shows) ready.push(d)
    // the site not deployed with the finding yet: looked at again next hour, nothing failed
    else if (status === 200) logger.info({ url: d.url }, 'IndexNow reports: the page does not show its finding yet; it goes once it does')
    else changed[d.url] = { ...changed[d.url]!, unreachable: status }
  }

  let status: number | null = null
  const log: ReportLogEntry[] = [...handLog]
  if (ready.length) {
    status = await submitToIndexNow(ready.map(d => d.url), fetchFn)
    const accepted = status === 200 || status === 202
    for (const d of ready) {
      log.push({ url: d.url, kind: d.kind, at, status, accepted, reason: d.reason, fp: d.fp })
      const prev = changed[d.url]!
      changed[d.url] = accepted
        ? { fp: d.fp, sentAt: now, status, checkedAt: now }
        : { ...prev, status, failedAt: now }
    }
    if (status === 429) await redis.set(PAUSE_KEY, '1', 'EX', 3_600)
    if (accepted) logger.info({ urls: ready.map(d => d.url), status }, 'IndexNow: reports sent')
    else logger.warn({ urls: ready.map(d => d.url), status }, 'IndexNow did not take the reports')
  }

  const writes: Record<string, string> = {}
  for (const [url, st] of Object.entries(changed)) writes[url] = JSON.stringify(st)
  if (Object.keys(writes).length) await redis.hset(REPORT_STATE_KEY, writes)
  await writeLog(log)
  return { at, looked, due: due.length, sent: status === 200 || status === 202 ? ready.length : 0, status }
}

/** What GET /api/v1/public/indexnow shows: the submissions, newest first, and each report page's state */
export async function readReportLog(limit = 100): Promise<{
  submissions: ReportLogEntry[]
  pages: Array<{ url: string; sentAt: string | null; status: number | null; fingerprint: string | null; checkedAt: string | null; failedAt: string | null; unreachable: number | null }>
}> {
  const raw = await redis.lrange(REPORT_LOG_KEY, 0, Math.max(0, Math.min(limit, LOG_KEEP) - 1))
  const submissions: ReportLogEntry[] = []
  for (const r of raw ?? []) {
    try { submissions.push(JSON.parse(r) as ReportLogEntry) } catch { /* skipped */ }
  }
  const iso = (ms: number | undefined) => (ms && Number.isFinite(ms) ? new Date(ms).toISOString() : null)
  const states = await readStates()
  // the last 7 days first, then the weeks, newest first
  const order = (url: string) => {
    const m = /\/under-reported\/(\d{4}-W\d{2})$/.exec(url)
    const w = m ? parseWeek(m[1]!) : null
    return w ? -(w.year * 100 + w.week) : -Infinity
  }
  const pages = Object.entries(states)
    .sort(([a], [b]) => order(a) - order(b))
    .map(([url, s]) => ({
      url, sentAt: iso(s.sentAt), status: s.status ?? null, fingerprint: s.fp ?? null,
      checkedAt: iso(s.checkedAt), failedAt: iso(s.failedAt), unreachable: s.unreachable ?? null,
    }))
  return { submissions, pages }
}
