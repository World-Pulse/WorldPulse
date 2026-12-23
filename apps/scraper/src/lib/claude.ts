/**
 * Claude for the scraper's AI work, under one spending cap.
 *
 * Oct 11, 2026: OpenAI ran out of credit, and Devon chose to bring the sorter,
 * the fact-checker and the AI Digest in-house, onto the Claude key the server
 * already has, with a hard cap of $20 a month. The cap is shared with the API
 * through Redis (the same keys in apps/api/src/lib/claude.ts) and spread
 * evenly over the month's days: once today's share or the month's total is
 * spent, no call is made and callers fall back to the word rules.
 *
 * Spend is counted from each reply's token usage at Anthropic's list prices,
 * in millionths of a dollar.
 */

import { redis } from './redis'
import { logger } from './logger'
import { CLAUDE_PRICES, CLAUDE_UNKNOWN_PRICE } from './llm-models'

/** The model for sorting and checking: Claude's newest small model */
export const CLAUDE_SMALL = process.env.CLAUDE_SMALL_MODEL || 'claude-haiku-5-5'

// Prices: lib/llm-models.ts (CLAUDE_PRICES), with the other model settings

export function claudeConfigured(): boolean {
  return !!process.env.ANTHROPIC_API_KEY
}

/** The monthly cap in dollars (AI_MONTHLY_CAP_USD, default 20) */
export function monthlyCapUsd(): number {
  const cap = Number(process.env.AI_MONTHLY_CAP_USD)
  return Number.isFinite(cap) && cap > 0 ? cap : 20
}

/** A reply's cost in millionths of a dollar ($ per million tokens × tokens) */
export function costMicros(model: string, inputTokens: number, outputTokens: number): number {
  const [input, output] = CLAUDE_PRICES[model] ?? CLAUDE_UNKNOWN_PRICE
  return Math.ceil(inputTokens * input + outputTokens * output)
}

const dayOf   = (now: Date) => now.toISOString().slice(0, 10)
const monthOf = (now: Date) => now.toISOString().slice(0, 7)
const daysIn  = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate()

/** Redis keys (UTC day and month), shared with the API */
export const spendKeys = (now = new Date()) => ({
  day:   `ai:claude:spend:${dayOf(now)}`,
  month: `ai:claude:spend:${monthOf(now)}`,
  calls: `ai:claude:calls:${dayOf(now)}`,
})

/**
 * The share of each day's part of the cap kept for the editor (Nov 28, 2026): the scraper's other jobs stop at 70% of
 * it, so the editor, which files every verified story and says where it happened (about $0.20 a day), still has room
 * after the cross-checks' busy hours. On Nov 28 the cross-checks had spent the whole day's share by 5:26 AM ET, and
 * nothing re-filed the stories in the languages the word rules can't read for the rest of the day. The API's jobs
 * (apps/api/src/lib/claude.ts) don't know of it: they are a few hundred calls a day.
 */
export const EDITOR_RESERVE = 0.3

/** Hours ahead of the clock the jobs' part of the day's share comes in (jobAllowanceMicros) */
const PACE_LEAD_H = 2

/**
 * Today's share of the monthly cap, in millionths of a dollar (Nov 29, 2026): the cap spread evenly over the month's
 * days, or, when the month's earlier days left some of it unspent, what is left of the cap spread over the days that
 * remain, today included. Nov 1-29 left $1.04 of November's $20 unspent: Nov 30, launch day, may spend all of it, not
 * just a day's $0.67. Devon asked for it in chat (Nov 29, 11:50 AM ET): "utilize the $1.04 wisely".
 */
export function dayShareMicros(now: Date, monthSpent: number, daySpent: number): number {
  const cap = monthlyCapUsd() * 1_000_000
  const days = daysIn(now)
  const daysLeft = days - now.getUTCDate() + 1
  const before = Math.max(0, monthSpent - daySpent)
  return Math.max(cap / days, (cap - before) / daysLeft)
}

/**
 * How much of the jobs' part of today's share (all but the editor's 30%) they may have spent by now (Nov 29, 2026): it
 * comes in evenly through the UTC day, two hours ahead of the clock, so the cross-checks can't spend it all overnight
 * and leave none for the hours when most readers come (US daytime, 11:00 to 24:00 UTC).
 */
