/**
 * Use from outside (Oct 22, 2026): the API and the MCP server used by anyone
 * but WorldPulse's own website, the number to watch since Devon OK'd the
 * direction on Oct 21 ("Let's get after it"): WorldPulse as the counted,
 * sourced layer other tools and AI assistants build on. Nothing counted it.
 *
 * Counted, a UTC day at a time, in Redis:
 *   use:outside:<YYYY-MM-DD>  "<METHOD> <route>" → calls, and "total",
 *                             "with_key" (an API key was sent), "ai" (an AI
 *                             agent: GPTBot, ClaudeBot, ChatGPT-User...),
 *                             "bot" (other crawlers), "client" (the rest:
 *                             scripts, apps, other websites' pages) and
 *                             "own" (WorldPulse's own checks, not in total)
 *   use:mcp:<YYYY-MM-DD>      tool → calls, and "total" (MCP tools/call)
 * kept 45 days. Counts only: no addresses, keys or user agents.
 *
 * Not counted: the website's own server (lib/site-calls.ts) and readers'
 * browsers on world-pulse.io pages (their Origin or Referer), the calls an
 * MCP tool makes to the API for its client (counted as the tool), account,
 * payment, sign-in, admin, health and status routes, preflights, addresses no
 * route answers, and server errors. WorldPulse's own checks (the autopilot's,
 * Claude's) say who they are in their user agent (WorldPulse-Autopilot): they
 * are counted apart, as "own", and left out of the total, so checking the
 * number never moves it. (A client calling itself that only lowers the
 * count, never raises it.)
 */
import type Redis from 'ioredis'
import { isInternalCall } from './internal-call'
import { isSiteCall } from './site-calls'

export const OUTSIDE_USE_KEEP_S = 45 * 86_400

const day = (now: Date) => now.toISOString().slice(0, 10)
export const outsideUseKey = (now = new Date()) => `use:outside:${day(now)}`
export const mcpUseKey = (now = new Date()) => `use:mcp:${day(now)}`

/** WorldPulse's own pages: a reader's browser calls the API from these */
const OWN_SITES = new Set(['world-pulse.io', 'www.world-pulse.io'])
/** Routes that aren't use of the data: health and status, accounts, payment, sign-in, admin, the site's own page counts */
const NOT_USE = [
  '/api/v1/health', '/api/v1/status', '/api/v1/auth', '/api/v1/admin', '/api/v1/analytics', '/api/v1/billing',
  '/api/v1/developer', '/api/v1/me', '/api/v1/users', '/api/v1/notifications', '/api/v1/alerts', '/api/v1/uploads', '/api/v1/pro',
]

/** WorldPulse's own checks name themselves so (scripts, the autopilot, Claude's checks) */
const OWN_CHECKS = /WorldPulse-Autopilot/i
/** One of WorldPulse's own checks, by its user agent */
export function isOwnCheck(userAgent: unknown): boolean {
  return typeof userAgent === 'string' && OWN_CHECKS.test(userAgent)
}

/**
 * WorldPulse's own MCP connector (Dec 11, 2026; Devon: "our own MCP use left out of the counts"): Devon's claude.ai
 * connector, and with it his chats and Claude's sessions and scheduled tasks, calls the MCP server at an address
 * ending in ?own=1. Its calls come from Anthropic's addresses as anyone's in Claude do, so the address is the only
 * way to tell them apart. They are counted apart, as own, and left out of every outside count (a stranger using the
 * address only lowers the counts, never raises them).
 */
export const OWN_MCP_PARAM = 'own'
export function sentOwnMark(query: unknown): boolean {
  return typeof query === 'object' && query !== null && (query as Record<string, unknown>)[OWN_MCP_PARAM] === '1'
}

const hostOf = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null
  try { return new URL(v).hostname.toLowerCase() } catch { return null }
}

/** A reader's browser on a world-pulse.io page */
export function fromOwnPages(headers: Record<string, unknown>): boolean {
  const origin = hostOf(headers.origin) ?? hostOf(headers.referer)
  return origin !== null && OWN_SITES.has(origin)
}

