/**
 * IndexNow (lib/indexnow.ts, Dec 7, 2026): which story pages go to IndexNow and when, what the request says,
 * what a pass does with IndexNow's answer, and that the website serves the key file the request points to.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const strings = new Map<string, string>()
const hashes = new Map<string, Map<string, string>>()
vi.mock('../db/redis', () => ({
  redis: {
    get: vi.fn(async (k: string) => strings.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => { strings.set(k, v); return 'OK' }),
    hgetall: vi.fn(async (k: string) => Object.fromEntries(hashes.get(k) ?? new Map())),
    hset: vi.fn(async (k: string, obj: Record<string, string>) => {
      const h = hashes.get(k) ?? new Map<string, string>()
      for (const [f, v] of Object.entries(obj)) h.set(f, v)
      hashes.set(k, h)
      return Object.keys(obj).length
    }),
    hdel: vi.fn(async (k: string, ...fields: string[]) => {
      const h = hashes.get(k)
      let n = 0
      for (const f of fields) if (h?.delete(f)) n += 1
      return n
    }),
  },
}))
vi.mock('../lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }))

let listed: Array<{ id: string; updatedAt?: string }> = []
vi.mock('../routes/stories', () => ({
  keptStorySitemap: vi.fn(async () => ({ success: true, data: { stories: listed, days: 7, generatedAt: new Date().toISOString() } })),
}))

import {
  pagesToSend, runIndexNow, submitToIndexNow, indexNowEnabled, storyPage,
  INDEXNOW_KEY, INDEXNOW_KEY_LOCATION, SENT_KEY, LAST_KEY, PAUSE_KEY, RESEND_MS, MAX_URLS,
} from '../lib/indexnow'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
const NOW = Date.parse('2026-12-08T03:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()

function answering(status: number) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = []
  const fetchFn = vi.fn(async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) })
    return new Response(null, { status })
  }) as unknown as typeof fetch
  return { fetchFn, calls }
}

beforeEach(() => {
  strings.clear()
  hashes.clear()
  listed = []
})

describe('pagesToSend', () => {
  it('sends a page IndexNow has never had', () => {
    expect(pagesToSend([{ id: A, updatedAt: iso(NOW) }], {}, NOW)).toEqual([storyPage(A)])
  })

  it('does not send a page again while it is unchanged', () => {
    const sent = { [storyPage(A)]: String(NOW - 2 * RESEND_MS) }
    expect(pagesToSend([{ id: A, updatedAt: iso(NOW - 3 * RESEND_MS) }], sent, NOW)).toEqual([])
  })

  it('sends a changed page again only 12 hours after it was last sent', () => {
    const sentRecently = { [storyPage(A)]: String(NOW - 3_600_000) }
    expect(pagesToSend([{ id: A, updatedAt: iso(NOW - 60_000) }], sentRecently, NOW)).toEqual([])
    const sentLongAgo = { [storyPage(A)]: String(NOW - RESEND_MS - 60_000) }
    expect(pagesToSend([{ id: A, updatedAt: iso(NOW - 60_000) }], sentLongAgo, NOW)).toEqual([storyPage(A)])
  })

  it('skips ids that are not story ids and repeats, and keeps the sitemap order', () => {
    const out = pagesToSend([{ id: B }, { id: 'not-an-id' }, { id: A }, { id: B }], {}, NOW)
    expect(out).toEqual([storyPage(B), storyPage(A)])
  })

  it('stops at the protocol limit of 10,000 addresses', () => {
    const many = Array.from({ length: MAX_URLS + 5 }, (_, i) => ({ id: `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000` }))
    expect(pagesToSend(many, {}, NOW)).toHaveLength(MAX_URLS)
  })
})

describe('submitToIndexNow', () => {
  it('posts the host, the key, the key file and the pages', async () => {
    const { fetchFn, calls } = answering(200)
    expect(await submitToIndexNow([storyPage(A)], fetchFn)).toBe(200)
    expect(calls[0]!.url).toBe('https://api.indexnow.org/indexnow')
    expect(calls[0]!.body).toEqual({ host: 'world-pulse.io', key: INDEXNOW_KEY, keyLocation: INDEXNOW_KEY_LOCATION, urlList: [storyPage(A)] })
  })

  it('answers null when the request cannot be sent', async () => {
    const fetchFn = vi.fn(async () => { throw new Error('offline') }) as unknown as typeof fetch
    expect(await submitToIndexNow([storyPage(A)], fetchFn)).toBeNull()
  })
})

describe('runIndexNow', () => {
  it('marks the pages sent when IndexNow takes them, and records the pass', async () => {
    listed = [{ id: A, updatedAt: iso(NOW) }, { id: B, updatedAt: iso(NOW) }]
    const { fetchFn, calls } = answering(202)
    const pass = await runIndexNow(NOW, fetchFn)
    expect(pass).toMatchObject({ listed: 2, sent: 2, status: 202 })
    expect(calls[0]!.body.urlList).toEqual([storyPage(A), storyPage(B)])
    expect(hashes.get(SENT_KEY)?.get(storyPage(A))).toBe(String(NOW))
    expect(JSON.parse(strings.get(LAST_KEY)!)).toMatchObject({ sent: 2, tried: 2, status: 202 })
    // the next pass has nothing new to send
    const again = answering(200)
    expect(await runIndexNow(NOW + 600_000, again.fetchFn)).toMatchObject({ sent: 0, status: null })
    expect(again.calls).toHaveLength(0)
  })

  it('marks nothing when IndexNow turns the key away, so the pages go next time', async () => {
    listed = [{ id: A, updatedAt: iso(NOW) }]
    const { fetchFn } = answering(403)
    expect(await runIndexNow(NOW, fetchFn)).toMatchObject({ sent: 0, status: 403 })
    expect(hashes.get(SENT_KEY)?.size ?? 0).toBe(0)
  })

  it('waits an hour after a 429', async () => {
    listed = [{ id: A, updatedAt: iso(NOW) }]
    const { fetchFn } = answering(429)
    await runIndexNow(NOW, fetchFn)
    expect(strings.get(PAUSE_KEY)).toBe('1')
    const next = answering(200)
    expect(await runIndexNow(NOW + 600_000, next.fetchFn)).toMatchObject({ paused: true })
    expect(next.calls).toHaveLength(0)
  })

  it('forgets pages that left the sitemap, but not when the list comes back empty', async () => {
    hashes.set(SENT_KEY, new Map([[storyPage(C), String(NOW - 86_400_000)], [storyPage(A), String(NOW - 3_600_000)]]))
    listed = [{ id: A, updatedAt: iso(NOW - 7_200_000) }]
    const { fetchFn } = answering(200)
    expect(await runIndexNow(NOW, fetchFn)).toMatchObject({ forgot: 1, sent: 0 })
    expect([...hashes.get(SENT_KEY)!.keys()]).toEqual([storyPage(A)])
    listed = []
    await runIndexNow(NOW + 600_000, fetchFn)
    expect([...hashes.get(SENT_KEY)!.keys()]).toEqual([storyPage(A)])
  })
})

describe('indexNowEnabled', () => {
  it('runs in production only, and INDEXNOW=off turns it off', () => {
    expect(indexNowEnabled({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toBe(true)
    expect(indexNowEnabled({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toBe(false)
    expect(indexNowEnabled({ NODE_ENV: 'production', INDEXNOW: 'off' } as NodeJS.ProcessEnv)).toBe(false)
  })
})

describe('the key file', () => {
  it('is served at the site root with the key alone in it', () => {
    expect(INDEXNOW_KEY_LOCATION).toBe(`https://world-pulse.io/${INDEXNOW_KEY}.txt`)
    const file = resolve(__dirname, '../../../web/public', `${INDEXNOW_KEY}.txt`)
    expect(readFileSync(file, 'utf8')).toBe(INDEXNOW_KEY)
  })
})