export function jobAllowanceMicros(now: Date, share: number): number {
  const hours = (now.getTime() - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / 3_600_000
  return share * (1 - EDITOR_RESERVE) * Math.min(1, (hours + PACE_LEAD_H) / 24)
}

/** Whether today's share of the monthly cap, and the month's cap, have room left (for a job: less the editor's part, paced) */
export async function claudeBudgetLeft(now = new Date(), purpose?: string): Promise<boolean> {
  const keys = spendKeys(now)
  const [day, month] = await redis.mget(keys.day, keys.month)
  const cap = monthlyCapUsd() * 1_000_000
  const daySpent = Number(day ?? 0)
  const monthSpent = Number(month ?? 0)
  if (monthSpent >= cap) return false
  const share = dayShareMicros(now, monthSpent, daySpent)
  return daySpent < (purpose === undefined || purpose === 'editor' ? share : jobAllowanceMicros(now, share))
}

const KEEP_S = 40 * 86_400

/**
 * Whether Claude is answering (Oct 14, 2026: the organization's API spend
 * limit was reached at 3:34 AM ET, every call failed for six hours, and the
 * editor could only say "no answer from Claude (the cap, or an error)"). One
 * Redis hash, shared with the API: when a call last worked (ok_at); the newest
 * failure (error_at, and error: which app and job, the HTTP status and why, as
 * a fixed phrase, never the error's own text); and while calls keep failing,
 * since when (failing_since) and how many (failing_calls). A call that works
 * clears those two. /ops-status.json shows it under pipeline.claude.
 */
export const HEALTH_KEY = 'ai:claude:health'

/** Why a call failed, in a few fixed words (what /ops-status.json shows) */
export function failureReason(status: number | null, body = '', err?: unknown): string {
  // The Console's spend limit: "You have reached your specified API usage limits"
  if (/usage limits?\b/i.test(body)) return 'spend limit reached'
  if (/credit balance/i.test(body)) return 'out of credit'
  if (status === 401) return 'key rejected'
  if (status === 403) return 'not allowed'
  if (status === 404) return 'model not found'
  if (status === 413) return 'request too large'
  if (status === 429) return 'rate limited'
  if (status === 529 || /overloaded/i.test(body)) return 'overloaded'
  if (status !== null && status >= 500) return 'server error'
  if (status !== null) return 'request refused'
  if (err instanceof SyntaxError) return 'unreadable reply'
  const what = err instanceof Error ? `${err.name} ${err.message} ${String(err.cause ?? '')}` : String(err ?? '')
  if (/timeout|timed out|abort/i.test(what)) return 'timed out'
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|EHOSTUNREACH|fetch failed|socket/i.test(what)) return 'cannot connect'
  return 'other'
}

/** Why this process's newest call got no answer; null once one worked */
let lastMiss: string | null = null
/** For a job's own log: "spend limit reached", "our cap for today" … or null */
export const whyNoAnswer = (): string | null => lastMiss

async function recordFailure(purpose: string, model: string, status: number | null, reason: string, now = new Date()): Promise<void> {
  lastMiss = reason
  const at = now.toISOString()
  await redis.multi()
    .hset(HEALTH_KEY, 'error_at', at, 'error', JSON.stringify({ app: 'scraper', purpose, model, status, reason }))
    .hsetnx(HEALTH_KEY, 'failing_since', at)
    .hincrby(HEALTH_KEY, 'failing_calls', 1)
    .expire(HEALTH_KEY, KEEP_S)
    .exec()
}

async function recordSpend(purpose: string, micros: number, now = new Date()): Promise<void> {
  const keys = spendKeys(now)
  await redis.multi()
    .incrby(keys.day, micros).expire(keys.day, KEEP_S)
    .incrby(keys.month, micros).expire(keys.month, KEEP_S)
    .hincrby(keys.calls, purpose, 1).expire(keys.calls, KEEP_S)
    // A call that worked: Claude is answering again
    .hset(HEALTH_KEY, 'ok_at', now.toISOString()).hdel(HEALTH_KEY, 'failing_since', 'failing_calls').expire(HEALTH_KEY, KEEP_S)
    .exec()
}

/**
 * Text without unpaired UTF-16 surrogates (half an emoji, as a summary cut
 * at 160 characters can leave), which make the API refuse the whole request
 * as invalid JSON.
 */
export function wellFormed(text: string): string {
  return text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
}

