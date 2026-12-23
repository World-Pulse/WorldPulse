/**
 * IndexNow for the coverage-gap reports (lib/indexnow-reports.ts, Dec 12, 2026; Devon: "Submit each dated report once
 * it's publicly reachable. Resubmit only if the published content materially changes. Do the same for the rolling
 * page, but don't submit it on every job run. Log the URL, time, and response so we can tell what was accepted.")
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const strings = new Map<string, string>()
const hashes = new Map<string, Map<string, string>>()
const lists = new Map<string, string[]>()
vi.mock('../db/redis', () => ({
  redis: {
    get: vi.fn(async (k: string) => strings.get(k) ?? null),
    set: vi.fn(async (k: string, v: string, ...opts: unknown[]) => {
      if (opts.includes('NX') && strings.has(k)) return null
      strings.set(k, v)
      return 'OK'
    }),
    del: vi.fn(async (k: string) => (strings.delete(k) ? 1 : 0)),
    hgetall: vi.fn(async (k: string) => Object.fromEntries(hashes.get(k) ?? new Map())),
    hset: vi.fn(async (k: string, obj: Record<string, string>) => {
      const h = hashes.get(k) ?? new Map<string, string>()
      for (const [f, v] of Object.entries(obj)) h.set(f, v)
      hashes.set(k, h)
      return Object.keys(obj).length
    }),
    hdel: vi.fn(async () => 0),
    lpush: vi.fn(async (k: string, ...vals: string[]) => {
      const l = lists.get(k) ?? []
      for (const v of vals) l.unshift(v)
      lists.set(k, l)
      return l.length
    }),
    ltrim: vi.fn(async (k: string, start: number, stop: number) => { lists.set(k, (lists.get(k) ?? []).slice(start, stop + 1)); return 'OK' }),
    lrange: vi.fn(async (k: string, start: number, stop: number) => (lists.get(k) ?? []).slice(start, stop + 1)),
  },
}))
vi.mock('../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }))
vi.mock('../routes/stories', () => ({ keptStorySitemap: vi.fn(async () => null) }))
vi.mock('../lib/coverage-gap', () => ({ keptCoverageGap: vi.fn(async () => null), WARM_FINISHED_WEEKS: 4 }))

import {
  runReportIndexNow, readReportLog, reportPage, weekFingerprint, rollingFingerprint, shownShare, dueReason,
  REPORT_STATE_KEY, REPORT_LOG_KEY, REPORT_LOCK_KEY, WEEK_RESEND_MS, ROLLING_RESEND_MS, CHECK_MS, RETRY_MS,
  type ReportLogEntry, type ReportState,
} from '../lib/indexnow-reports'
import { PAUSE_KEY, LAST_KEY, INDEXNOW_KEY } from '../lib/indexnow'
import { parseWeek, weekBounds } from '../lib/week'
import type { CoverageGap } from '../lib/coverage-gap'
import { registerIndexNowRoutes } from '../routes/indexnow'

const HAND = Date.parse('2026-12-12T21:23:14.000Z')
const NOW = Date.parse('2026-12-12T21:40:00.000Z')   // Saturday of week 50: weeks 49 to 46 are the finished ones
const MIN = 60_000
const W = (w: string) => reportPage(w)
const ROLLING = reportPage(null)

function gap(week: string | null, over: Partial<CoverageGap> = {}, sudanOutlets = 101): CoverageGap {
  const b = week ? weekBounds(parseWeek(week)!) : { start: new Date('2026-12-05T21:00:00Z'), end: new Date('2026-12-12T21:00:00Z') }
  return {
    window: week ? 'week' : 'last7days', week, start: b.start.toISOString(), end: b.end.toISOString(), minDisplaced: 1_000_000, unhcrYear: 2025,
    crises: [
      { rank: 1, code: 'SD', name: 'Sudan', displaced: 12_900_000, inside: 9_000_000, abroad: 3_900_000, outlets: sudanOutlets, articles: 300, outletsHome: 19, outletsAbroad: 82, peoplePerOutlet: Math.round(12_900_000 / sudanOutlets), sites: [{ site: 'allafrica.com', articles: 9 }], stories: [{ id: 's1', title: 'A story', outlets: 23, verified: true }] },
      { rank: 2, code: 'SS', name: 'South Sudan', displaced: 3_800_000, inside: 2_000_000, abroad: 1_800_000, outlets: 34, articles: 60, outletsHome: 6, outletsAbroad: 28, peoplePerOutlet: 111_765, sites: [], stories: [] },
    ],
    mostCovered: [{ code: 'US', name: 'United States', outlets: 400, articles: 9_000 }],
    totals: { articles: 52_000, outlets: 1_400, countries: 160, crisisArticles: 5_200, crisisShare: 0.1, crisisDisplaced: 95_000_000 },
    generatedAt: '2026-12-12T08:00:00.000Z',
    ...over,
  }
}

/** The figures each page has now: by week name, or 'rolling' */
let figures: Record<string, CoverageGap | null> = {}
const deps = (fetchFn: typeof fetch) => ({ fetchFn, gap: async (w: { year: number; week: number } | null) => figures[w ? `${w.year}-W${String(w.week).padStart(2, '0')}` : 'rolling'] ?? null })

