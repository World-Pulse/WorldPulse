/**
 * The API's Claude calls under the cap it shares with the scraper
 * (lib/claude.ts, Oct 11, 2026).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ store: new Map<string, string>(), health: [] as unknown[][] }))

vi.mock('../../db/redis', () => {
  const chain: Record<string, unknown> = {}
  chain.incrby = (key: string, by: number) => { h.store.set(key, String(Number(h.store.get(key) ?? 0) + by)); return chain }
  chain.expire = () => chain
  chain.hincrby = (...args: unknown[]) => { h.health.push(['hincrby', ...args]); return chain }
  for (const op of ['hset', 'hsetnx', 'hdel']) chain[op] = (...args: unknown[]) => { h.health.push([op, ...args]); return chain }
  chain.exec = async () => []
  return { redis: { mget: vi.fn(async (...keys: string[]) => keys.map(k => h.store.get(k) ?? null)), multi: () => chain } }
})
vi.mock('../logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

import { askClaude, claudeBudgetLeft, costMicros, dayShareMicros, spendKeys, wellFormed, thinkingOff, failureReason, HEALTH_KEY } from '../claude'

const realFetch = globalThis.fetch

describe('the shared cap', () => {
  beforeEach(() => { h.store.clear(); delete process.env.AI_MONTHLY_CAP_USD })
  afterEach(() => { globalThis.fetch = realFetch; delete process.env.ANTHROPIC_API_KEY })

  it('uses the same Redis keys as the scraper', () => {
    expect(spendKeys(new Date('2026-10-11T14:00:00Z'))).toEqual({
      day: 'ai:claude:spend:2026-10-11', month: 'ai:claude:spend:2026-10', calls: 'ai:claude:calls:2026-10-11',
    })
  })

  it('prices Sonnet 5.5 for the writer and Haiku 5.5 for the rest', () => {
    expect(costMicros('claude-sonnet-5-5', 3_000, 600)).toBe(12_000)
    expect(costMicros('claude-haiku-5-5', 3_000, 600)).toBe(600)
  })

  it("stops at today's share", async () => {
    const now = new Date('2026-10-11T14:00:00Z')
    h.store.set(spendKeys(now).day, '700000')
    // the month's first ten days spent their full share ($0.645 a day in October), so Oct 11's share is a day's
    h.store.set(spendKeys(now).month, String(Math.round(10 * 20_000_000 / 31) + 700_000))
    expect(await claudeBudgetLeft(now)).toBe(false)
  })

  it("rolls what the month's earlier days left unspent into the days that remain, as the scraper does (Nov 29, 2026)", async () => {
    const nov30 = new Date('2026-11-30T15:00:00Z')
    h.store.set(spendKeys(nov30).day, '900000')
    h.store.set(spendKeys(nov30).month, String(18_964_600 + 900_000))
    expect(await claudeBudgetLeft(nov30)).toBe(true)   // $0.90 of the $1.04 November left
    expect(dayShareMicros(nov30, 18_964_600, 0)).toBeCloseTo(1_035_400)
  })

  it('counts what a reply cost', async () => {
    process.env.ANTHROPIC_API_KEY = 'test'
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      content: [{ type: 'text', text: 'Summary.' }], usage: { input_tokens: 1_000, output_tokens: 100 },
    }), { status: 200 })) as never
    const reply = await askClaude({ purpose: 'summary', prompt: 'p', maxTokens: 200 })
    expect(reply).toMatchObject({ text: 'Summary.', model: 'claude-haiku-5-5', costMicros: 150 })
    expect(h.store.get(spendKeys().month)).toBe('150')
  })

  it('turns thinking off for the writer and the small model', async () => {
    expect(thinkingOff('claude-sonnet-5-5')).toEqual({ type: 'between_tools' })
    expect(thinkingOff('claude-haiku-5-5')).toEqual({ type: 'disabled' })
    process.env.ANTHROPIC_API_KEY = 'test'
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      content: [{ type: 'text', text: 'Analysis.' }], usage: { input_tokens: 100, output_tokens: 10 }, stop_reason: 'end_turn',
    }), { status: 200 })) as never
    const reply = await askClaude({ purpose: 'digest', prompt: 'p', maxTokens: 600, model: 'claude-sonnet-5-5' })
    expect(reply).toMatchObject({ text: 'Analysis.', stopReason: 'end_turn' })
    const [, init] = (globalThis.fetch as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0]!
    expect(JSON.parse(String(init.body))).toMatchObject({ thinking: { type: 'between_tools' }, max_tokens: 600 })
  })

  it('asks again with the default thinking when a model refuses the setting', async () => {
    process.env.ANTHROPIC_API_KEY = 'test'
    const replies = [
      new Response(JSON.stringify({ type: 'error', error: { message: 'thinking.type: between_tools is not supported' } }), { status: 400 }),
      new Response(JSON.stringify({ content: [{ type: 'thinking' }, { type: 'text', text: 'Brief.' }], usage: { input_tokens: 10, output_tokens: 900 } }), { status: 200 }),
    ]
    globalThis.fetch = vi.fn(async () => replies.shift()!) as never
    expect((await askClaude({ purpose: 'digest', prompt: 'p', maxTokens: 200, model: 'claude-sonnet-5-5' }))?.text).toBe('Brief.')
    const calls = (globalThis.fetch as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls
    expect(JSON.parse(String(calls[1]![1].body))).toMatchObject({ max_tokens: 2_248 })
    expect(JSON.parse(String(calls[1]![1].body))).not.toHaveProperty('thinking')
  })

  it('sends no half emoji (the API refuses such a request as invalid JSON)', async () => {
    process.env.ANTHROPIC_API_KEY = 'test'
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ content: [], usage: {} }), { status: 200 })) as never
    await askClaude({ purpose: 'digest', system: `Brief ${'🔴'.slice(1)}`, prompt: `Riyadh ${'🔴'.slice(0, 1)}`, maxTokens: 10 })
    const [, init] = (globalThis.fetch as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0]!
    const body = JSON.parse(String(init.body))
    expect([body.system, body.messages[0].content]).toEqual(['Brief ', 'Riyadh '])
    expect(wellFormed('🔴 Live')).toBe('🔴 Live')
  })

  it('records why a call failed under the API\'s name, and clears it when one works', async () => {
    process.env.ANTHROPIC_API_KEY = 'test'
    h.health.length = 0
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ type: 'error', error: {
      message: 'You have reached your specified API usage limits. You will regain access on 2026-11-01 at 00:00 UTC.' } }), { status: 400 })) as never
    expect(await askClaude({ purpose: 'summary', prompt: 'p', maxTokens: 10 })).toBeNull()
    const failed = h.health.find(c => c[0] === 'hset' && c[2] === 'error_at')!
    expect(failed[1]).toBe(HEALTH_KEY)
    expect(JSON.parse(String(failed[5]))).toMatchObject({ app: 'api', purpose: 'summary', status: 400, reason: 'spend limit reached' })
    expect(h.health).toContainEqual(['hincrby', HEALTH_KEY, 'failing_calls', 1])

    h.health.length = 0
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
      content: [{ type: 'text', text: 'Summary.' }], usage: { input_tokens: 10, output_tokens: 3 } }), { status: 200 })) as never
    expect(await askClaude({ purpose: 'summary', prompt: 'p', maxTokens: 10 })).not.toBeNull()
    expect(h.health).toContainEqual(['hdel', HEALTH_KEY, 'failing_since', 'failing_calls'])
    expect(failureReason(429)).toBe('rate limited')
  })
})
