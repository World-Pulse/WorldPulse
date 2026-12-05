/**
 * A malformed answer's own words, Dec 5, 2026 (Devon, "1 go": "A one-line change so the failing list shows the
 * exact error the server hits. That would tell us whether it can be fixed on our side."). En Segundos reads cleanly
 * from elsewhere, but the server's HTTP reader turns its answer away before a byte is decoded, and the failing list
 * said only "malformed answer". These answers are written byte by byte, as a server that breaks the rules would.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import net from 'node:net'
import type { AddressInfo } from 'node:net'

vi.mock('../../lib/redis', () => ({ redis: { get: vi.fn(async () => null), setex: vi.fn(async () => 'OK') } }))
vi.mock('../../lib/postgres', () => ({ db: Object.assign(vi.fn(), { raw: vi.fn() }), pgPool: { query: vi.fn() } }))
vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const { fetchUrl, feedErrorText, feedFailureWhy, parseFeedItems, NEWS_SOURCE_REGISTRY, PLAIN_ANSWER_HOSTS } = await import('../news-rss')

const FEED = '<?xml version="1.0"?><rss><channel><item><title>A</title><link>https://example.com/a</link></item></channel></rss>'

// What the failing list shows, after scripts/ops-status.sh's own clean-up of the phrase
const listed = (why: string) => why.trim().toLowerCase().replace(/[^a-z0-9 ()-]/g, '').slice(0, 120)

let server: net.Server | null = null
afterEach(async () => {
  if (server) await new Promise<void>(resolve => server!.close(() => resolve()))
  server = null
})

/** Serve one raw answer and say what the reader made of it */
async function failureFor(answer: string): Promise<{ text: string; why: string }> {
  server = net.createServer(socket => {
    socket.once('data', () => socket.end(Buffer.from(answer, 'latin1')))
    socket.on('error', () => { /* the reader hangs up on a bad answer */ })
  })
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  const err = await fetchUrl(`http://127.0.0.1:${port}/feed/`).then(() => null, (e: unknown) => e)
  expect(err).toBeInstanceOf(Error)
  const text = feedErrorText(err)
  return { text, why: listed(feedFailureWhy(text)) }
}

describe('a malformed answer says what broke and where (Dec 5)', () => {
  it('names the header whose value the reader refused, never the value', async () => {
    const { text, why } = await failureFor(
      'HTTP/1.1 200 OK\r\nContent-Type: application/rss+xml\r\nX-Note: see\u0001https://example.com\r\n' +
      `Content-Length: ${FEED.length}\r\n\r\n${FEED}`)
    expect(text).toMatch(/^Parse Error: .+ in header x-note$/)
    expect(why).toMatch(/^malformed answer \(.+ in header x-note\)$/)
    expect(why).not.toContain('example')
  })

  it('names the status line when the answer starts wrong', async () => {
    const { text, why } = await failureFor(`HTTP/1.1 2x0 OK\r\nContent-Length: ${FEED.length}\r\n\r\n${FEED}`)
    expect(text).toMatch(/in the status line$/)
    expect(why).toMatch(/^malformed answer \(.+ in the status line\)$/)
  })

  it('names the body when the headers were fine', async () => {
    const { text, why } = await failureFor(
      `HTTP/1.1 200 OK\r\nContent-Type: application/rss+xml\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n${FEED}\r\n0\r\n\r\n`)
    expect(text).toMatch(/in the body$/)
    expect(why).toBe('malformed answer (invalid character in chunk size in the body)')
  })

  it('says when an answer gives its length twice over', async () => {
    const { text, why } = await failureFor(
      `HTTP/1.1 200 OK\r\nContent-Length: ${FEED.length}\r\nTransfer-Encoding: chunked\r\n\r\n` +
      `${FEED.length.toString(16)}\r\n${FEED}\r\n0\r\n\r\n`)
    expect(text).toMatch(/^Parse Error: /)
    // Node names the second of the two it meets
    expect(why).toMatch(/^malformed answer \((transfer-encoding|content-length) cant be present with (content-length|transfer-encoding) in header [a-z-]+\)$/)
  })

  it('fits the failing list whole', () => {
    const longest = 'Parse Error: Content-Length can\'t be present with Transfer-Encoding in header transfer-encoding'
    const why = feedFailureWhy(longest)
    expect(why).toBe('malformed answer (content-length cant be present with transfer-encoding in header transfer-encoding)')
    expect(why.length).toBeLessThanOrEqual(120)
    expect(listed(why)).toBe(why)
  })

  it('keeps every other error as it was', () => {
    expect(feedErrorText(new Error('HTTP 403 from https://example.com/feed'))).toBe('HTTP 403 from https://example.com/feed')
    expect(feedErrorText('read ECONNRESET')).toBe('read ECONNRESET')
    expect(feedFailureWhy('HTTP 403 from https://example.com/feed')).toBe('turned away (403)')
    expect(feedFailureWhy('incorrect header check')).toBe('bad compression')
    expect(listed(feedFailureWhy('unexpected end of file'))).toBe('cut off mid-answer')
    // A parse error with nothing to place it by still says what broke
    const bare = Object.assign(new Error('Parse Error: Invalid header value char'), { bytesParsed: 3 })
    expect(feedErrorText(bare)).toBe('Parse Error: Invalid header value char')
    expect(feedFailureWhy(feedErrorText(bare))).toBe('malformed answer (invalid header value char)')
  })

  it('places an error by the piece the reader held', () => {
    const at = (raw: string, needle: string) =>
      Object.assign(new Error('Parse Error: Invalid header value char'), { rawPacket: Buffer.from(raw, 'latin1'), bytesParsed: raw.indexOf(needle) })
    const head = 'HTTP/1.1 200 OK\r\nServer: x\r\nContent-Encoding: gz\u0001ip\r\n\r\nbody'
    expect(feedErrorText(at(head, '\u0001'))).toBe('Parse Error: Invalid header value char in header content-encoding')
    expect(feedErrorText(at(head, 'body'))).toBe('Parse Error: Invalid header value char in the body')
    expect(feedErrorText(at(head, '200'))).toBe('Parse Error: Invalid header value char in the status line')
    // A later piece of the answer has no status line to place it by
    expect(feedErrorText(at('more of the body\r\n', 'body'))).toBe('Parse Error: Invalid header value char')
  })
})

