/**
 * IndexNow for the country pages and the Daily Briefing (lib/indexnow-pages.ts, Dec 24, 2026; Dot's AI-answer checks,
 * Devon, 1:08 AM ET: "Yes"): each country page on the sitemap's 7-day list goes when its newest verified report is
 * newer than at its last send, at most once a day; /briefing goes once each new briefing is written. One request per
 * pass, marked sent only when IndexNow takes it, logged page by page.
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
// the pass reads the briefing's time through deps in these tests: the database must never be reached
vi.mock('../db/postgres', () => ({ db: vi.fn(() => { throw new Error('no database in this test') }) }))

import {
  runPagesIndexNow, readPagesLog, countryCandidates, pageDue, countryPage, BRIEFING_PAGE,
  PAGES_STATE_KEY, PAGES_LOG_KEY, PAGES_LOCK_KEY, PAGES_LAST_KEY, COUNTRY_LIST_KEY, COUNTRY_RESEND_MS, BRIEFING_RESEND_MS, RETRY_MS,
  type PageLogEntry, type PageState, type PagesDeps,
} from '../lib/indexnow-pages'
import { PAUSE_KEY, INDEXNOW_KEY } from '../lib/indexnow'
import { registerIndexNowRoutes } from '../routes/indexnow'

const NOW = Date.parse('2026-12-24T12:10:00.000Z')
const HOUR = 3_600_000
const SD = countryPage('SD')
const UA = countryPage('UA')

let countries: Array<Record<string, unknown>> = []
let briefingAt: string | null = null

function net(status = 200) {
  const posts: string[][] = []
  const fetchFn = vi.fn(async (url: unknown, init?: RequestInit) => {
    expect(String(url)).toBe('https://api.indexnow.org/indexnow')
    const body = JSON.parse(String(init?.body)) as { urlList: string[]; key: string; host: string }
    expect(body.key).toBe(INDEXNOW_KEY)
    expect(body.host).toBe('world-pulse.io')
    posts.push(body.urlList)
    return new Response(null, { status })
  }) as unknown as typeof fetch
  return { fetchFn, posts }
}

const deps = (fetchFn: typeof fetch): PagesDeps => ({ fetchFn, countryList: async () => ({ countries }), latestBriefingAt: async () => briefingAt })
const log = (): PageLogEntry[] => (lists.get(PAGES_LOG_KEY) ?? []).map(x => JSON.parse(x))
const state = (url: string): PageState => JSON.parse(hashes.get(PAGES_STATE_KEY)!.get(url)!)

beforeEach(() => {
  strings.clear()
  hashes.clear()
  lists.clear()
  countries = [
    { code: 'SD', name: 'Sudan', latest_signal_at: '2026-12-24T05:43:00.000Z' },
    { code: 'UA', name: 'Ukraine', latest_signal_at: '2026-12-24T11:58:00.000Z' },
  ]
  briefingAt = '2026-12-24T11:04:09.000Z'
})

describe('which country pages there are', () => {
  it("the real countries on the list, as the sitemap takes them, each marked with its newest verified report", () => {
    const got = countryCandidates({ countries: [
      { code: 'sd', name: 'Sudan', latest_signal_at: '2026-12-24T05:43:00Z' },
      { code: 'UK', name: 'United Kingdom', latest_signal_at: '2026-12-24T05:00:00Z' },   // repeats GB
      { code: 'ZZ', name: 'Unknown', latest_signal_at: '2026-12-24T05:00:00Z' },
      { code: 'XK', name: 'XK', latest_signal_at: '2026-12-24T05:00:00Z' },                // a stray: named by its code
      { code: 'GBR', name: 'United Kingdom', latest_signal_at: '2026-12-24T05:00:00Z' },
      { code: 'FR', name: 'France', latest_signal_at: null },                              // no verified report
      { code: 'SD', name: 'Sudan', latest_signal_at: '2026-12-23T00:00:00Z' },             // twice: the first counts
      null,
    ] })
    expect(got).toEqual([{ url: 'https://world-pulse.io/countries/SD', kind: 'country', mark: '2026-12-24T05:43:00.000Z' }])
    expect(countryCandidates(null)).toEqual([])
    expect(countryCandidates({ countries: 'nope' })).toEqual([])
  })

  it('a page goes when never taken, or when it changed after its resend gap; not within an hour of a failure', () => {
    expect(pageDue('country', undefined, 'a', NOW)).toBe('new')
    expect(pageDue('country', undefined, '', NOW)).toBeNull()
    const sent: PageState = { mark: 'a', sentAt: NOW - 2 * HOUR, status: 200 }
    expect(pageDue('country', sent, 'a', NOW)).toBeNull()
    expect(pageDue('country', sent, 'b', NOW)).toBeNull()                                 // changed, within the day
    expect(pageDue('country', { ...sent, sentAt: NOW - COUNTRY_RESEND_MS }, 'b', NOW)).toBe('changed')
    expect(pageDue('country', { ...sent, sentAt: NOW - COUNTRY_RESEND_MS }, 'a', NOW)).toBeNull()   // a day on, unchanged
    expect(pageDue('briefing', { ...sent, sentAt: NOW - BRIEFING_RESEND_MS + 1 }, 'b', NOW)).toBeNull()
    expect(pageDue('briefing', { ...sent, sentAt: NOW - BRIEFING_RESEND_MS }, 'b', NOW)).toBe('changed')
    const failed: PageState = { mark: '', sentAt: 0, status: 500, failedAt: NOW - RETRY_MS + 1 }
    expect(pageDue('country', failed, 'a', NOW)).toBeNull()
    expect(pageDue('country', { ...failed, failedAt: NOW - RETRY_MS }, 'a', NOW)).toBe('new')
  })
})

describe('a pass', () => {
  it('sends every page due in one request and logs each; then nothing until a page changes and its gap is up', async () => {
    const n = net()
    const pass = await runPagesIndexNow(NOW, deps(n.fetchFn))
    expect(n.posts).toEqual([[SD, UA, BRIEFING_PAGE]])
    expect(pass).toMatchObject({ looked: 3, due: 3, sent: 3, status: 200 })
    expect(log().map(e => [e.url, e.kind, e.reason, e.status, e.accepted])).toEqual([
      [SD, 'country', 'new', 200, true], [UA, 'country', 'new', 200, true], [BRIEFING_PAGE, 'briefing', 'new', 200, true],
    ])
    expect(state(SD)).toEqual({ mark: '2026-12-24T05:43:00.000Z', sentAt: NOW, status: 200 })
    expect(JSON.parse(strings.get(PAGES_LAST_KEY)!)).toMatchObject({ due: 3, sent: 3 })
    expect(strings.has(PAGES_LOCK_KEY)).toBe(false)

    // ten minutes on: Ukraine has a newer report, but it went within the day
    countries[1]!.latest_signal_at = '2026-12-24T12:05:00.000Z'
    const n2 = net()
    expect(await runPagesIndexNow(NOW + 10 * 60_000, deps(n2.fetchFn))).toMatchObject({ due: 0, sent: 0, status: null })
    expect(n2.posts).toEqual([])

    // a day on: Ukraine goes again, Sudan (no newer report) doesn't; tomorrow's briefing goes once written
    briefingAt = '2026-12-25T11:02:00.000Z'
    const n3 = net()
    await runPagesIndexNow(NOW + COUNTRY_RESEND_MS, deps(n3.fetchFn))
    expect(n3.posts).toEqual([[UA, BRIEFING_PAGE]])
    expect(log().slice(0, 2).map(e => [e.url, e.reason])).toEqual([[UA, 'changed'], [BRIEFING_PAGE, 'changed']])
    expect(state(UA).mark).toBe('2026-12-24T12:05:00.000Z')
  })

  it("marks nothing sent when IndexNow doesn't take it, and tries again an hour later", async () => {
    const n = net(500)
    expect(await runPagesIndexNow(NOW, deps(n.fetchFn))).toMatchObject({ due: 3, sent: 0, status: 500 })
    expect(state(SD)).toMatchObject({ sentAt: 0, status: 500, failedAt: NOW })
    expect(log().map(e => e.accepted)).toEqual([false, false, false])
    const n2 = net()
    await runPagesIndexNow(NOW + 30 * 60_000, deps(n2.fetchFn))
    expect(n2.posts).toEqual([])
    await runPagesIndexNow(NOW + RETRY_MS, deps(n2.fetchFn))
    expect(n2.posts).toEqual([[SD, UA, BRIEFING_PAGE]])
    expect(state(SD)).toEqual({ mark: '2026-12-24T05:43:00.000Z', sentAt: NOW + RETRY_MS, status: 200 })
  })

  it('waits an hour after a 429, and sends nothing while IndexNow is paused or another pass runs', async () => {
    const n = net(429)
    await runPagesIndexNow(NOW, deps(n.fetchFn))
    expect(strings.get(PAUSE_KEY)).toBe('1')
    const n2 = net()
    expect(await runPagesIndexNow(NOW + RETRY_MS, deps(n2.fetchFn))).toMatchObject({ paused: true, sent: 0 })
    expect(n2.posts).toEqual([])
    strings.delete(PAUSE_KEY)
    strings.set(PAGES_LOCK_KEY, '1')
    expect(await runPagesIndexNow(NOW + RETRY_MS, deps(n2.fetchFn))).toMatchObject({ busy: true, sent: 0 })
    expect(n2.posts).toEqual([])
    expect(strings.get(PAGES_LOCK_KEY)).toBe('1')   // another pass's lock is left alone
  })

  it("reads the country list as the countries route keeps it, and skips the countries when nothing is kept", async () => {
    const n = net()
    await runPagesIndexNow(NOW, { fetchFn: n.fetchFn, latestBriefingAt: async () => null })
    expect(n.posts).toEqual([])                     // nothing kept, no briefing: no request
    strings.set(COUNTRY_LIST_KEY, JSON.stringify({ at: NOW - 60_000, value: { countries } }))
    await runPagesIndexNow(NOW, { fetchFn: n.fetchFn, latestBriefingAt: async () => null })
    expect(n.posts).toEqual([[SD, UA]])
    strings.set(COUNTRY_LIST_KEY, 'not json')
    briefingAt = null
    expect(await runPagesIndexNow(NOW + COUNTRY_RESEND_MS, { fetchFn: n.fetchFn, latestBriefingAt: async () => null })).toMatchObject({ looked: 0, due: 0 })
  })

  it('goes on with the countries when the briefing time cannot be read', async () => {
    const n = net()
    await runPagesIndexNow(NOW, { ...deps(n.fetchFn), latestBriefingAt: async () => { throw new Error('db down') } })
    expect(n.posts).toEqual([[SD, UA]])
  })
})

describe('GET /api/v1/public/indexnow', () => {
  it('shows the country pages and briefing sent, newest first, and their last pass', async () => {
    await runPagesIndexNow(NOW, deps(net().fetchFn))
    const app = Fastify({ logger: false })
    await app.register(registerIndexNowRoutes, { prefix: '/api/v1/public/indexnow' })
    const res = await app.inject({ method: 'GET', url: '/api/v1/public/indexnow' })
    expect(res.statusCode).toBe(200)
    const d = res.json().data
    expect(d.sitePages.map((e: PageLogEntry) => e.url)).toEqual([SD, UA, BRIEFING_PAGE])
    expect(d.sitePages[2]).toMatchObject({ kind: 'briefing', status: 200, accepted: true, reason: 'new', mark: '2026-12-24T11:04:09.000Z' })
    expect(d.sitePagesPass).toMatchObject({ looked: 3, due: 3, sent: 3, status: 200 })
    expect(d.reports).toEqual([])
    expect((await readPagesLog(1)).submissions).toHaveLength(1)
  })
})