const AI_AGENTS = /GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai|PerplexityBot|Perplexity-User|Google-Extended|Applebot-Extended|Bytespider|CCBot|meta-externalagent|Amazonbot|cohere-ai|DuckAssistBot|MistralAI-User/i
const BOTS = /bot\b|crawler|spider|slurp|bingpreview|facebookexternalhit|feedfetcher|headlesschrome/i

/** Who is asking, by its user agent: an AI agent, another crawler, or a client (scripts, apps, browsers elsewhere) */
export function askerKind(userAgent: unknown): 'ai' | 'bot' | 'client' {
  const ua = typeof userAgent === 'string' ? userAgent : ''
  if (AI_AGENTS.test(ua)) return 'ai'
  if (BOTS.test(ua)) return 'bot'
  return 'client'
}

export interface UseRequest {
  method: string
  ip?: string
  headers: Record<string, unknown>
  routeOptions?: { url?: string }
}

/** Whether a request answered with this status is use from outside */
export function isOutsideUse(req: UseRequest, statusCode: number): boolean {
  const route = req.routeOptions?.url
  if (!route || statusCode >= 500 || req.method === 'OPTIONS' || req.method === 'HEAD') return false
  if (!(route.startsWith('/api/v1/') || route === '/mcp' || route.startsWith('/mcp/'))) return false
  if (NOT_USE.some(p => route === p || route.startsWith(`${p}/`))) return false
  if (isInternalCall(req.headers) || isSiteCall(req) || fromOwnPages(req.headers)) return false
  return true
}

const KEY_SHAPED = /^wp_live_[0-9a-f]{32}$/
/** An API key was sent, in X-Api-Key or as a bearer token (lib/api-plan.ts reads the same two) */
export function sentApiKey(headers: Record<string, unknown>): boolean {
  const x = typeof headers['x-api-key'] === 'string' ? headers['x-api-key'].trim() : ''
  if (KEY_SHAPED.test(x)) return true
  const auth = typeof headers.authorization === 'string' ? headers.authorization.trim() : ''
  return /^bearer\s+/i.test(auth) && KEY_SHAPED.test(auth.replace(/^bearer\s+/i, ''))
}

/** Count one call from outside (true when counted in the total); never fails the request (a Redis error is ignored) */
export async function countOutsideUse(redis: Pick<Redis, 'multi'>, req: UseRequest, statusCode: number, now = new Date()): Promise<boolean> {
  if (!isOutsideUse(req, statusCode)) return false
  try {
    const key = outsideUseKey(now)
    if (isOwnCheck(req.headers['user-agent'])) {
      await redis.multi().hincrby(key, 'own', 1).expire(key, OUTSIDE_USE_KEEP_S).exec()
      return false
    }
    const m = redis.multi()
      .hincrby(key, `${req.method} ${req.routeOptions!.url}`, 1)
      .hincrby(key, 'total', 1)
      .hincrby(key, askerKind(req.headers['user-agent']), 1)
    if (sentApiKey(req.headers)) m.hincrby(key, 'with_key', 1)
    await m.expire(key, OUTSIDE_USE_KEEP_S).exec()
    return true
  } catch {
    return false
  }
}

// ─── Who connects to the MCP server (Dec 4, 2026; the AI adoption plan's "Learn who connects") ───
// An MCP app sends its name when it connects (initialize's clientInfo.name). Counted a UTC day at a time, kept 45
// days, apart from the tool counts (so a name can never pass for a tool):
//   use:mcpwho:<YYYY-MM-DD>  "connects" (initializes from outside), "app:<family>" (MCP_APPS: Claude, ChatGPT,
//                            Cursor...; "other" for any other name, "none" when none was sent), "name:<name>" (the
//                            name as sent, kept to letters, digits, spaces and . _ -, 40 characters; MCP_NAMES_MAX a
//                            day, then "name:(more)"; for the admin page, never public), "via:anthropic" and
//                            "via:openai" (tool calls from the addresses those companies publish for their
//                            assistants' tools, lib/ai-platforms.ts) and "keyed" (tool calls that sent an API key)
// The public counter shows the families only: a name is whatever an app chooses to send.
export const mcpWhoKey = (now = new Date()) => `use:mcpwho:${day(now)}`
export const MCP_NAMES_MAX = 200