describe('En Segundos is asked for its feed uncompressed (Dec 5)', () => {
  // As the site answers: asked for gzip, it labels the feed gzip, declares the compressed size and sends the
  // plain feed; asked for it plain, it sends the whole feed, correctly framed
  const item = (i: number) => `<item><title>Noticia ${i}</title><link>https://example.com/${i}</link></item>`
  const WHOLE = `<?xml version="1.0"?><rss><channel>${Array.from({ length: 12 }, (_, i) => item(i)).join('')}</channel></rss>`
  const seen: string[] = []
  async function likeEnSegundos(): Promise<string> {
    server = net.createServer(socket => {
      socket.once('data', d => {
        const enc = /\r\naccept-encoding:\s*([^\r\n]*)/i.exec(d.toString('latin1'))?.[1] ?? ''
        seen.push(enc)
        socket.end(/gzip/i.test(enc)
          ? `HTTP/1.1 200 OK\r\nContent-Type: application/rss+xml\r\nContent-Encoding: gzip\r\nContent-Length: 300\r\n\r\n${WHOLE}`
          : `HTTP/1.1 200 OK\r\nContent-Type: application/rss+xml\r\nTransfer-Encoding: chunked\r\n\r\n${WHOLE.length.toString(16)}\r\n${WHOLE}\r\n0\r\n\r\n`)
      })
      socket.on('error', () => { /* the reader hangs up on a bad answer */ })
    })
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', () => resolve()))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed/`
  }

  it('reproduces the server\'s failure when it asks for gzip', async () => {
    const err = await fetchUrl(await likeEnSegundos()).then(() => null, (e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    expect(listed(feedFailureWhy(feedErrorText(err)))).toMatch(/^malformed answer \(expected http/)
  })

  it('reads the whole feed when it asks for it uncompressed', async () => {
    const hosts = PLAIN_ANSWER_HOSTS as Set<string>
    hosts.add('127.0.0.1')
    try {
      seen.length = 0
      const xml = await fetchUrl(await likeEnSegundos())
      expect(seen).toEqual(['identity'])
      expect(xml).toBe(WHOLE)
      expect(parseFeedItems(xml)).toHaveLength(12)
    } finally {
      hosts.delete('127.0.0.1')
    }
  })

  it('asks only En Segundos', () => {
    const feed = NEWS_SOURCE_REGISTRY.find(s => s.id === 'en-segundos-pa')!
    expect(PLAIN_ANSWER_HOSTS.has(new URL(feed.feedUrl).hostname)).toBe(true)
    expect([...PLAIN_ANSWER_HOSTS]).toEqual(['ensegundos.com.pa'])
  })
})