/**
 * IndexNow answering `status`; each page answering 200 unless set in `pages`, and leading with its finding (Dec 13,
 * 2026) unless listed in `old` (the site not deployed with it yet)
 */
function net(status = 200, pages: Record<string, number> = {}, old: string[] = []) {
  const posts: string[][] = []
  const gets: Array<{ url: string; init?: RequestInit }> = []
  const fetchFn = vi.fn(async (url: unknown, init?: RequestInit) => {
    const u = String(url)
    if (u === 'https://api.indexnow.org/indexnow') {
      const body = JSON.parse(String(init?.body)) as { urlList: string[]; key: string }
      expect(body.key).toBe(INDEXNOW_KEY)
      posts.push(body.urlList)
      return new Response(null, { status })
    }
    gets.push({ url: u, init })
    return new Response(old.includes(u) ? '<html><p>Under-reported crises</p></html>' : '<html><p data-finding="true">WorldPulse counted …</p></html>', { status: pages[u] ?? 200 })
  }) as unknown as typeof fetch
  return { fetchFn, posts, gets }
}

const log = (): ReportLogEntry[] => (lists.get(REPORT_LOG_KEY) ?? []).map(x => JSON.parse(x))
const state = (url: string): ReportState => JSON.parse(hashes.get(REPORT_STATE_KEY)!.get(url)!)

beforeEach(() => {
  strings.clear()
  hashes.clear()
  lists.clear()
  figures = { rolling: gap(null), '2026-W49': gap('2026-W49'), '2026-W48': gap('2026-W48'), '2026-W47': gap('2026-W47'), '2026-W46': gap('2026-W46') }
})