/** App families by the name an MCP client sends, the first that matches */
export const MCP_APPS: ReadonlyArray<readonly [string, RegExp]> = [
  ['Claude Code', /claude[-_ ]?code/i],
  ['Claude', /claude|anthropic/i],
  ['ChatGPT', /openai|chatgpt/i],
  ['Cursor', /cursor/i],
  ['VS Code', /visual studio code|vscode|vs code|copilot/i],
  ['Windsurf', /windsurf|codeium/i],
  ['Cline', /\bcline\b|roo[-_ ]?code|kilo[-_ ]?code/i],
  ['Gemini', /gemini/i],
  ['Perplexity', /perplexity/i],
  ['Mistral', /mistral|le ?chat/i],
  ['Goose', /goose/i],
  ['Zed', /\bzed\b/i],
  ['Continue', /^continue/i],
  ['LibreChat', /librechat/i],
  ['n8n', /\bn8n\b/i],
  ['LangChain', /langchain|langgraph/i],
  ['MCP Inspector', /inspector/i],
  ['mcp-remote', /mcp-remote/i],
  ['Smithery', /smithery/i],
  ['Glama', /glama/i],
  ['Postman', /postman/i],
  ['Raycast', /raycast/i],
]

/** The family of an MCP client's name (MCP_APPS), "other" for any other name, null when it sent none */
export function mcpAppOf(name: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return null
  return MCP_APPS.find(([, p]) => p.test(name))?.[0] ?? 'other'
}

/** A client's name as kept: letters, digits, spaces and . _ -, 40 characters at most; null when nothing is left */
export function mcpNameOf(name: unknown): string | null {
  if (typeof name !== 'string') return null
  const kept = name.replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40)
  return kept || null
}

/** Count one connection from outside (initialize), by app; never fails the call */
export async function countMcpConnect(redis: Pick<Redis, 'multi' | 'hexists' | 'hlen'>, clientInfo: unknown, now = new Date()): Promise<void> {
  try {
    const key = mcpWhoKey(now)
    const info = clientInfo && typeof clientInfo === 'object' ? clientInfo as Record<string, unknown> : {}
    const m = redis.multi().hincrby(key, 'connects', 1).hincrby(key, `app:${mcpAppOf(info.name) ?? 'none'}`, 1)
    const name = mcpNameOf(info.name)
    if (name) {
      const field = `name:${name}`
      const room = (await redis.hexists(key, field)) || (await redis.hlen(key)) < MCP_NAMES_MAX
      m.hincrby(key, room ? field : 'name:(more)', 1)
    }
    await m.expire(key, OUTSIDE_USE_KEEP_S).exec()
  } catch { /* the call was answered */ }
}

/** Who made a tool call: from an AI company's published tool addresses (lib/ai-platforms.ts), with an API key */
export interface ToolCaller { platform?: string | null; keyed?: boolean }

/** Count one MCP tool call (routes/mcp.ts); never fails the call */
export async function countMcpTool(redis: Pick<Redis, 'multi'>, tool: string, now = new Date(), caller: ToolCaller = {}): Promise<void> {
  try {
    const key = mcpUseKey(now)
    const m = redis.multi()
      .hincrby(key, /^[a-z_]{1,40}$/.test(tool) ? tool : '(other)', 1)
      .hincrby(key, 'total', 1)
      .expire(key, OUTSIDE_USE_KEEP_S)
    if (caller.platform || caller.keyed) {
      const who = mcpWhoKey(now)
      if (caller.platform) m.hincrby(who, `via:${caller.platform}`, 1)
      if (caller.keyed) m.hincrby(who, 'keyed', 1)
      m.expire(who, OUTSIDE_USE_KEEP_S)
    }
    await m.exec()
  } catch { /* the call was answered */ }
}

