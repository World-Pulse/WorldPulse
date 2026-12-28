/**
 * The fast lane and "anything new?" (Dec 13, 2026; Devon, 9:49 PM: "Yes proceed"). The feeds most often first on a
 * story are read every 3 minutes; every read sends the feed's last ETag and Last-Modified, so an unchanged feed
 * answers 304 and costs almost nothing.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const lane = await import('../fast-lane')
const { fetchFeed, fetchUrl, noteLaneRead, readerTiming, readerTimingSummary } = await import('../news-rss')

describe('pickHotFeeds', () => {
  const readable = new Set(['a', 'b', 'c', 'd'])
  it('counts first reports by the feed the reader filed them under, most first', () => {
    const rows = [
      { feed: 'a', tags: ['news', 'rss', 'a'] }, { feed: 'b', tags: ['news', 'rss', 'b'] },
      { feed: 'a', tags: ['news', 'rss', 'a'] }, { feed: 'c', tags: [] }, { feed: 'a', tags: [] },
      { feed: 'b', tags: [] }, { feed: 'zz', tags: ['news', 'rss', 'zz'] },
    ]
    const hot = lane.pickHotFeeds(rows, readable, 2, Date.UTC(2026, 11, 14))
    expect(hot.ids).toEqual(['a', 'b'])
    expect(hot.counts).toEqual([3, 2])
    expect(hot.stories).toBe(7)
    expect(hot.covered).toBe(5)
    expect(hot.at).toBe('2026-12-14T00:00:00.000Z')
  })
  it('finds the feed among the tags when the third tag is not one, and passes over feeds it cannot read', () => {
    const rows = [
      { feed: 'news', tags: ['rss', 'news', 'x', 'd'] },  // repaired tags: d is the feed
      { feed: 'parked-one', tags: ['news', 'rss', 'parked-one'] },
      { feed: null, tags: null },
    ]
    const hot = lane.pickHotFeeds(rows, readable, 10)
    expect(hot.ids).toEqual(['d'])
    expect(hot.stories).toBe(3)
  })
  it('breaks ties by id, so the choice is stable', () => {
    const hot = lane.pickHotFeeds([{ feed: 'c' }, { feed: 'b' }], readable, 1)
    expect(hot.ids).toEqual(['b'])
  })
})

describe('pickFastReads', () => {
  const now = 1_000_000_000
  const MIN = 60_000
  it('reads the feeds not read for the gap, longest-unread first, at most max', () => {
    const last: Record<string, number | undefined> = { a: now - 2 * MIN, b: now - 10 * MIN, c: undefined, d: now - 4 * MIN, e: now - 5 * MIN }
    const pick = lane.pickFastReads(['a', 'b', 'c', 'd', 'e'], now, {
      canRead: () => true, lastRead: id => last[id], gap: 3 * MIN, max: 3,
    })
    expect(pick).toEqual(['c', 'b', 'e'])
  })
  it('leaves out feeds being read now, feeds it cannot read, and repeats', () => {
    const pick = lane.pickFastReads(['a', 'b', 'a', 'c'], now, {
      canRead: id => id !== 'c', lastRead: () => undefined, busy: new Set(['b']), gap: 3 * MIN, max: 9,
    })
    expect(pick).toEqual(['a'])
  })
})

describe('validators', () => {
  const url = 'https://example.com/feed'
  const now = Date.UTC(2026, 11, 14, 3)
  it('asks "anything new?" with what the last full answer sent, for the same address only', () => {
    const saved = { u: url, e: '"abc"', m: 'Mon, 14 Dec 2026 02:00:00 GMT', t: now - 60_000 }
    expect(lane.validatorHeaders(saved, url, now)).toEqual({ 'If-None-Match': '"abc"', 'If-Modified-Since': 'Mon, 14 Dec 2026 02:00:00 GMT' })
    expect(lane.validatorHeaders(saved, 'https://example.com/other', now)).toEqual({})
    expect(lane.validatorHeaders(null, url, now)).toEqual({})
  })
  it('reads in full once the last full answer is two hours old (a wrong 304 cannot hide articles longer)', () => {
    const saved = { u: url, e: '"abc"', t: now - lane.VALIDATORS_MAX_AGE_MS }
    expect(lane.validatorHeaders(saved, url, now)).toEqual({})
  })
  it('keeps the ETag and Last-Modified of a full answer, or nothing when it sent neither', () => {
    expect(lane.validatorsToKeep({ etag: ' W/"x" ', lastModified: undefined }, url, now)).toEqual({ u: url, e: 'W/"x"', t: now })
    expect(lane.validatorsToKeep({}, url, now)).toBeNull()
    expect(lane.parseValidators(JSON.stringify({ u: url, e: '"a"', t: now }))).toEqual({ u: url, e: '"a"', t: now })
    expect(lane.parseValidators('{bad')).toBeNull()
    expect(lane.parseValidators(null)).toBeNull()
  })
})

describe('lagBucket', () => {
  const now = Date.UTC(2026, 11, 14, 3)
  const ago = (min: number) => new Date(now - min * 60_000).toISOString()
  it('puts an article\'s wait in its bucket', () => {
    expect(lane.lagBucket(ago(1), now)).toBe(0)
    expect(lane.lagBucket(ago(3), now)).toBe(1)
    expect(lane.lagBucket(ago(7), now)).toBe(2)
    expect(lane.lagBucket(ago(15), now)).toBe(3)
    expect(lane.lagBucket(ago(30), now)).toBe(4)
    expect(lane.lagBucket(ago(120), now)).toBe(5)
  })
  it('leaves out dates that cannot be trusted', () => {
    expect(lane.lagBucket(undefined, now)).toBeNull()
    expect(lane.lagBucket('not a date', now)).toBeNull()
    expect(lane.lagBucket(ago(-5), now)).toBeNull()   // ahead of now
    expect(lane.lagBucket(ago(400), now)).toBeNull()  // a backlog
  })
})

describe('the reader\'s lanes', () => {
  it('counts reads, "not modified" answers, new reports and their waits per lane, into the timing note', () => {
    noteLaneRead('fast', { notModified: true, created: 0 })
    noteLaneRead('fast', { notModified: false, created: 2, lagBuckets: [0, 1] })
    noteLaneRead('cycle', { notModified: false, created: 1, lagBuckets: [3, 9] })
    expect(readerTiming.lanes.fast).toEqual({ reads: 2, not_modified: 1, created: 2, lag: [1, 1, 0, 0, 0, 0] })
    expect(readerTiming.lanes.cycle.lag).toEqual([0, 0, 0, 1, 0, 0])
    const s = readerTimingSummary()
    expect(s.not_modified).toBe(1)
    expect((s.lanes as Record<string, unknown>).fast).toEqual(readerTiming.lanes.fast)
  })
})

describe('fetchFeed', () => {
  let server: http.Server | null = null
  afterEach(async () => {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()))
    server = null
  })
  const FEED = '<?xml version="1.0"?><rss><channel><item><title>A</title><link>https://example.com/a</link></item></channel></rss>'
  const serve = async (): Promise<{ url: string; seen: http.IncomingHttpHeaders[] }> => {
    const seen: http.IncomingHttpHeaders[] = []
    server = http.createServer((req, res) => {
      seen.push(req.headers)
      if (req.url === '/moved') { res.writeHead(301, { Location: '/feed' }); res.end(); return }
      if (req.headers['if-none-match'] === '"v1"') { res.writeHead(304, { ETag: '"v1"' }); res.end(); return }
      res.writeHead(200, { 'Content-Type': 'application/rss+xml', ETag: '"v1"', 'Last-Modified': 'Mon, 14 Dec 2026 02:00:00 GMT' })
      res.end(FEED)
    })
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', () => resolve()))
    const { port } = server.address() as AddressInfo
    return { url: `http://127.0.0.1:${port}`, seen }
  }

  it('returns the body and validators of a full answer, and "not modified" when asked with them', async () => {
    const { url, seen } = await serve()
    const full = await fetchFeed(`${url}/feed`)
    expect(full).toEqual({ notModified: false, body: FEED, etag: '"v1"', lastModified: 'Mon, 14 Dec 2026 02:00:00 GMT' })
    const again = await fetchFeed(`${url}/feed`, { 'If-None-Match': '"v1"' })
    expect(again).toEqual({ notModified: true })
    expect(seen[1]!['if-none-match']).toBe('"v1"')
    expect(seen[1]!['user-agent']).toMatch(/^WorldPulse/)
  })
  it('asks again after a redirect, and fetchUrl still returns the body alone', async () => {
    const { url, seen } = await serve()
    expect(await fetchFeed(`${url}/moved`, { 'If-None-Match': '"v1"' })).toEqual({ notModified: true })
    expect(seen.map(h => h['if-none-match'])).toEqual(['"v1"', '"v1"'])
    expect(await fetchUrl(`${url}/moved`)).toBe(FEED)
  })
})

describe('the fast lane\'s pace (Dec 23, 2026; Devon: "Proceed", the 24-hour test\'s pace kept)', () => {
  it('reads 100 feeds every 3 minutes, at most 9 a tick, with no end date, and marks the choice with its rules', () => {
    expect(lane.FAST_LANE_SIZE).toBe(100)
    expect(lane.FAST_LANE_GAP_MS).toBe(3 * 60_000)
    expect(lane.FAST_LANE_MAX).toBe(9)
    expect(lane.fastLanePace()).toEqual({ size: 100, gap: 3 * 60_000, max: 9 })
    expect(lane.pickHotFeeds([{ feed: 'a' }], new Set(['a'])).v).toBe(lane.FAST_LANE_CHOICE_VERSION)
  })
  it('keeps the test\'s choice rules (100 feeds, ranked, version 3), so a restart reuses the choice kept in Redis', () => {
    expect(lane.FAST_LANE_CHOICE_SIZE).toBe(100)
    expect(lane.FAST_LANE_CHOICE_VERSION).toBe(3)
    const rows = Array.from({ length: 120 }, (_, i) => Array.from({ length: 120 - i }, () => ({ feed: `f${i}` }))).flat()
    const readable = new Set(Array.from({ length: 120 }, (_, i) => `f${i}`))
    const hot = lane.pickHotFeeds(rows, readable, lane.FAST_LANE_CHOICE_SIZE)
    expect(hot.ids).toHaveLength(100)
    expect(hot.ids.slice(0, 3)).toEqual(['f0', 'f1', 'f2'])
    expect(hot.v).toBe(3)
  })
  it('reads enough a tick: 9 every 15 seconds covers 100 feeds every 3 minutes', () => {
    const ticksPerGap = lane.FAST_LANE_GAP_MS / lane.FAST_LANE_TICK_MS
    expect(lane.FAST_LANE_MAX * ticksPerGap).toBeGreaterThanOrEqual(lane.FAST_LANE_SIZE)
  })
  it('calls the server busy above the limit, by the 5-minute load per processor', () => {
    expect(lane.serverBusy(1.25, () => [9, 5.2, 4], 4)).toEqual({ busy: true, perCpu: 1.3 })
    expect(lane.serverBusy(1.25, () => [9, 4.8, 4], 4)).toEqual({ busy: false, perCpu: 1.2 })
    expect(lane.serverBusy(1.5, () => [0, 0, 0], 0)).toEqual({ busy: false, perCpu: 0 })
  })
})

describe('the listed feeds, read fast on top of the choice (Dec 25, 2026; Devon: "Yes", the early-edge sources)', () => {
  it("reads the choice first, then each listed feed the lane can read and the choice lacks, in the file's order", () => {
    const canRead = (id: string): boolean => id !== 'parked-feed' && id !== 'not-yet'
    expect(lane.withPins(['a', 'b', 'c'], ['nyt-obituaries', 'b', 'not-yet', 'parked-feed', 'nhk-news-jp', 'nyt-obituaries'], canRead))
      .toEqual({ ids: ['a', 'b', 'c', 'nyt-obituaries', 'nhk-news-jp'], pinned: ['nyt-obituaries', 'nhk-news-jp'] })
    expect(lane.withPins(['a', 'a'], [], () => true)).toEqual({ ids: ['a'], pinned: [] })
    expect(lane.withPins([], ['x-1'], () => true)).toEqual({ ids: ['x-1'], pinned: ['x-1'] })
  })

  it('reads enough a tick for the whole lane every 3 minutes, and never fewer than before', () => {
    expect([0, 100, 105, 108, 109, 150].map(n => lane.fastLaneMax(n))).toEqual([9, 9, 9, 9, 10, 13])
    expect(lane.fastLaneMax(150, 5 * 60_000)).toBe(9)
  })

  it('reads every one of 105 feeds again within 3 minutes, tick after tick', () => {
    const ids = Array.from({ length: 105 }, (_, i) => `f${i}`)
    const gap = 3 * 60_000
    const last = new Map<string, number>()
    let longest = 0
    for (let tick = 0, now = 0; tick < 60; tick++, now += lane.FAST_LANE_TICK_MS) {
      const pick = lane.pickFastReads(ids, now, { canRead: () => true, lastRead: id => last.get(id), gap, max: lane.fastLaneMax(ids.length, gap) })
      for (const id of pick) {
        const before = last.get(id)
        if (before !== undefined) longest = Math.max(longest, now - before)
        last.set(id, now)
      }
    }
    expect(last.size).toBe(105)
    expect(longest).toBe(gap)
  })
})
