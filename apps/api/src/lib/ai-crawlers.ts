/**
 * Verified AI crawlers on the API (Dec 11, 2026; Devon, 9:23 AM ET: "Yes" to raising the API limit for verified AI
 * crawlers to 600 a minute).
 *
 * The website's pages limit was raised for them on Dec 10 (nginx/conf.d/ai-verified.conf), but the API kept its
 * own: 200 a minute per address, and 60 a minute on GET /api/v1/signals/:id, the story data the crawlers read
 * beside the story pages. On Dec 11 (UTC) by 14:26 the AI bots had been turned away 263 times (OpenAI's GPTBot
 * 232, Anthropic's ClaudeBot 31), every one by the API on that route: its own count of refusals
 * (/ops-status.json pipeline.api_limits, lib/refusals.ts) was 263, all GET /api/v1/signals/:id.
 *
 * nginx, the only way in from outside (the API's port isn't published), checks a request as it does for the
 * website: a name an AI company gives its bots AND an address that company publishes for them
 * (nginx/conf.d/ai-addresses.conf, written at each deploy from the lists scripts/readers.py reads). It passes the
 * company in X-WP-AI-Crawler on every request it sends the API, empty otherwise, and an empty one is never sent,
 * so a copy a client wrote never gets through (nginx/conf.d/worldpulse.conf; ai-crawlers.test.ts checks every
 * location that passes to the API sets it). The API believes it only from a proxy on the server's own private
 * network, and never for an address of the server's own or for a call the API makes to itself.
 *
 * A verified crawler gets what the AI companies' tool-call servers get (lib/ai-platforms.ts): 600 a minute across
 * the API (lib/rate-limit-options.ts) and each read endpoint up to ten times its own limit, at most 600
 * (lib/api-plan.ts), each address in its own count. Endpoints that change things and the AI tools (POST /mcp)
 * keep their limits. Nobody else's limit changes.
 */
import { isInternalCall } from './internal-call'
import { isPrivateAddress } from './site-calls'

export const AI_CRAWLER_HEADER = 'x-wp-ai-crawler'
/** The companies nginx can verify, by the names ai-addresses.conf gives them (scripts/ai_addresses.py GEO_NAMES) */
export const AI_CRAWLER_COMPANIES = ['openai', 'anthropic', 'perplexity', 'apple', 'meta', 'parallel', 'amazon'] as const
export type AiCrawlerCompany = (typeof AI_CRAWLER_COMPANIES)[number]

interface CrawlerRequest {
  ip?: string
  headers: Record<string, unknown>
  socket?: { remoteAddress?: string } | null
}

/** The company whose verified crawler sent a request, as nginx found it, or null */
export function aiCrawlerOf(req: CrawlerRequest): AiCrawlerCompany | null {
  const sent = req.headers[AI_CRAWLER_HEADER]
  if (typeof sent !== 'string') return null
  const company = sent.trim().toLowerCase()
  if (!(AI_CRAWLER_COMPANIES as readonly string[]).includes(company)) return null
  // Only nginx sets it: a connection from outside the server's private network can't claim it, whatever it sends
  if (!isPrivateAddress(req.socket?.remoteAddress)) return null
  // A call the API makes to itself counts as the client it is made for (lib/internal-call.ts), and the server's
  // own addresses (the website's own server) are nobody's crawler
  if (isInternalCall(req.headers) || isPrivateAddress(req.ip)) return null
  return company as AiCrawlerCompany
}
