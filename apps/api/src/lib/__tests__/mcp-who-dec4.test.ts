/**
 * Who connects to the MCP server (Dec 4, 2026; the AI adoption plan's "Learn who connects"): the app's name at
 * initialize, tool calls from the addresses Anthropic and OpenAI publish for their assistants' tools, calls with a key
 * (lib/outside-use.ts), and the public counter shows app families only (routes/mcp.ts).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

const h = vi.hoisted(() => ({ hashes: new Map<string, Record<string, string>>() }))
vi.mock('../../db/redis', () => ({
  redis: { hgetall: vi.fn(async (k: string) => h.hashes.get(k) ?? {}) },
}))

const {
  mcpAppOf, mcpNameOf, countMcpConnect, countMcpTool, mcpWho, mcpWhoKey, mcpUseKey, aiToolsUse, useDay, MCP_NAMES_MAX, OUTSIDE_USE_KEEP_S,
} = await import('../outside-use')
const { handleMessage, registerAiToolsUseRoute } = await import('../../routes/mcp')

const NOW = new Date('2026-12-04T03:00:00Z')

function fakeRedis() {
  const hashes = new Map<string, Record<string, number>>()
  const ttls = new Map<string, number>()
  const multi = () => {
    const ops: Array<() => void> = []
    const m = {
      hincrby: (k: string, f: string, n: number) => { ops.push(() => { const x = hashes.get(k) ?? {}; x[f] = (x[f] ?? 0) + n; hashes.set(k, x) }); return m },
      expire: (k: string, s: number) => { ops.push(() => ttls.set(k, s)); return m },
      exec: async () => { ops.forEach(o => o()); return [] },
    }
    return m
  }
  return {
    hashes, ttls, multi: multi as never,
    hexists: (async (k: string, f: string) => (f in (hashes.get(k) ?? {}) ? 1 : 0)) as never,
    hlen: (async (k: string) => Object.keys(hashes.get(k) ?? {}).length) as never,
  }
}

beforeEach(() => { h.hashes.clear() })

describe('the app an MCP client says it is', () => {
  it('by family, the first that matches; other names are "other"', () => {
    expect(mcpAppOf('claude-ai')).toBe('Claude')
    expect(mcpAppOf('claude-code')).toBe('Claude Code')
    expect(mcpAppOf('openai-mcp')).toBe('ChatGPT')
    expect(mcpAppOf('Cursor')).toBe('Cursor')
    expect(mcpAppOf('Visual Studio Code')).toBe('VS Code')
    expect(mcpAppOf('mcp-inspector')).toBe('MCP Inspector')
    expect(mcpAppOf('acme-news-agent')).toBe('other')
    expect(mcpAppOf('  ')).toBeNull()
    expect(mcpAppOf(undefined)).toBeNull()
  })

  it('a name is kept to letters, digits, spaces and . _ -, 40 characters', () => {
    expect(mcpNameOf('claude-ai')).toBe('claude-ai')
    expect(mcpNameOf('<b>evil</b>  "name"; DROP')).toBe('bevilb name DROP')
    expect(mcpNameOf('x'.repeat(60))).toHaveLength(40)
    expect(mcpNameOf('***')).toBeNull()
    expect(mcpNameOf(42)).toBeNull()
  })
})

describe('counting who connects', () => {
  it('each connection by app and by the name it sent, kept 45 days', async () => {
    const r = fakeRedis()
    await countMcpConnect(r, { name: 'claude-ai', version: '0.1.0' }, NOW)
    await countMcpConnect(r, { name: 'claude-ai' }, NOW)
    await countMcpConnect(r, { name: 'acme-news-agent' }, NOW)
    await countMcpConnect(r, undefined, NOW)
    expect(r.hashes.get(mcpWhoKey(NOW))).toEqual({
      connects: 4, 'app:Claude': 2, 'app:other': 1, 'app:none': 1, 'name:claude-ai': 2, 'name:acme-news-agent': 1,
    })
    expect(r.ttls.get(mcpWhoKey(NOW))).toBe(OUTSIDE_USE_KEEP_S)
  })

  it(`at most ${MCP_NAMES_MAX} names a day; the rest are "(more)"`, async () => {
    const r = fakeRedis()
    const key = mcpWhoKey(NOW)
    r.hashes.set(key, Object.fromEntries(Array.from({ length: MCP_NAMES_MAX }, (_, i) => [`name:app${i}`, 1])))
    await countMcpConnect(r, { name: 'one-more' }, NOW)
    await countMcpConnect(r, { name: 'app7' }, NOW)
    expect(r.hashes.get(key)!['name:(more)']).toBe(1)
    expect(r.hashes.get(key)!['name:app7']).toBe(2)
    expect(r.hashes.get(key)!['name:one-more']).toBeUndefined()
  })

  it("a tool call from an AI company's tool addresses, or with a key, is counted apart from the tools", async () => {
    const r = fakeRedis()
    await countMcpTool(r, 'top_stories', NOW, { platform: 'anthropic', keyed: true })
    await countMcpTool(r, 'top_stories', NOW, { platform: 'openai' })
    await countMcpTool(r, 'top_stories', NOW)
    expect(r.hashes.get(mcpUseKey(NOW))).toEqual({ top_stories: 3, total: 3 })
    expect(r.hashes.get(mcpWhoKey(NOW))).toEqual({ 'via:anthropic': 1, 'via:openai': 1, keyed: 1 })
  })

  it('a Redis that fails never fails the call', async () => {
    await expect(countMcpConnect({ multi: () => { throw new Error('down') } } as never, { name: 'x' }, NOW)).resolves.toBeUndefined()
  })

  it('initialize counts the connection with the clientInfo the app sent', async () => {
    const seen: unknown[] = []
    const answer = await handleMessage(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-ai', version: '0.1.0' } } },
      { app: Fastify({ logger: false }), client: 'ip:160.79.104.5', countConnect: info => { seen.push(info) } },
    )
    expect(answer).toMatchObject({ id: 1, result: { serverInfo: { name: expect.any(String) } } })
    expect(seen).toEqual([{ name: 'claude-ai', version: '0.1.0' }])
  })
})

describe('reading who connected', () => {
  it('the admin page gets the names; the public counter the families only', () => {
    const who = { connects: '5', 'app:Claude': '3', 'app:Cursor': '2', 'name:claude-ai': '3', 'name:Cursor': '2', 'via:anthropic': '7', keyed: '1' }
    expect(mcpWho(who)).toEqual({ connects: 5, apps: { Claude: 3, Cursor: 2 }, via: { anthropic: 7 }, keyed: 1 })
    expect(mcpWho(who, true).names).toEqual({ 'claude-ai': 3, Cursor: 2 })
    expect(useDay('2026-12-04', null, null, who).mcp.who?.names).toEqual({ 'claude-ai': 3, Cursor: 2 })
    expect(useDay('2026-12-04', null, null, {}).mcp).toEqual({ total: 0, tools: {} })
    const u = aiToolsUse([
      { day: '2026-12-04', mcp: { total: '9', top_stories: '9' }, who },
      { day: '2026-12-03', mcp: null, who: { connects: '1', 'app:ChatGPT': '1', 'via:openai': '2' } },
    ], 100)
    expect(u.connects).toEqual({ today: 5, last7Days: 6, total: 6 })
    expect(u.apps).toEqual([{ app: 'Claude', connects: 3 }, { app: 'Cursor', connects: 2 }, { app: 'ChatGPT', connects: 1 }])
    expect(u.last7DaysVia).toEqual({ anthropic: 7, openai: 2, withKey: 1 })
    expect(JSON.stringify(u)).not.toContain('claude-ai')
  })

  it('GET /api/v1/public/ai-tools answers with the families, never a name', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    try {
      h.hashes.set(mcpUseKey(NOW), { total: '2', top_stories: '2' })
      h.hashes.set(mcpWhoKey(NOW), { connects: '2', 'app:other': '2', 'name:johns-private-agent': '2' })
      const a = Fastify({ logger: false })
      await a.register(registerAiToolsUseRoute, { prefix: '/api/v1/public/ai-tools' })
      const res = await a.inject({ method: 'GET', url: '/api/v1/public/ai-tools?days=7' })
      const d = res.json().data
      expect(d.connects).toEqual({ today: 2, last7Days: 2, total: 2 })
      expect(d.apps).toEqual([{ app: 'other', connects: 2 }])
      expect(res.body).not.toContain('johns-private-agent')
    } finally {
      vi.useRealTimers()
    }
  })
})
