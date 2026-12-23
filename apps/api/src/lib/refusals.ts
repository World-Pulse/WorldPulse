/**
 * How often the API turns a request away as too many (429), by route, a UTC
 * day at a time (plan D3, Oct 21, 2026: "measure 429s"). The plan's first
 * step was to measure; nothing counted them. Kept in Redis as a hash per day
 * (api:429:<YYYY-MM-DD>: "<METHOD> <route>" → count, and "total"), for 3
 * days; /ops-status.json shows today's and yesterday's (pipeline.api_limits).
 * Counts only: no addresses or keys.
 *
 * And by who (Dec 13, 2026; Devon, 10:57 AM, item 10: "Find who is pulling count histories 250 times a day"): 250
 * refusals of GET /api/v1/stories/:id/count-history that day, none an AI company's bot and none the website's own
 * server, and nothing said whose. A second hash, api:429:who:<day>, counts each refusal by route and asker: its kind
 * (an AI agent, another bot or a client: lib/outside-use.ts askerKind) and its user agent's family, the product's
 * name alone ("python-requests", "curl", "googlebot", "browser"), never the whole user agent nor an address; a client
 * that isn't an everyday tool is "other" (GENERIC_CLIENTS). The status file, which is public, shows the top ones
 * (pipeline.api_limits.<day>.who).
 */
import type Redis from 'ioredis'
import { askerKind } from './outside-use'

export const REFUSALS_KEEP_S = 3 * 24 * 3600

export function refusalsKey(now = new Date()): string {
  return `api:429:${now.toISOString().slice(0, 10)}`
}

/** "GET /api/v1/signals/:id": the route's pattern, never the address asked for (ids would make the hash grow without end) */
export function refusalField(method: string, routeUrl: string | undefined): string {
  return `${method} ${routeUrl || '(no route)'}`
}

export function refusalsWhoKey(now = new Date()): string {
  return `api:429:who:${now.toISOString().slice(0, 10)}`
}

/**
 * A user agent's family: the bot or agent it names ("Googlebot", "ChatGPT-User"), "browser" for a browser naming
 * none, else its first product's name ("python-requests/2.31" → "python-requests"), "none" when it sent none.
 * Lower case, at most 32 characters: a name, never the user agent itself
 */
export function askerFamily(userAgent: unknown): string {
  const ua = typeof userAgent === 'string' ? userAgent.trim() : ''
  if (!ua) return 'none'
  const named = /(?:^|[\s;(,])([A-Za-z][\w.-]{0,30}(?:bot|spider|crawler|-user|agent|fetcher))(?=[\s/;),]|$)/i.exec(ua)
  if (named) return named[1]!.toLowerCase().slice(0, 32)
  if (/^Mozilla\//i.test(ua)) return 'browser'
  const first = /^([A-Za-z][\w.+-]{0,31})/.exec(ua)
  return first ? first[1]!.toLowerCase() : 'other'
}

/**
 * The everyday tools and libraries a client's family is named by in the public status file (Dec 13, 2026; Devon,
 * 11:56 AM, of the downsides: the file is public, so a company's own app or scraper must not be named there). Any
 * other client is "other"; a bot keeps its name, which it announces to every site and /ai-bots.json already lists
 */
export const GENERIC_CLIENTS = new Set([
  'browser', 'none', 'other', 'curl', 'wget', 'python-requests', 'python-urllib', 'python-httpx', 'aiohttp', 'httpx',
  'urllib3', 'scrapy', 'go-http-client', 'okhttp', 'java', 'apache-httpclient', 'node', 'node-fetch', 'undici', 'axios',
  'got', 'deno', 'bun', 'ruby', 'faraday', 'php', 'guzzlehttp', 'libwww-perl', 'reqwest', 'dart', 'postmanruntime',
  'insomnia', 'powershell', 'rest-client', 'httpie', 'lwp-request', 'dalvik', 'cfnetwork', 'wordpress',
])

/** "GET /api/v1/stories/:id/count-history · client:python-requests"; a client outside GENERIC_CLIENTS is "client:other" */
export function refusalWhoField(method: string, routeUrl: string | undefined, userAgent: unknown): string {
  const kind = askerKind(userAgent)
  const family = askerFamily(userAgent)
  return `${refusalField(method, routeUrl)} · ${kind}:${kind === 'client' && !GENERIC_CLIENTS.has(family) ? 'other' : family}`
}

/** Count one refusal, by route and by who; never fails the request (a Redis error is ignored) */
export async function countRefusal(redis: Pick<Redis, 'multi'>, method: string, routeUrl: string | undefined, now = new Date(), userAgent?: unknown): Promise<void> {
  try {
    const key = refusalsKey(now)
    const who = refusalsWhoKey(now)
    await redis.multi()
      .hincrby(key, refusalField(method, routeUrl), 1)
      .hincrby(key, 'total', 1)
      .expire(key, REFUSALS_KEEP_S)
      .hincrby(who, refusalWhoField(method, routeUrl, userAgent), 1)
      .expire(who, REFUSALS_KEEP_S)
      .exec()
  } catch {
    // a refusal we can't count is still a refusal; the request was answered
  }
}
