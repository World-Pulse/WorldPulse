/**
 * Verified AI crawlers on the API (Dec 11, 2026; Devon, 9:23 AM ET: "Yes" to raising the API limit for them to 600 a
 * minute). nginx passes the company of a verified crawler (a company's bot from an address the company publishes for
 * it) in X-WP-AI-Crawler, and the API gives it the AI companies' allowance (lib/ai-crawlers.ts). Checked with the
 * real rate-limit plugin and the API's own options, as the API trusts nginx (site-calls.test.ts, ai-platforms.test.ts),
 * and against nginx's own config: every location that passes requests to the API sets the header, so a copy a client
 * wrote never reaches the API.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'
import rateLimit from '@fastify/rate-limit'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.mock('../db/postgres', () => ({ db: vi.fn(() => ({ where: () => ({ first: async () => undefined }) })) }))

const ai = await import('../lib/ai-platforms')
const crawlers = await import('../lib/ai-crawlers')
const plan = await import('../lib/api-plan')
const { rateLimitOptions } = await import('../lib/rate-limit-options')
const { internalCallHeaders } = await import('../lib/internal-call')
const { TRUSTED_PROXIES } = await import('../lib/client-address')

const redis = { incr: vi.fn(async () => 1), expire: vi.fn(async () => 1) }

async function app() {
  const a = Fastify({ logger: false, trustProxy: TRUSTED_PROXIES })
  plan.registerApiPlans(a, redis as never)
  const { redis: _r, ...opts } = rateLimitOptions(redis as never)
  await a.register(rateLimit, opts)
  a.get('/open', async () => ({ ok: true }))
  // GET /api/v1/signals/:id's own limit (routes/signals.ts), where every AI turn-away of Dec 11 happened
  a.get('/signals/:id', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async () => ({ ok: true }))
  a.get('/small', { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async () => ({ ok: true }))
  a.post('/form', { config: { rateLimit: { max: 2, timeWindow: '1 minute' } } }, async () => ({ ok: true }))
  // the AI tools' own limit, as routes/mcp.ts sets it
  a.post('/mcp', { config: { rateLimit: { max: 60, timeWindow: '1 minute' }, aiPlatforms: true } }, async () => ({ ok: true }))
  return a
}

const NGINX = '172.18.0.2'        // nginx on the server's Docker network
const SITE = '172.18.0.7'         // the website's own server
const GPTBOT = '198.51.100.20'    // stands for an address OpenAI publishes for GPTBot (nginx checks it, not the API)
const GPTBOT_2 = '198.51.100.21'
const ANYONE = '203.0.113.7'

/** A request as nginx passes it on: from nginx, the client's address added, and a verified crawler's company */
const viaNginx = (client: string, company?: string) => ({
  remoteAddress: NGINX,
  headers: { 'x-forwarded-for': client, ...(company ? { 'x-wp-ai-crawler': company } : {}) },
})

beforeEach(() => {
  plan.forgetApiPlans()
  ai.setOpenAiRanges([], null)
})

describe('who the API takes for a verified AI crawler', () => {
  const req = (company: unknown, ip = GPTBOT, peer = NGINX, headers: Record<string, unknown> = {}) =>
    ({ ip, socket: { remoteAddress: peer }, headers: { 'x-wp-ai-crawler': company, ...headers } })

  it('the company nginx names, one of those it can verify', () => {
    expect(crawlers.aiCrawlerOf(req('openai'))).toBe('openai')
    expect(crawlers.aiCrawlerOf(req(' Anthropic '))).toBe('anthropic')
    for (const c of crawlers.AI_CRAWLER_COMPANIES) expect(crawlers.aiCrawlerOf(req(c)), c).toBe(c)
    for (const c of ['epochal', 'openai-ish', '', 1, ['openai'], undefined]) expect(crawlers.aiCrawlerOf(req(c)), String(c)).toBeNull()
    expect(crawlers.aiCrawlerOf({ ip: GPTBOT, socket: { remoteAddress: NGINX }, headers: {} })).toBeNull()
  })

  it('never from a connection outside the server, for one of its own addresses, or for a call the API makes itself', () => {
    expect(crawlers.aiCrawlerOf(req('openai', GPTBOT, GPTBOT))).toBeNull()
    expect(crawlers.aiCrawlerOf({ ip: GPTBOT, socket: {}, headers: { 'x-wp-ai-crawler': 'openai' } })).toBeNull()
    expect(crawlers.aiCrawlerOf({ ip: GPTBOT, headers: { 'x-wp-ai-crawler': 'openai' } })).toBeNull()
    expect(crawlers.aiCrawlerOf(req('openai', SITE))).toBeNull()
    expect(crawlers.aiCrawlerOf(req('openai', GPTBOT, NGINX, internalCallHeaders(`ip:${GPTBOT}`)))).toBeNull()
  })
})

