/**
 * Feed dates, Dec 4, 2026 (Devon, 3:47 PM: "Proceed - go ahead ... Fix 14 feeds whose dates the reader can't read.
 * Right now their stories get the time we read them instead of when they were published. Also En Segundos, whose
 * feed wrongly says it's compressed, so the reader can't open it."). The dates are the feeds' own, as read that day.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import http from 'node:http'
import zlib from 'node:zlib'
import type { AddressInfo } from 'node:net'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { readFeedDate, feedTimeZone, COUNTRY_TIME_ZONES, monthNumber } = await import('../feed-dates')
const { NEWS_SOURCE_REGISTRY, parseFeedItems, eventTimeOf, decodeBody, fetchUrl, feedFailureWhy, RETRY_ON_START, retryPausedFeeds } =
  await import('../news-rss')

const src = (id: string) => NEWS_SOURCE_REGISTRY.find(s => s.id === id)!
const NOW = Date.parse('2026-12-04T20:50:00Z')
const read = (raw: string, id?: string) => readFeedDate(raw, { timeZone: id ? feedTimeZone(src(id)) : undefined, now: NOW })

describe('the dates the reader could not read (feed review, Dec 4)', () => {
  it('reads a zone by its name', () => {
    expect(read('04 Dec 2026 11:15:00 CET', 'sipri')).toBe('2026-12-04T10:15:00.000Z')
    expect(read('Tue, 01 Dec 2026 18:00:00 JST', 'fsa-japan')).toBe('2026-12-01T09:00:00.000Z')
  })

  it('reads months in Italian, Spanish and Danish', () => {
    for (const id of ['il-mattino', 'il-messaggero', 'il-gazzettino']) {
      expect(read('ven, 04 dic 2026 13:28:05 +0100', id)).toBe('2026-12-04T12:28:05.000Z')
    }
    // SinEmbargo writes the time again after the zone
    expect(read('Vie, 04 Dic 2026 14:41:24 +0000 2026-12-04 14:41:24', 'sinembargo')).toBe('2026-12-04T14:41:24.000Z')
    // KNR: Date.parse reads "dec" and "nov", not "maj" or "okt"
    expect(read('fre, 29 maj 2026 10:00:00 -0200', 'knr-gl')).toBe('2026-05-29T12:00:00.000Z')
    expect(read('tor, 15 okt 2026 10:00:00 -0200', 'knr-gl')).toBe('2026-10-15T12:00:00.000Z')
    expect(['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
      .map(monthNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(['enero', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'].map(monthNumber))
      .toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
      .map(monthNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(['Januar', 'März', 'Mai', 'Oktober', 'Dezember', 'mei', 'mrt', 'Agustus', 'Desember', 'outubro'].map(monthNumber))
      .toEqual([1, 3, 5, 10, 12, 5, 3, 8, 12, 10])
    expect(monthNumber('news')).toBe(0)
  })

  it("reads a time with no zone in the feed's own: NL Times", () => {
    expect(read('4 December 2026 - 21:10', 'nl-times')).toBe('2026-12-04T20:10:00.000Z')
    expect(read('4 July 2026 - 21:10', 'nl-times')).toBe('2026-07-04T19:10:00.000Z')            // summer time
  })

  it('reads El Khabar and Le Soir d\'Algérie, time first', () => {
    expect(read('21:24 | 04-12-2026', 'el-khabar')).toBe('2026-12-04T20:24:00.000Z')
    expect(read('20:02 | 04-12-2026', 'le-soir-dz')).toBe('2026-12-04T19:02:00.000Z')
  })

  it('reads Youm7 in Arabic, with م for p.m. and ص for a.m., in Cairo\'s time', () => {
    expect(read('الجمعة، 04 ديسمبر 2026 09:36 م', 'youm7')).toBe('2026-12-04T19:36:00.000Z')
    expect(read('السبت، 04 يوليو 2026 09:36 ص', 'youm7')).toBe('2026-07-04T06:36:00.000Z')      // Egypt's summer time
    expect(read('الخميس، ٠٣ ديسمبر ٢٠٢٦ ١٠:١٥ ص', 'youm7')).toBe('2026-12-03T08:15:00.000Z')   // Arabic-Indic digits
  })

  it('reads Al-Ayyam\'s "today" and "yesterday" in Aden\'s time, as the feed encodes them', () => {
    const today = '&#x627;&#x644;&#x64A;&#x648;&#x645; - &#x627;&#x644;&#x633;&#x627;&#x639;&#x629; 11:32 &#x645;'
    expect(read(today, 'al-ayyam-ye')).toBe('2026-12-04T20:32:00.000Z')
    expect(read('أمس - الساعة 10:00 ص', 'al-ayyam-ye')).toBe('2026-12-03T07:00:00.000Z')
    // read at 00:05 in Aden (21:05 UTC), the feed still calls 11:32 p.m. "today": it was the day before
    expect(readFeedDate(today, { timeZone: 'Asia/Aden', now: Date.parse('2026-12-04T21:05:00Z') })).toBe('2026-12-04T20:32:00.000Z')
  })

  it('reads RTCG, and its feed is the news one', () => {
    expect(read('04.12.2026T21:18:00 +0100', 'rtcg-me')).toBe('2026-12-04T20:18:00.000Z')
    expect(src('rtcg-me').feedUrl).toBe('https://rtcg.me/vijesti/rss.html')
  })

  it('leaves alone what Date.parse reads, and what it cannot tell', () => {
    expect(read('Fri, 04 Dec 2026 14:00:00 GMT', 'il-mattino')).toBe('Fri, 04 Dec 2026 14:00:00 GMT')
    expect(read('2026-12-04T10:00:00Z', 'il-mattino')).toBe('2026-12-04T10:00:00Z')
    expect(read('')).toBe('')
    expect(read('garbage', 'nl-times')).toBe('garbage')
    expect(read('4 December 2026 - 21:10')).toBe('4 December 2026 - 21:10')                    // no zone known
    expect(read('04 Dec 2026 11:15:00 IST')).toBe('04 Dec 2026 11:15:00 IST')                  // India, Ireland or Israel
    expect(read('31 nov 2026 10:00 +0100')).toBe('31 nov 2026 10:00 +0100')                    // no such day
    expect(readFeedDate('4 December 2026 - 21:10', { timeZone: 'Not/AZone', now: NOW })).toBe('4 December 2026 - 21:10')
  })

  it('a day with no time: an earlier day at its noon UTC, today left to the reader', () => {
    // (Date.parse reads "04-12-2026" as April 12, as it always has; a day after the 12th it can't read)
    expect(read('13-11-2026', 'el-khabar')).toBe('2026-11-13T12:00:00.000Z')
    expect(readFeedDate('13-11-2026', { timeZone: 'Africa/Algiers', now: Date.parse('2026-11-13T15:00:00Z') })).toBe('13-11-2026')
  })
})

describe('the parser uses them', () => {
  const feed = (dates: string[]) => `<rss><channel>${dates.map((d, i) =>
    `<item><title>Item ${i}</title><link>https://example.it/${i}</link><pubDate>${d}</pubDate></item>`).join('')}</channel></rss>`

  it('dates the items and puts the newest first', () => {
    const items = parseFeedItems(feed(['ven, 04 dic 2026 09:50:48 +0100', 'ven, 04 dic 2026 16:16:16 +0100']), { timeZone: 'Europe/Rome' })
    expect(items.map(i => i.title)).toEqual(['Item 1', 'Item 0'])
    expect(items.map(i => i.pubDate)).toEqual(['2026-12-04T15:16:16.000Z', '2026-12-04T08:50:48.000Z'])
    expect(eventTimeOf(items[1].pubDate, NOW).toISOString()).toBe('2026-12-04T08:50:48.000Z')
  })

  it('without the feed\'s zone, a zone-less date is left as it was, and counts as now', () => {
    const [item] = parseFeedItems(feed(['4 December 2026 - 09:00']))
    expect(item.pubDate).toBe('4 December 2026 - 09:00')
    expect(eventTimeOf(item.pubDate, NOW).getTime()).toBe(NOW)
  })
})

describe('time zones', () => {
  it('every zone is one the runtime knows', () => {
    for (const zone of Object.values(COUNTRY_TIME_ZONES)) expect(() => new Intl.DateTimeFormat('en', { timeZone: zone })).not.toThrow()
  })

  it('countries with more than one zone have none', () => {
    for (const cc of ['US', 'CA', 'MX', 'BR', 'RU', 'AU', 'ID', 'KZ', 'CD', 'MN', 'GL']) {
      expect(COUNTRY_TIME_ZONES[cc]).toBeUndefined()
    }
  })

  it('the feeds that write no zone get their country\'s', () => {
    expect(feedTimeZone(src('nl-times'))).toBe('Europe/Amsterdam')
    expect(feedTimeZone(src('el-khabar'))).toBe('Africa/Algiers')
    expect(feedTimeZone(src('le-soir-dz'))).toBe('Africa/Algiers')
    expect(feedTimeZone(src('youm7'))).toBe('Africa/Cairo')
    expect(feedTimeZone(src('al-ayyam-ye'))).toBe('Asia/Aden')
  })
})

describe('En Segundos: plain XML labelled "gzip"', () => {
  const FEED = '<?xml version="1.0" encoding="UTF-8"?><rss><channel><item><title>Panamá</title><link>https://ensegundos.com.pa/a</link></item></channel></rss>'

  it('takes a body that is not compressed as it is', async () => {
    expect((await decodeBody(Buffer.from(FEED), 'gzip')).toString()).toBe(FEED)
    expect((await decodeBody(Buffer.from('﻿  ' + FEED), 'br')).toString()).toBe('﻿  ' + FEED)
  })

  it('still decompresses what is compressed, and deflate without its header', async () => {
    expect((await decodeBody(zlib.gzipSync(FEED), 'gzip')).toString()).toBe(FEED)
    expect((await decodeBody(zlib.deflateSync(FEED), 'deflate')).toString()).toBe(FEED)
    expect((await decodeBody(zlib.deflateRawSync(FEED), 'deflate')).toString()).toBe(FEED)
    expect((await decodeBody(zlib.brotliCompressSync(FEED), 'br')).toString()).toBe(FEED)
  })

  it('still fails on a broken compressed body, and on one too large once decompressed', async () => {
    const broken = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x13, 0x37, 0xff, 0xff])
    const err = await decodeBody(Buffer.from([0x00, 0x01, 0x02, 0x03]), 'gzip').catch(e => e as Error)
    expect(feedFailureWhy(err.message)).toBe('bad compression')
    await expect(decodeBody(broken, 'gzip')).rejects.toThrow()
    const bomb = zlib.gzipSync(Buffer.alloc(6 * 1024 * 1024, 0x20))
    const big = await decodeBody(bomb, 'gzip').catch(e => e as Error)
    expect(big.message).toContain('Response over')
    expect(feedFailureWhy(big.message)).toBe('too large')
  })

  let server: http.Server | null = null
  afterEach(async () => {
    await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()))
    server = null
  })

  it('fetchUrl reads it end to end', async () => {
    server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=UTF-8', 'Content-Encoding': 'gzip' })
      res.end(FEED)
    })
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', () => resolve()))
    const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
    expect(await fetchUrl(`${base}/feed/`)).toBe(FEED)
  })

  it('its pause is lifted when the reader starts, so the fix is tried at once', async () => {
    expect(RETRY_ON_START.has('en-segundos-pa')).toBe(true)
    for (const id of RETRY_ON_START) expect(src(id)).toBeDefined()
    const keys = new Set(['news-rss:pause:en-segundos-pa', 'news-rss:fail:en-segundos-pa'])
    const redis = { del: vi.fn(async (k: string) => (keys.delete(k) ? 1 : 0)) }
    expect(await retryPausedFeeds(redis as never, RETRY_ON_START)).toBe(1)
    expect([...keys]).toEqual(['news-rss:fail:en-segundos-pa'])                                   // the count stays
  })
})