/** WorldPulse's own MCP use (sentOwnMark, isOwnCheck): a tool call or a connection, a UTC day at a time, in the
 *  who-connects hash ("own_calls", "own_connects"), never in the outside counts */
export async function countMcpOwn(redis: Pick<Redis, 'multi'>, what: 'call' | 'connect', now = new Date()): Promise<void> {
  try {
    const who = mcpWhoKey(now)
    await redis.multi().hincrby(who, what === 'call' ? 'own_calls' : 'own_connects', 1).expire(who, OUTSIDE_USE_KEEP_S).exec()
  } catch { /* the call was answered */ }
}

/** One day's who-connects counts (use:mcpwho), names left out unless asked for */
export interface McpWho {
  connects: number
  apps: Record<string, number>
  via: Record<string, number>
  keyed: number
  names?: Record<string, number>
}

export function mcpWho(who: Record<string, string> | null, withNames = false): McpWho {
  const w = who ?? {}
  const pick = (prefix: string) => Object.fromEntries(Object.entries(w)
    .filter(([f]) => f.startsWith(prefix))
    .map(([f, n]) => [f.slice(prefix.length), num(n)] as const)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])))
  const out: McpWho = { connects: num(w.connects), apps: pick('app:'), via: pick('via:'), keyed: num(w.keyed) }
  if (withNames) out.names = pick('name:')
  return out
}

export interface UseDay {
  day: string
  total: number
  withKey: number
  ai: number
  bots: number
  clients: number
  /** WorldPulse's own checks, left out of the total */
  own: number
  /** The routes called most, "<METHOD> <route>" → calls (10 at most) */
  routes: Record<string, number>
  mcp: { total: number; tools: Record<string, number>; who?: McpWho }
}

const num = (v: unknown) => Math.max(0, Math.round(Number(v) || 0))

/** One day's counts from its two hashes */
export function useDay(dayName: string, outside: Record<string, string> | null, mcp: Record<string, string> | null,
  who?: Record<string, string> | null): UseDay {
  const o = outside ?? {}
  const routes = Object.entries(o)
    .filter(([field]) => / \//.test(field))
    .map(([field, n]) => [field, num(n)] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
  const m = mcp ?? {}
  const tools = Object.fromEntries(Object.entries(m).filter(([f]) => f !== 'total').map(([f, n]) => [f, num(n)]).sort((a, b) => Number(b[1]) - Number(a[1])))
  return {
    day: dayName,
    total: num(o.total),
    withKey: num(o.with_key),
    ai: num(o.ai),
    bots: num(o.bot),
    clients: num(o.client),
    own: num(o.own),
    routes: Object.fromEntries(routes),
    mcp: { total: num(m.total), tools, ...(who && Object.keys(who).length ? { who: mcpWho(who, true) } : {}) },
  }
}

/** The last `days` days (today first) */
export async function outsideUse(redis: Pick<Redis, 'hgetall'>, days = 14, now = new Date()): Promise<UseDay[]> {
  const out: UseDay[] = []
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getTime() - i * 86_400_000)
    const [outside, mcp, who] = await Promise.all([
      redis.hgetall(outsideUseKey(d)).catch(() => null),
      redis.hgetall(mcpUseKey(d)).catch(() => null),
      redis.hgetall(mcpWhoKey(d)).catch(() => null),
    ])
    out.push(useDay(day(d), outside, mcp, who))
  }
  return out
}

// ─── AI tool use, in public (Devon, Nov 11, 2026: "Yes, ai tools can be public now that we have 100") ───
// GET /api/v1/public/ai-tools (routes/mcp.ts): the MCP server's tool calls from outside, a UTC day at a time.
// Counts only, as above: no addresses, keys, user agents or questions.

/** The most days a public answer covers (the counts are kept 45 days) */
export const AI_TOOLS_DAYS_MAX = 45