describe('the API with verified AI crawlers', () => {
  const get = (a: Awaited<ReturnType<typeof app>>, url: string, opts: ReturnType<typeof viaNginx>) =>
    a.inject({ method: 'GET', url, ...opts })

  it('across the API: 600 a minute for a verified crawler, 200 for the same address without nginx\'s word', async () => {
    const a = await app()
    expect((await get(a, '/open', viaNginx(GPTBOT, 'openai'))).headers['x-ratelimit-limit']).toBe('600')
    expect((await get(a, '/open', viaNginx(GPTBOT))).headers['x-ratelimit-limit']).toBe('200')
    expect((await get(a, '/open', viaNginx(ANYONE))).headers['x-ratelimit-limit']).toBe('200')
  })

  it('the story data (GET /api/v1/signals/:id): 600 a minute instead of 60', async () => {
    const a = await app()
    expect((await get(a, '/signals/s1', viaNginx(GPTBOT, 'openai'))).headers['x-ratelimit-limit']).toBe('600')
    expect((await get(a, '/signals/s1', viaNginx(GPTBOT, 'anthropic'))).headers['x-ratelimit-limit']).toBe('600')
    expect((await get(a, '/signals/s1', viaNginx(ANYONE))).headers['x-ratelimit-limit']).toBe('60')
  })

  it('a read endpoint\'s own limit ten times over (30 where it is 3), each address in its own count', async () => {
    const a = await app()
    for (let i = 0; i < 30; i++) expect((await get(a, '/small', viaNginx(GPTBOT, 'openai'))).statusCode).toBe(200)
    expect((await get(a, '/small', viaNginx(GPTBOT, 'openai'))).statusCode).toBe(429)
    expect((await get(a, '/small', viaNginx(GPTBOT_2, 'openai'))).statusCode).toBe(200)
    for (let i = 0; i < 3; i++) expect((await get(a, '/small', viaNginx(ANYONE))).statusCode).toBe(200)
    expect((await get(a, '/small', viaNginx(ANYONE))).statusCode).toBe(429)
  })

  it('endpoints that change things and the AI tools keep their limits for a crawler', async () => {
    const a = await app()
    const post = (url: string) => a.inject({ method: 'POST', url, ...viaNginx(GPTBOT, 'openai'), payload: {} })
    expect((await post('/mcp')).headers['x-ratelimit-limit']).toBe('60')
    expect([(await post('/form')).statusCode, (await post('/form')).statusCode, (await post('/form')).statusCode]).toEqual([200, 200, 429])
  })

  it('a client can\'t pass for one: straight from outside, or naming a company nginx doesn\'t verify', async () => {
    const a = await app()
    const direct = { remoteAddress: GPTBOT, headers: { 'x-wp-ai-crawler': 'openai' } }
    expect((await a.inject({ method: 'GET', url: '/signals/s1', ...direct })).headers['x-ratelimit-limit']).toBe('60')
    expect((await get(a, '/signals/s1', viaNginx(ANYONE, 'epochal'))).headers['x-ratelimit-limit']).toBe('60')
  })
})

describe('nginx passes it on every way into the API', () => {
  const root = resolve(__dirname, '../../../..')
  const site = readFileSync(resolve(root, 'nginx/conf.d/worldpulse.conf'), 'utf8')
  const verified = readFileSync(resolve(root, 'nginx/conf.d/ai-verified.conf'), 'utf8')

  /** Each location block (its whole text, nested blocks included) */
  function locations(conf: string): string[] {
    const lines = conf.split('\n')
    const out: string[] = []
    lines.forEach((line, i) => {
      if (!/^\s*location\b.*\{\s*$/.test(line)) return
      let depth = 0
      for (let j = i; j < lines.length; j++) {
        depth += (lines[j]!.match(/\{/g) ?? []).length - (lines[j]!.match(/\}/g) ?? []).length
        if (depth === 0) {
          out.push(lines.slice(i, j + 1).join('\n'))
          return
        }
      }
    })
    return out
  }

  it('every location that passes to the API sets X-WP-AI-Crawler from the verified company, overwriting a client\'s', () => {
    // worldpulse_api_live from Dec 17, 2026 (nginx/conf.d/api-upstream.conf: the deploy's API swap)
    const toApi = locations(site).filter(b => /proxy_pass\s+http:\/\/worldpulse_api(?:_live)?\s*;/.test(b))
    expect(toApi.length).toBeGreaterThanOrEqual(6)
    for (const b of toApi) expect(b, b.split('\n')[0]).toMatch(/proxy_set_header\s+X-WP-AI-Crawler\s+\$ai_verified_company\s*;/)
  })

  it('the company is set only for a verified crawler, by the names the API knows', () => {
    expect(verified).toMatch(/map \$ai_verified \$ai_verified_company \{\s*1\s+\$ai_company_addr;\s*default\s+"";\s*\}/)
    const named = [...verified.matchAll(/"~\*\^([a-z]+):/g)].map(m => m[1]).sort()
    expect(named).toEqual([...crawlers.AI_CRAWLER_COMPANIES].sort())
  })
})