describe('what counts as a material change', () => {
  it("a finished week's ranking, figures, shown share and cite line, not its times, stories or sites", () => {
    const base = weekFingerprint(gap('2026-W48'))
    expect(weekFingerprint(gap('2026-W48', { generatedAt: '2026-12-13T08:00:00.000Z', mostCovered: [] }))).toBe(base)
    const g = gap('2026-W48')
    g.crises[0]!.stories = [{ id: 's9', title: 'Another story', outlets: 30, verified: true }]
    g.crises[0]!.sites = []
    expect(weekFingerprint(g)).toBe(base)
    expect(weekFingerprint(gap('2026-W48', {}, 102))).not.toBe(base)
    expect(weekFingerprint(gap('2026-W48', { totals: { ...gap('2026-W48').totals, crisisShare: 0.12 } }))).not.toBe(base)
    // the share as the page shows it: a move it doesn't show is no change
    expect(weekFingerprint(gap('2026-W48', { totals: { ...gap('2026-W48').totals, crisisShare: 0.1002 } }))).toBe(base)
    expect(shownShare(0.0612)).toBe('6.1')
    expect(shownShare(0.1049)).toBe('10')
  })

  it("the last 7 days' ranking only: its counts move all day", () => {
    const base = rollingFingerprint(gap(null))
    expect(rollingFingerprint(gap(null, {}, 140))).toBe(base)
    const swapped = gap(null)
    swapped.crises = [{ ...swapped.crises[1]!, rank: 1 }, { ...swapped.crises[0]!, rank: 2 }]
    expect(rollingFingerprint(swapped)).not.toBe(base)
  })

  it('a page goes when never taken, or when changed after its resend gap; not within an hour of a failure', () => {
    expect(dueReason('week', undefined, 'a', NOW)).toBe('new')
    expect(dueReason('week', undefined, null, NOW)).toBeNull()
    const sent: ReportState = { fp: 'a', sentAt: NOW, status: 200, checkedAt: NOW }
    expect(dueReason('week', sent, 'a', NOW + 2 * WEEK_RESEND_MS)).toBeNull()
    expect(dueReason('week', sent, 'b', NOW + WEEK_RESEND_MS - MIN)).toBeNull()
    expect(dueReason('week', sent, 'b', NOW + WEEK_RESEND_MS)).toBe('changed')
    expect(dueReason('rolling', sent, 'b', NOW + WEEK_RESEND_MS)).toBeNull()
    expect(dueReason('rolling', sent, 'b', NOW + ROLLING_RESEND_MS)).toBe('changed')
    expect(dueReason('week', { fp: null, sentAt: 0, status: 500, checkedAt: NOW, failedAt: NOW }, 'a', NOW + RETRY_MS - MIN)).toBeNull()
    expect(dueReason('week', { fp: null, sentAt: 0, status: 500, checkedAt: NOW, failedAt: NOW }, 'a', NOW + RETRY_MS)).toBe('new')
  })
})

