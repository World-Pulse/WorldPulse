/**
 * A site's rules before the collector opens an article page (Dec 24, 2026): the no-fetch list
 * (lib/no-fetch-sites.ts), then the site's robots.txt read by RFC 9309.
 *
 * robots.txt: the group naming WorldPulse if there is one, else the * group; the longest matching rule
 * wins and Allow wins a tie; * and $ in a rule work as RFC 9309 says. A 4xx answer other than 429 means
 * the site sets no rules (allowed). A 429, a 5xx, a timeout or a network error means don't fetch. Each
 * site's answer is kept in Redis for 24 hours (1 hour after an error) and in memory while it is being
 * read, so two pages on one site make one robots.txt request.
 */
import { noFetchDomain } from './no-fetch-sites'

/** The extractor's own user agent; its product token for robots.txt groups is "worldpulse" */
export const READER_USER_AGENT = 'Mozilla/5.0 (compatible; WorldPulse/1.0; +https://world-pulse.io)'
const PRODUCT_TOKEN = 'worldpulse'
const ROBOTS_TIMEOUT_MS = 8_000
const ROBOTS_MAX_BYTES = 500 * 1024          // RFC 9309: at least 500 KiB is parsed
const OK_TTL_S = 24 * 3600
const ERROR_TTL_S = 3600

export type SkipReason = 'list' | 'robots' | 'robots-unreachable'
export type SiteVerdict = { ok: true } | { ok: false; reason: SkipReason; domain?: string }

interface Rule { allow: boolean; path: string }
/** A site's robots.txt answer: the rules that apply to us, or "no rules", or "unreachable" */
export type RobotsAnswer = { kind: 'rules'; rules: Rule[] } | { kind: 'none' } | { kind: 'unreachable' }

type RedisLike = {
  get: (k: string) => Promise<string | null>
  setex: (k: string, ttl: number, v: string) => Promise<unknown>
}
let redis: RedisLike | null = null
export function setSiteRulesRedis(r: RedisLike | null): void { redis = r }

type Fetcher = (url: string, init: RequestInit) => Promise<Response>
let fetcher: Fetcher = (url, init) => fetch(url, init)
/** For tests */
export function setSiteRulesFetch(f: Fetcher | null): void { fetcher = f ?? ((url, init) => fetch(url, init)) }

const inFlight = new Map<string, { at: number; answer: Promise<RobotsAnswer> }>()
const MEMO_MS = 60_000
/** For tests */
export function clearSiteRulesMemo(): void { inFlight.clear() }

/** Parse robots.txt and return the rules of the group that applies to our product token */
export function rulesFor(text: string, token = PRODUCT_TOKEN): Rule[] {
  type Group = { agents: string[]; rules: Rule[] }
  const groups: Group[] = []
  let cur: Group | null = null
  let lastWasAgent = false
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    if (!line) continue
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[1]!.toLowerCase()
    const value = m[2]!.trim()
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur) }
      cur.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else if (key === 'allow' || key === 'disallow') {
      lastWasAgent = false
      if (!cur) continue
      if (key === 'disallow' && value === '') continue          // an empty Disallow blocks nothing
      cur.rules.push({ allow: key === 'allow', path: value })
    } else {
      lastWasAgent = false                                      // sitemap, crawl-delay and others end nothing
    }
  }
  const ours = groups.filter(g => g.agents.some(a => a.split('/')[0]!.trim() === token))
  const pick = ours.length ? ours : groups.filter(g => g.agents.includes('*'))
  return pick.flatMap(g => g.rules)                             // RFC 9309: groups for one agent are combined
}

function ruleMatches(path: string, rule: string): boolean {
  const anchored = rule.endsWith('$')
  const body = anchored ? rule.slice(0, -1) : rule
  const re = '^' + body.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : '')
  return new RegExp(re).test(path)
}

/** Whether rules allow a path (with its query): the longest match wins, Allow wins a tie */
export function allowedBy(rules: Rule[], pathAndQuery: string): boolean {
  let best: Rule | null = null
  for (const r of rules) {
    if (!ruleMatches(pathAndQuery, r.path)) continue
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow && !best.allow)) best = r
  }
  return !best || best.allow
}

async function readRobots(origin: string): Promise<RobotsAnswer> {
  try {
    const res = await fetcher(`${origin}/robots.txt`, {
      headers: { 'User-Agent': READER_USER_AGENT, Accept: 'text/plain,*/*;q=0.5' },
      redirect: 'follow',
      signal: AbortSignal.timeout(ROBOTS_TIMEOUT_MS),
    })
    if (res.status === 429 || res.status >= 500) return { kind: 'unreachable' }
    if (res.status >= 400) return { kind: 'none' }
    if (res.status >= 300) return { kind: 'unreachable' }       // a redirect left unfollowed
    const text = (await res.text()).slice(0, ROBOTS_MAX_BYTES)
    return { kind: 'rules', rules: rulesFor(text) }
  } catch {
    return { kind: 'unreachable' }
  }
}

/** A site's robots.txt answer, from Redis, memory or the site */
export async function robotsFor(origin: string): Promise<RobotsAnswer> {
  const key = `robots:v1:${origin}`
  if (redis) {
    const hit = await redis.get(key).catch(() => null)
    if (hit) { try { return JSON.parse(hit) as RobotsAnswer } catch { /* read it again */ } }
  }
  const memo = inFlight.get(origin)
  if (memo && Date.now() - memo.at < MEMO_MS) return memo.answer
  const answer = readRobots(origin)
  inFlight.set(origin, { at: Date.now(), answer })
  const a = await answer
  if (redis) await redis.setex(key, a.kind === 'unreachable' ? ERROR_TTL_S : OK_TTL_S, JSON.stringify(a)).catch(() => undefined)
  return a
}

/** Whether the collector may open this page: the no-fetch list first, then robots.txt */
export async function mayFetch(url: string): Promise<SiteVerdict> {
  let u: URL
  try { u = new URL(url) } catch { return { ok: false, reason: 'robots-unreachable' } }
  const listed = noFetchDomain(u.hostname)
  if (listed) return { ok: false, reason: 'list', domain: listed }
  const answer = await robotsFor(u.origin)
  if (answer.kind === 'unreachable') return { ok: false, reason: 'robots-unreachable' }
  if (answer.kind === 'none') return { ok: true }
  return allowedBy(answer.rules, u.pathname + u.search) ? { ok: true } : { ok: false, reason: 'robots' }
}
