/**
 * Site rules before the article extractor opens a page (Dec 24, 2026): the no-fetch list, robots.txt
 * by RFC 9309, and the TDM reservation header.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../lib/logger', () => {
  const logger: Record<string, unknown> = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
  logger.child = () => logger
  return { logger }
})

const rules = await import('../../lib/site-rules')
const { noFetchDomain } = await import('../../lib/no-fetch-sites')
const { extractArticle, setArticleExtractorRedis } = await import('../article-extractor')

const ARTICLE = `<html><head><meta property="og:title" content="A real headline"></head><body><article>
<p>${'The first paragraph of the story says what happened in plain words, at some length. '.repeat(2)}</p>
<p>${'The second paragraph adds who said it and when, with enough words to count as a body. '.repeat(2)}</p>
</article></body></html>`

function respond(status: number, body = '', headers: Record<string, string> = {}): Response {
  return new Response(status === 204 || status === 304 ? null : body, { status, headers })
}

type Route = (url: string) => Response | Promise<Response>
let routes: Record<string, Route>
const calls: string[] = []
function install() {
  const f = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    calls.push(url)
    const r = routes[url]
    if (!r) return respond(404)
    return r(url)
  })
  vi.stubGlobal('fetch', f)
  rules.setSiteRulesFetch((url, init) => (globalThis.fetch as typeof fetch)(url, init))
}

beforeEach(() => {
  routes = {}
  calls.length = 0
  rules.clearSiteRulesMemo()
  setArticleExtractorRedis(null)
  install()
})
afterEach(() => { vi.unstubAllGlobals() })

describe('the no-fetch list', () => {
  it('matches a listed domain and any subdomain', () => {
    expect(noFetchDomain('bbc.co.uk')).toBe('bbc.co.uk')
    expect(noFetchDomain('www.theguardian.com')).toBe('theguardian.com')
    expect(noFetchDomain('amp.theguardian.com')).toBe('theguardian.com')
    expect(noFetchDomain('notguardian.com')).toBeNull()
  })

  it('never requests a page (or robots.txt) on a listed site', async () => {
    expect(await extractArticle('https://www.bbc.co.uk/news/world-1')).toBeNull()
    expect(await extractArticle('https://www.theguardian.com/world/2026/dec/24/x')).toBeNull()
    expect(calls).toEqual([])
  })
})

describe('robots.txt by RFC 9309', () => {
  it('"Disallow: /" under * blocks', () => {
    expect(rules.allowedBy(rules.rulesFor('User-agent: *\nDisallow: /'), '/news/a')).toBe(false)
  })

  it('a WorldPulse group overrides *', () => {
    const text = 'User-agent: *\nDisallow: /\n\nUser-agent: WorldPulse\nAllow: /\n'
    expect(rules.allowedBy(rules.rulesFor(text), '/news/a')).toBe(true)
    const closed = 'User-agent: *\nAllow: /\n\nUser-agent: worldpulse\nDisallow: /'
    expect(rules.allowedBy(rules.rulesFor(closed), '/news/a')).toBe(false)
  })

  it('the longest match wins: "Disallow: /news" with "Allow: /news/world" lets /news/world/x through', () => {
    const r = rules.rulesFor('User-agent: *\nDisallow: /news\nAllow: /news/world\n')
    expect(rules.allowedBy(r, '/news/world/x')).toBe(true)
    expect(rules.allowedBy(r, '/news/local/x')).toBe(false)
  })

  it('Allow wins a tie, and * and $ work', () => {
    expect(rules.allowedBy(rules.rulesFor('User-agent: *\nDisallow: /a\nAllow: /a'), '/a/b')).toBe(true)
    const r = rules.rulesFor('User-agent: *\nDisallow: /*.pdf$\nDisallow: /search*q=')
    expect(rules.allowedBy(r, '/files/x.pdf')).toBe(false)
    expect(rules.allowedBy(r, '/files/x.pdf?v=1')).toBe(true)
    expect(rules.allowedBy(r, '/search?q=war')).toBe(false)
  })

  it('an empty Disallow blocks nothing, and another bot\'s group is ignored', () => {
    expect(rules.allowedBy(rules.rulesFor('User-agent: *\nDisallow:'), '/x')).toBe(true)
    expect(rules.allowedBy(rules.rulesFor('User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /'), '/x')).toBe(true)
  })

  it('a 404 robots.txt allows the page', async () => {
    routes['https://ex.org/news/1'] = () => respond(200, ARTICLE, { 'content-type': 'text/html' })
    const a = await extractArticle('https://ex.org/news/1')
    expect(a?.title).toBe('A real headline')
  })

  it('a 503, a 429 or a timeout blocks it', async () => {
    for (const [host, route] of [
      ['a.org', () => respond(503)],
      ['b.org', () => respond(429)],
      ['c.org', () => { throw new DOMException('timed out', 'TimeoutError') }],
    ] as const) {
      routes[`https://${host}/robots.txt`] = route as Route
      routes[`https://${host}/p`] = () => respond(200, ARTICLE, { 'content-type': 'text/html' })
      expect(await extractArticle(`https://${host}/p`)).toBeNull()
      expect(calls).not.toContain(`https://${host}/p`)
    }
  })

  it('a page robots.txt closes is never requested', async () => {
    routes['https://ex.org/robots.txt'] = () => respond(200, 'User-agent: *\nDisallow: /news/')
    routes['https://ex.org/news/1'] = () => respond(200, ARTICLE, { 'content-type': 'text/html' })
    expect(await extractArticle('https://ex.org/news/1')).toBeNull()
    expect(calls).toEqual(['https://ex.org/robots.txt'])
  })

  it('two pages on one site make one robots.txt request', async () => {
    routes['https://ex.org/robots.txt'] = () => respond(200, 'User-agent: *\nAllow: /')
    routes['https://ex.org/a'] = () => respond(200, ARTICLE, { 'content-type': 'text/html' })
    routes['https://ex.org/b'] = () => respond(200, ARTICLE, { 'content-type': 'text/html' })
    await Promise.all([extractArticle('https://ex.org/a'), extractArticle('https://ex.org/b')])
    expect(calls.filter(c => c.endsWith('/robots.txt'))).toHaveLength(1)
  })

  it('keeps the answer in Redis: 24 hours, 1 hour after an error', async () => {
    const store = new Map<string, [number, string]>()
    setArticleExtractorRedis({
      get: async k => store.get(k)?.[1] ?? null,
      setex: async (k, t, v) => { store.set(k, [t, v]); return 'OK' },
    })
    routes['https://ok.org/robots.txt'] = () => respond(200, 'User-agent: *\nAllow: /')
    routes['https://bad.org/robots.txt'] = () => respond(500)
    await rules.robotsFor('https://ok.org')
    await rules.robotsFor('https://bad.org')
    expect(store.get('robots:v1:https://ok.org')?.[0]).toBe(24 * 3600)
    expect(store.get('robots:v1:https://bad.org')?.[0]).toBe(3600)
  })

  it('a redirect to another site gets the same check', async () => {
    routes['https://short.example/x'] = () => respond(301, '', { location: 'https://www.theguardian.com/world/1' })
    expect(await extractArticle('https://short.example/x')).toBeNull()
    expect(calls).not.toContain('https://www.theguardian.com/world/1')
    expect(calls).not.toContain('https://www.theguardian.com/robots.txt')
  })
})

describe('the daily skip counts', () => {
  it('counts each skip by reason and by site, kept 31 days', async () => {
    const h = new Map<string, Map<string, number>>()
    const ttl = new Map<string, number>()
    setArticleExtractorRedis({
      get: async () => null,
      setex: async () => 'OK',
      hincrby: async (k, f, n) => { const m = h.get(k) ?? new Map(); m.set(f, (m.get(f) ?? 0) + n); h.set(k, m); return m.get(f)! },
      expire: async (k, s) => { ttl.set(k, s); return 1 },
    })
    routes['https://ex.org/robots.txt'] = () => respond(200, 'User-agent: *\nDisallow: /')
    await extractArticle('https://amp.theguardian.com/world/1')
    await extractArticle('https://www.bbc.co.uk/news/2')
    await extractArticle('https://ex.org/a')
    await new Promise(r => setTimeout(r, 0))
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    expect(Object.fromEntries(h.get(`article:skips:${day}`)!)).toEqual({ list: 2, robots: 1 })
    expect(Object.fromEntries(h.get(`article:skips:sites:${day}`)!)).toEqual({ 'theguardian.com|list': 1, 'bbc.co.uk|list': 1, 'ex.org|robots': 1 })
    expect(ttl.get(`article:skips:sites:${day}`)).toBe(31 * 86400)
  })
})

describe('the TDM reservation header', () => {
  it('tdm-reservation: 1 drops the page', async () => {
    routes['https://ex.org/n'] = () => respond(200, ARTICLE, { 'content-type': 'text/html', 'tdm-reservation': '1' })
    expect(await extractArticle('https://ex.org/n')).toBeNull()
    routes['https://ex.org/m'] = () => respond(200, ARTICLE, { 'content-type': 'text/html', 'tdm-reservation': '0' })
    expect((await extractArticle('https://ex.org/m'))?.title).toBe('A real headline')
  })
})