describe('runReportIndexNow', () => {
  it('first pass: the two pages sent by hand start the log and stay; the other finished weeks go once, in one request', async () => {
    const n = net()
    const pass = await runReportIndexNow(NOW, deps(n.fetchFn))
    expect(n.posts).toEqual([[W('2026-W48'), W('2026-W47'), W('2026-W46')]])
    expect(pass).toMatchObject({ looked: 5, due: 3, sent: 3, status: 200 })
    // reachable first: each page asked for itself, without following a redirect, as our own check
    expect(n.gets.map(g => g.url)).toEqual([W('2026-W48'), W('2026-W47'), W('2026-W46')])
    expect(n.gets[0]!.init).toMatchObject({ method: 'GET', redirect: 'manual' })
    expect(String((n.gets[0]!.init!.headers as Record<string, string>)['User-Agent'])).toMatch(/^WorldPulse-Autopilot/)
    // logged page by page: the page, when, the answer, taken or not, why
    expect(log()).toEqual([
      { url: W('2026-W46'), kind: 'week', at: new Date(NOW).toISOString(), status: 200, accepted: true, reason: 'new', fp: weekFingerprint(figures['2026-W46']!) },
      { url: W('2026-W47'), kind: 'week', at: new Date(NOW).toISOString(), status: 200, accepted: true, reason: 'new', fp: weekFingerprint(figures['2026-W47']!) },
      { url: W('2026-W48'), kind: 'week', at: new Date(NOW).toISOString(), status: 200, accepted: true, reason: 'new', fp: weekFingerprint(figures['2026-W48']!) },
      { url: ROLLING, kind: 'rolling', at: '2026-12-12T21:23:14.000Z', status: 200, accepted: true, reason: 'by hand', fp: null },
      { url: W('2026-W49'), kind: 'week', at: '2026-12-12T21:23:14.000Z', status: 200, accepted: true, reason: 'by hand', fp: null },
    ])
    // the pages sent by hand take the fingerprint they have now, keeping when they went
    expect(state(W('2026-W49'))).toMatchObject({ fp: weekFingerprint(figures['2026-W49']!), sentAt: HAND, status: 200 })
    expect(state(ROLLING)).toMatchObject({ fp: rollingFingerprint(figures.rolling!), sentAt: HAND })
  })

  it('not on every run: a page sent is looked at again after an hour, and an unchanged one never goes again', async () => {
    await runReportIndexNow(NOW, deps(net().fetchFn))
    const n = net()
    expect(await runReportIndexNow(NOW + 10 * MIN, deps(n.fetchFn))).toMatchObject({ looked: 0, due: 0, sent: 0 })
    expect(await runReportIndexNow(NOW + CHECK_MS + MIN, deps(n.fetchFn))).toMatchObject({ looked: 5, due: 0, sent: 0 })
    expect(await runReportIndexNow(NOW + 3 * ROLLING_RESEND_MS, deps(n.fetchFn))).toMatchObject({ due: 0 })
    expect(n.posts).toEqual([])
    expect(log()).toHaveLength(5)
  })

  it('a finished week goes again when its figures change, but not within 12 hours of the last time', async () => {
    await runReportIndexNow(NOW, deps(net().fetchFn))
    figures['2026-W48'] = gap('2026-W48', {}, 102)
    const n = net()
    await runReportIndexNow(NOW + CHECK_MS + MIN, deps(n.fetchFn))
    expect(n.posts).toEqual([])
    await runReportIndexNow(NOW + WEEK_RESEND_MS + MIN, deps(n.fetchFn))
    expect(n.posts).toEqual([[W('2026-W48')]])
    expect(log()[0]).toMatchObject({ url: W('2026-W48'), reason: 'changed', accepted: true, fp: weekFingerprint(figures['2026-W48']!) })
  })

  it('the last 7 days: its counts moving send nothing; a new ranking sends it, at most once a day', async () => {
    await runReportIndexNow(NOW, deps(net().fetchFn))
    const n = net()
    figures.rolling = gap(null, {}, 140)
    await runReportIndexNow(NOW + ROLLING_RESEND_MS + MIN, deps(n.fetchFn))
    expect(n.posts).toEqual([])
    const g = gap(null)
    g.crises = [{ ...g.crises[1]!, rank: 1 }, { ...g.crises[0]!, rank: 2 }]
    figures.rolling = g
    // a day after it went by hand: not yet two hours after the first look
    await runReportIndexNow(HAND + ROLLING_RESEND_MS - 30 * MIN + 2 * CHECK_MS, deps(n.fetchFn))
    expect(n.posts).toEqual([[ROLLING]])
    expect(log()[0]).toMatchObject({ url: ROLLING, kind: 'rolling', reason: 'changed', accepted: true })
  })

  it('waits for a week not made yet and a page that does not answer 200, and sends each once it can', async () => {
    figures['2026-W46'] = null
    const n1 = net(200, { [W('2026-W47')]: 500 })
    await runReportIndexNow(NOW, deps(n1.fetchFn))
    expect(n1.posts).toEqual([[W('2026-W48')]])
    expect(state(W('2026-W47'))).toMatchObject({ sentAt: 0, unreachable: 500 })
    figures['2026-W46'] = gap('2026-W46')
    const n2 = net()
    await runReportIndexNow(NOW + 10 * MIN, deps(n2.fetchFn))
    expect(n2.posts).toEqual([[W('2026-W47'), W('2026-W46')]])
  })

  it('sends a report once its page leads with its finding: one still without it waits for it, nothing failed', async () => {
    const n1 = net(200, {}, [W('2026-W48')])
    await runReportIndexNow(NOW, deps(n1.fetchFn))
    expect(n1.posts).toEqual([[W('2026-W47'), W('2026-W46')]])
    expect(state(W('2026-W48'))).toMatchObject({ sentAt: 0 })
    expect(state(W('2026-W48'))).not.toHaveProperty('unreachable')
    const n2 = net()
    await runReportIndexNow(NOW + 10 * MIN, deps(n2.fetchFn))
    expect(n2.posts).toEqual([[W('2026-W48')]])
  })

  it("a finished week's finding is part of what it publishes; the last 7 days' page goes once more in its new form", () => {
    const g = figures['2026-W48']!
    // the people per outlet are in the finding's words, not the figures' list: a change there alone changes it
    const moved = { ...g, crises: g.crises.map((c, i) => (i === 0 ? { ...c, peoplePerOutlet: c.peoplePerOutlet + 1 } : c)) }
    expect(weekFingerprint(moved)).not.toBe(weekFingerprint(g))
    expect(rollingFingerprint(figures.rolling!)).toBe(rollingFingerprint({ ...figures.rolling!, generatedAt: '2026-12-13T00:00:00.000Z' }))
  })

  it('one pass at a time: a pass under way elsewhere sends nothing; the lock goes when a pass ends', async () => {
    strings.set(REPORT_LOCK_KEY, 'another process')
    const n = net()
    expect(await runReportIndexNow(NOW, deps(n.fetchFn))).toMatchObject({ busy: true, sent: 0 })
    expect(n.posts).toEqual([])
    strings.delete(REPORT_LOCK_KEY)
    await runReportIndexNow(NOW, deps(n.fetchFn))
    expect(n.posts).toHaveLength(1)
    expect(strings.has(REPORT_LOCK_KEY)).toBe(false)
  })

  it('logs a request IndexNow does not take, tries it again an hour later, and waits an hour after a 429', async () => {
    const n1 = net(500)
    await runReportIndexNow(NOW, deps(n1.fetchFn))
    expect(log().slice(0, 3).map(e => [e.status, e.accepted])).toEqual([[500, false], [500, false], [500, false]])
    const n2 = net()
    await runReportIndexNow(NOW + 10 * MIN, deps(n2.fetchFn))
    expect(n2.posts).toEqual([])
    await runReportIndexNow(NOW + RETRY_MS + MIN, deps(n2.fetchFn))
    expect(n2.posts).toEqual([[W('2026-W48'), W('2026-W47'), W('2026-W46')]])

    strings.clear(); hashes.clear(); lists.clear()
    await runReportIndexNow(NOW, deps(net(429).fetchFn))
    expect(strings.get(PAUSE_KEY)).toBe('1')
    expect(await runReportIndexNow(NOW + 10 * MIN, deps(net().fetchFn))).toMatchObject({ paused: true, sent: 0 })
  })
})