export interface ClaudeReply {
  text:         string
  inputTokens:  number
  outputTokens: number
  costMicros:   number
  /** Why the reply ended: "end_turn", "max_tokens" (cut short), "refusal" … */
  stopReason?:  string
}

/**
 * Thinking off for these short jobs. Claude's 5.5 models think by default,
 * and thinking tokens count toward max_tokens, so a small limit can end the
 * reply before any text: on Oct 11, 2026 most of the editor's calls came back
 * empty that way. Haiku 5.5 turns it off with "disabled" (allowed at its
 * default effort, medium); Sonnet 5.5's lowest setting is "between_tools".
 * Older models don't think unless asked.
 */
export function thinkingOff(model: string): { type: string } | undefined {
  if (/^claude-haiku-5/.test(model)) return { type: 'disabled' }
  if (/^claude-sonnet-5/.test(model)) return { type: 'between_tools' }
  return undefined
}

/**
 * One Messages API call within the cap. Null without a key, when the cap is
 * reached (or Redis can't say), or on any error: callers keep what they had.
 */
export async function askClaude(opts: {
  purpose:    string
  system:     string
  prompt:     string
  maxTokens:  number
  model?:     string
  timeoutMs?: number
}): Promise<ClaudeReply | null> {
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) { lastMiss = 'no key'; return null }
  if (!(await claudeBudgetLeft(new Date(), opts.purpose).catch(() => false))) { lastMiss = 'our cap for today'; return null }
  const model = opts.model ?? CLAUDE_SMALL
  const post = (body: Record<string, unknown>) => fetch('https://api.anthropic.com/v1/messages', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body:    JSON.stringify(body),
    signal:  AbortSignal.timeout(opts.timeoutMs ?? 60_000),
  })
  try {
    // No temperature: newer Claude models refuse non-default values
    const request = {
      model,
      max_tokens: opts.maxTokens,
      system:     wellFormed(opts.system),
      messages:   [{ role: 'user', content: wellFormed(opts.prompt) }],
    }
    const thinking = thinkingOff(model)
    let res = await post(thinking ? { ...request, thinking } : request)
    if (!res.ok && thinking && res.status === 400) {
      // A model that won't take that setting: ask again with its default
      // thinking, and room for it on top of the answer
      const body = await res.text().catch(() => '')
      if (!/thinking/i.test(body)) {
        logger.warn({ status: res.status, purpose: opts.purpose, model, body: body.slice(0, 300) }, 'Claude call failed')
        await recordFailure(opts.purpose, model, res.status, failureReason(res.status, body)).catch(() => {})
        return null
      }
      logger.warn({ purpose: opts.purpose, model, body: body.slice(0, 200) }, 'Claude: thinking setting refused, asking with the default')
      res = await post({ ...request, max_tokens: opts.maxTokens + 2_048 })
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      logger.warn({ status: res.status, purpose: opts.purpose, model, body: body.slice(0, 300) }, 'Claude call failed')
      await recordFailure(opts.purpose, model, res.status, failureReason(res.status, body)).catch(() => {})
      return null
    }
    const json = await res.json() as {
      content?:     Array<{ type: string; text?: string }>
      usage?:       { input_tokens?: number; output_tokens?: number }
      stop_reason?: string
    }
    const inputTokens  = json.usage?.input_tokens ?? 0
    const outputTokens = json.usage?.output_tokens ?? 0
    const micros = costMicros(model, inputTokens, outputTokens)
    lastMiss = null
    await recordSpend(opts.purpose, micros).catch(err => logger.warn({ err }, 'Claude spend not recorded'))
    // (by type: a reply can start with thinking blocks)
    const text = (json.content ?? []).filter(c => c.type === 'text').map(c => c.text ?? '').join('').trim()
    if (!text || json.stop_reason === 'refusal') {
      logger.warn({ purpose: opts.purpose, model, stopReason: json.stop_reason, outputTokens }, 'Claude: reply without text')
    }
    return { text: json.stop_reason === 'refusal' ? '' : text, inputTokens, outputTokens, costMicros: micros, stopReason: json.stop_reason }
  } catch (err) {
    logger.warn({ err, purpose: opts.purpose, model }, 'Claude call failed')
    await recordFailure(opts.purpose, model, null, failureReason(null, '', err)).catch(() => {})
    return null
  }
}
