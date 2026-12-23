/**
 * WorldPulse's own MCP use, left out of the counts (Dec 11, 2026; Devon: "our own MCP use left out of the counts"):
 * the connector Devon's chats, Claude's sessions and the scheduled tasks use calls the MCP server at an address
 * ending in ?own=1. Its calls and connections are counted apart, as own, and never as use from outside
 * (lib/outside-use.ts, routes/mcp.ts). The public counter says how many.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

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
    hgetall: (async (k: string) => Object.fromEntries(Object.entries(hashes.get(k) ?? {}).map(([f, n]) => [f, String(n)]))) as never,
  }
}

const h = vi.hoisted(() => ({ redis: null as unknown }))
vi.mock('../../db/redis', () => ({ get redis() { return h.redis } }))

const { sentOwnMark, countMcpOwn, aiToolsUse, mcpWho, mcpUseKey, mcpWhoKey, OUTSIDE_USE_KEEP_S } = await import('../outside-use')
const { registerMcpRoutes } = await import('../../routes/mcp')

const NOW = new Date('2026-12-11T05:00:00Z')

beforeEach(() => { h.redis = fakeRedis() })

describe('the own connector\'s mark', () => {
  it('is own=1 in the address, nothing else', () => {
    expect(sentOwnMark({ own: '1' })).toBe(true)
    expect(sentOwnMark({ own: '1', other: 'x' })).toBe(true)
    for (const q of [{ own: '0' }, { own: 'yes' }, { own: ['1', '1'] }, {}, null, undefined, 'own=1']) expect(sentOwnMark(q)).toBe(false)
  })
})

describe('counting own use apart', () => {
  it('a call or a connection goes in the day\'s own counts, never in the tools\' counts', async () => {
    const r = fakeRedis()
    await countMcpOwn(r, 'call', NOW)
    await countMcpOwn(r, 'call', NOW)
    await countMcpOwn(r, 'connect', NOW)
    expect(r.hashes.get(mcpWhoKey(NOW))).toEqual({ own_calls: 2, own_connects: 1 })
    expect(r.hashes.has(mcpUseKey(NOW))).toBe(false)
    expect(r.ttls.get(mcpWhoKey(NOW))).toBe(OUTSIDE_USE_KEEP_S)
    await expect(countMcpOwn({ multi: () => { throw new Error('down') } } as never, 'call', NOW)).resolves.toBeUndefined()
  })

  it('the public counter gives own use beside the outside counts, which it doesn\'t change', () => {
    const today = { connects: '2', 'app:Claude': '2', 'via:anthropic': '3', own_calls: '40', own_connects: '6' }
    expect(mcpWho(today)).toEqual({ connects: 2, apps: { Claude: 2 }, via: { anthropic: 3 }, keyed: 0 })
    const u = aiToolsUse([
      { day: '2026-12-11', mcp: { total: '3', story: '3' }, who: today },
      { day: '2026-12-10', mcp: null, who: { own_calls: '9', own_connects: '1' } },
      ...Array.from({ length: 6 }, (_, i) => ({ day: `2026-12-0${9 - i}`, mcp: null, who: { own_calls: '100' } })),
    ], 100)
    expect(u.own).toEqual({ today: 40, last7Days: 40 + 9 + 5 * 100, connects7Days: 7 })
    expect(u.today).toBe(3)
    expect(u.connects).toEqual({ today: 2, last7Days: 2, total: 2 })
  })
})

describe('the MCP server', () => {
  const ask = async (url: string, ua = 'Claude-User') => {
    const app = Fastify({ logger: false })
    await app.register(registerMcpRoutes, { prefix: '/mcp' })
    const res = await app.inject({
      method: 'POST', url, remoteAddress: '160.79.104.10', headers: { 'content-type': 'application/json', 'user-agent': ua },
      payload: [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-ai', version: '1' } } },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'how_worldpulse_counts', arguments: {} } },
      ],
    })
    await app.close()
    expect(res.statusCode).toBe(200)
    await new Promise(r => setTimeout(r, 0))   // the counts are written without holding up the answer
    return (h.redis as ReturnType<typeof fakeRedis>).hashes
  }
  const today = () => new Date().toISOString().slice(0, 10)

  it('counts a call through the own connector (?own=1) as own, not as use from outside', async () => {
    const hashes = await ask('/mcp/essentials?own=1')
    expect(hashes.get(`use:mcpwho:${today()}`)).toEqual({ own_calls: 1, own_connects: 1 })
    expect(hashes.has(`use:mcp:${today()}`)).toBe(false)
  })

  it('counts WorldPulse\'s own checks as own too', async () => {
    const hashes = await ask('/mcp', 'WorldPulse-Autopilot checks (Claude)')
    expect(hashes.get(`use:mcpwho:${today()}`)).toEqual({ own_calls: 1, own_connects: 1 })
  })

  it('counts anyone else\'s call as use from outside, as before', async () => {
    const hashes = await ask('/mcp/essentials')
    expect(hashes.get(`use:mcp:${today()}`)).toEqual({ how_worldpulse_counts: 1, total: 1 })
    expect(hashes.get(`use:mcpwho:${today()}`)).toMatchObject({ connects: 1, 'app:Claude': 1 })
    expect(hashes.get(`use:mcpwho:${today()}`)?.own_calls).toBeUndefined()
  })
})