describe('GET /api/v1/public/indexnow', () => {
  it('shows the submissions, newest first, each page and the story pass', async () => {
    await runReportIndexNow(NOW, deps(net().fetchFn))
    strings.set(LAST_KEY, JSON.stringify({ at: '2026-12-12T21:30:00.000Z', listed: 4800, sent: 12, status: 200, forgot: 0, tried: 12 }))
    const app = Fastify({ logger: false })
    await app.register(registerIndexNowRoutes, { prefix: '/api/v1/public/indexnow' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/public/indexnow' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['access-control-allow-origin']).toBe('*')
    const d = res.json().data
    expect(d.reports).toHaveLength(5)
    expect(d.reports[0]).toMatchObject({ url: W('2026-W46'), status: 200, accepted: true, reason: 'new' })
    // the last 7 days first, then the weeks, newest first
    expect(d.pages.map((p: { url: string }) => p.url)).toEqual([ROLLING, W('2026-W49'), W('2026-W48'), W('2026-W47'), W('2026-W46')])
    expect(d.pages[1]).toMatchObject({ sentAt: '2026-12-12T21:23:14.000Z', status: 200 })
    expect(d.storyPass).toMatchObject({ sent: 12, status: 200 })
    expect(d.paused).toBe(false)
    expect((await readReportLog(2)).submissions).toHaveLength(2)
  })
})
