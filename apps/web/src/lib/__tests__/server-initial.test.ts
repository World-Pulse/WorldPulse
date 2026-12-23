import { describe, it, expect, vi, beforeEach } from 'vitest'

// What a page's view starts from, fetched on the server (Dec 14, 2026): the reference pages fetched only in the
// browser, and AI crawlers got their frames with no data. Null whenever the API doesn't answer as expected, so the
// view falls back to fetching in the browser
const cachedFetch = vi.fn()
vi.mock('../server-fetch', () => ({ cachedFetch: (...a: unknown[]) => cachedFetch(...a) }))

import { initialData, dataList, dataItems, dataObject, firstWindowWithAny, forgetLastGood } from '../server-initial'

const answer = (body: unknown, ok = true) => ({ ok, json: async () => body })

describe('initialData', () => {
  beforeEach(() => cachedFetch.mockReset())

  it("asks the API's address the view asks for, and keeps what pick takes", async () => {
    cachedFetch.mockResolvedValue(answer({ success: true, data: [{ id: 1 }] }))
    expect(await initialData('/api/v1/outages/summary', dataList)).toEqual([{ id: 1 }])
    const [url, ttl, timeout] = cachedFetch.mock.calls[0]
    expect(String(url)).toMatch(/\/api\/v1\/outages\/summary$/)
    expect([ttl, timeout]).toEqual([300_000, 4_000])
  })

  it('is null on an error status, a failed fetch, a timeout or an answer of another shape', async () => {
    cachedFetch.mockResolvedValueOnce(answer({ data: [1] }, false))
    expect(await initialData('/x', dataList)).toBeNull()
    cachedFetch.mockRejectedValueOnce(new Error('timeout'))
    expect(await initialData('/x', dataList)).toBeNull()
    cachedFetch.mockResolvedValueOnce(answer({ data: { not: 'a list' } }))
    expect(await initialData('/x', dataList)).toBeNull()
    cachedFetch.mockResolvedValueOnce({ ok: true, json: async () => { throw new SyntaxError('not JSON') } })
    expect(await initialData('/x', dataList)).toBeNull()
  })
})

describe('the picks', () => {
  it('take body.data as a list, body.data.items as a list, or body.data as an object', () => {
    expect(dataList({ data: [1, 2] })).toEqual([1, 2])
    expect(dataList({ data: { items: [] } })).toBeNull()
    expect(dataItems({ data: { items: [3] } })).toEqual([3])
    expect(dataItems({ data: [3] })).toBeNull()
    expect(dataObject({ data: { a: 1 } })).toEqual({ a: 1 })
    expect(dataObject({ data: [1] })).toBeNull()
    for (const pick of [dataList, dataItems, dataObject]) {
      expect(pick(null)).toBeNull()
      expect(pick({})).toBeNull()
    }
  })
})

describe('firstWindowWithAny', () => {
  beforeEach(() => { cachedFetch.mockReset(); forgetLastGood() })
  const events = (n: number) => answer({ data: { events: Array.from({ length: n }, (_, i) => ({ id: i })) } })
  const pick = (b: unknown) => { const v = (b as { data?: { events?: unknown } })?.data?.events; return Array.isArray(v) ? v : null }

  it('gives the shortest window with any events, asking no further', async () => {
    cachedFetch.mockResolvedValueOnce(events(0)).mockResolvedValueOnce(events(3)).mockResolvedValueOnce(events(9))
    const got = await firstWindowWithAny([48, 168, 720], h => `/x?hours=${h}`, pick)
    expect(got).toEqual({ hours: 168, list: [{ id: 0 }, { id: 1 }, { id: 2 }] })
    expect(cachedFetch).toHaveBeenCalledTimes(2)
  })

  it('the first window, empty, when none has any; and what it has when the API stops answering', async () => {
    cachedFetch.mockResolvedValue(events(0))
    expect(await firstWindowWithAny([48, 168, 720], h => `/x?hours=${h}`, pick)).toEqual({ hours: 48, list: [] })
    cachedFetch.mockReset()
    forgetLastGood()
    cachedFetch.mockResolvedValueOnce(events(0)).mockRejectedValueOnce(new Error('timeout'))
    expect(await firstWindowWithAny([48, 168, 720], h => `/x?hours=${h}`, pick)).toEqual({ hours: 48, list: [] })
    cachedFetch.mockReset()
    forgetLastGood()
    cachedFetch.mockRejectedValueOnce(new Error('timeout'))
    expect(await firstWindowWithAny([48, 168, 720], h => `/x?hours=${h}`, pick)).toBeNull()
  })
})

describe('the last good answer (Dec 14, 2026)', () => {
  beforeEach(() => { cachedFetch.mockReset(); forgetLastGood(); vi.useRealTimers() })

  it("stands in when a fresh one doesn't come in time, up to 6 hours", async () => {
    vi.useFakeTimers({ now: new Date('2026-12-15T03:00:00Z') })
    cachedFetch.mockResolvedValueOnce(answer({ data: [1, 2] }))
    expect(await initialData('/api/v1/cyber/summary', dataList)).toEqual([1, 2])
    cachedFetch.mockRejectedValueOnce(new Error('timeout'))
    expect(await initialData('/api/v1/cyber/summary', dataList)).toEqual([1, 2])
    cachedFetch.mockResolvedValueOnce(answer({}, false))
    expect(await initialData('/api/v1/cyber/summary', dataList)).toEqual([1, 2])
    vi.setSystemTime(new Date('2026-12-15T09:01:00Z'))
    cachedFetch.mockRejectedValueOnce(new Error('timeout'))
    expect(await initialData('/api/v1/cyber/summary', dataList)).toBeNull()
  })

  it('is kept per address, and a fresh answer replaces it', async () => {
    cachedFetch.mockResolvedValueOnce(answer({ data: [1] }))
    await initialData('/a', dataList)
    cachedFetch.mockRejectedValueOnce(new Error('timeout'))
    expect(await initialData('/b', dataList)).toBeNull()
    cachedFetch.mockResolvedValueOnce(answer({ data: [9] }))
    expect(await initialData('/a', dataList)).toEqual([9])
    cachedFetch.mockRejectedValueOnce(new Error('timeout'))
    expect(await initialData('/a', dataList)).toEqual([9])
  })
})