export interface AiToolsUse {
  /** Tools the MCP server offers */
  offered: number
  /** The days asked for, oldest first, today (UTC) last */
  days: Array<{ day: string; calls: number }>
  today: number
  last7Days: number
  /** Over all the days asked for */
  total: number
  /** Tools called at least once over the days asked for */
  toolsUsed: number
  /** The most called tools over the last 7 days, most first (10 at most) */
  topTools: Array<{ tool: string; calls: number }>
  /** Apps connecting (Dec 4, 2026): connections (an app starting to use the server) today, over the last 7 days and
   *  over the days asked for, and the apps that connected over the last 7 days by family (MCP_APPS), most first */
  connects: { today: number; last7Days: number; total: number }
  apps: Array<{ app: string; connects: number }>
  /** Tool calls over the last 7 days from the addresses Anthropic and OpenAI publish for their assistants' tools, and
   *  with an API key */
  last7DaysVia: { anthropic: number; openai: number; withKey: number }
  /** WorldPulse's own use, left out of every count above (Dec 11, 2026): its own connector's tool calls today and over
   *  the last 7 days, and its connections over the last 7 days (countMcpOwn; counted from Dec 11) */
  own: { today: number; last7Days: number; connects7Days: number }
}

/** One public answer from each day's tool counts (today first, as readMcpUse gives them) */
export function aiToolsUse(byDay: Array<{ day: string; mcp: Record<string, string> | null; who?: Record<string, string> | null }>, offered: number): AiToolsUse {
  const days = byDay.map(d => ({ day: d.day, calls: num(d.mcp?.total) }))
  const who = byDay.map(d => mcpWho(d.who ?? null))
  const apps = new Map<string, number>()
  const via = { anthropic: 0, openai: 0, withKey: 0 }
  who.slice(0, 7).forEach(w => {
    for (const [app, n] of Object.entries(w.apps)) apps.set(app, (apps.get(app) ?? 0) + n)
    via.anthropic += w.via.anthropic ?? 0
    via.openai += w.via.openai ?? 0
    via.withKey += w.keyed
  })
  const week = new Map<string, number>()
  const used = new Set<string>()
  byDay.forEach((d, i) => {
    for (const [tool, n] of Object.entries(d.mcp ?? {})) {
      if (tool === 'total' || num(n) === 0) continue
      used.add(tool)
      if (i < 7) week.set(tool, (week.get(tool) ?? 0) + num(n))
    }
  })
  return {
    offered,
    days: [...days].reverse(),
    today: days[0]?.calls ?? 0,
    last7Days: days.slice(0, 7).reduce((s, d) => s + d.calls, 0),
    total: days.reduce((s, d) => s + d.calls, 0),
    toolsUsed: used.size,
    topTools: [...week].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([tool, calls]) => ({ tool, calls })),
    connects: {
      today: who[0]?.connects ?? 0,
      last7Days: who.slice(0, 7).reduce((s, w) => s + w.connects, 0),
      total: who.reduce((s, w) => s + w.connects, 0),
    },
    apps: [...apps].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([app, connects]) => ({ app, connects })),
    last7DaysVia: via,
    own: {
      today: num(byDay[0]?.who?.own_calls),
      last7Days: byDay.slice(0, 7).reduce((s, d) => s + num(d.who?.own_calls), 0),
      connects7Days: byDay.slice(0, 7).reduce((s, d) => s + num(d.who?.own_connects), 0),
    },
  }
}

/** Each of the last `days` UTC days' tool counts and who-connects counts, today first */
export async function readMcpUse(redis: Pick<Redis, 'hgetall'>, days: number, now = new Date()): Promise<Array<{ day: string; mcp: Record<string, string> | null; who: Record<string, string> | null }>> {
  const n = Math.min(AI_TOOLS_DAYS_MAX, Math.max(1, Math.floor(days) || 1))
  const dates = Array.from({ length: n }, (_, i) => new Date(now.getTime() - i * 86_400_000))
  return Promise.all(dates.map(async d => {
    const [mcp, who] = await Promise.all([
      redis.hgetall(mcpUseKey(d)).catch(() => null),
      redis.hgetall(mcpWhoKey(d)).catch(() => null),
    ])
    return { day: day(d), mcp, who }
  }))
}
