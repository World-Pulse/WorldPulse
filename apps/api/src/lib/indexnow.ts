/**
 * IndexNow (Dec 7, 2026; Devon, 9:50 PM: "How much of this can you do on your own?"): tells the search engines
 * that share IndexNow (Bing, which ChatGPT's search and Copilot draw on, and Yandex, Seznam, Naver and Yep) about
 * each story page as soon as it is in the sitemap, instead of waiting for their crawlers to come back. On Dec 7
 * Bing read 106 to 569 of our pages a day while about a thousand stories a day are verified.
 *
 * Every 10 minutes, the sitemap's stories (GET /stories/sitemap: each story verified in the last 7 days, once, at
 * its canonical page) that IndexNow hasn't had yet, or that changed since they were sent more than 12 hours ago,
 * go to api.indexnow.org in one request (at most 10,000 addresses, the protocol's limit). A page is marked sent
 * only when IndexNow answers 200 or 202; after a 429 the job waits an hour. Pages that have left the sitemap are
 * forgotten, so the record stays the sitemap's size.
 *
 * The key is public by design: the file https://world-pulse.io/<key>.txt (apps/web/public) proves the site is ours.
 * Runs only in production; INDEXNOW=off turns it off.
 *
 * The coverage-gap reports go in the same tick, after the stories (lib/indexnow-reports.ts, Dec 12, 2026): each
 * finished week's once it is reachable, again only when what it publishes materially changes; the last 7 days at most
 * once a day, on a change in its ranking; every submission logged (GET /api/v1/public/indexnow).
 */

import { redis } from '../db/redis'
import { logger } from './logger'
import { keptStorySitemap } from '../routes/stories'

export const INDEXNOW_KEY = 'c6493fe2924ba6c3a9908f7daebf3a05'
export const INDEXNOW_HOST = 'world-pulse.io'
const SITE = `https://${INDEXNOW_HOST}`
export const INDEXNOW_KEY_LOCATION = `${SITE}/${INDEXNOW_KEY}.txt`
const ENDPOINT = 'https://api.indexnow.org/indexnow'

const TICK_MS = 10 * 60_000
/** The first pass waits for the API to settle after a deploy */
const FIRST_PASS_MS = 3 * 60_000
/** A changed page goes again only this long after it was last sent */
export const RESEND_MS = 12 * 3_600_000
/** The protocol's limit for one request */
export const MAX_URLS = 10_000

/** story page → when it was last sent (ms) */
export const SENT_KEY = 'indexnow:sent'
/** The last pass, for the ops status: when, how many, IndexNow's answer */
export const LAST_KEY = 'indexnow:last'
/** Set for an hour after IndexNow answers 429 */
export const PAUSE_KEY = 'indexnow:pause'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface SitemapStory { id: string; updatedAt?: string }

export function storyPage(id: string): string {
  return `${SITE}/signals/${id}`
}

/**
 * The pages to send, in the sitemap's order (newest change first): those never sent, and those changed after they
 * were sent once RESEND_MS has passed since. At most MAX_URLS.
 */
export function pagesToSend(stories: SitemapStory[], sent: Record<string, string>, now = Date.now()): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const s of stories) {
    if (out.length >= MAX_URLS) break
    if (typeof s?.id !== 'string' || !UUID_RE.test(s.id)) continue
    const url = storyPage(s.id)
    if (seen.has(url)) continue
    seen.add(url)
    const last = Number(sent[url])
    if (!Number.isFinite(last) || last <= 0) { out.push(url); continue }
    const changed = Date.parse(s.updatedAt ?? '')
    if (Number.isFinite(changed) && changed > last && now - last >= RESEND_MS) out.push(url)
  }
  return out
}

/** One IndexNow request; the HTTP status, or null when it couldn't be sent */
export async function submitToIndexNow(urls: string[], fetchFn: typeof fetch = fetch): Promise<number | null> {
  try {
    const res = await fetchFn(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: INDEXNOW_HOST, key: INDEXNOW_KEY, keyLocation: INDEXNOW_KEY_LOCATION, urlList: urls }),
      signal: AbortSignal.timeout(30_000),
    })
    return res.status
  } catch (err) {
    logger.warn({ err }, 'IndexNow request failed')
    return null
  }
}

export interface IndexNowPass { at: string; listed: number; sent: number; status: number | null; forgot: number; paused?: boolean }

export async function runIndexNow(now = Date.now(), fetchFn: typeof fetch = fetch): Promise<IndexNowPass> {
  const at = new Date(now).toISOString()
  if (await redis.get(PAUSE_KEY)) return { at, listed: 0, sent: 0, status: null, forgot: 0, paused: true }
  const kept = await keptStorySitemap()
  const stories: SitemapStory[] = Array.isArray(kept?.data?.stories) ? kept.data.stories : []
  const sent = (await redis.hgetall(SENT_KEY)) ?? {}

  // pages that left the sitemap (older than its 7 days) are forgotten
  const listed = new Set(stories.filter(s => typeof s?.id === 'string' && UUID_RE.test(s.id)).map(s => storyPage(s.id)))
  const gone = stories.length > 0 ? Object.keys(sent).filter(u => !listed.has(u)) : []
  for (let i = 0; i < gone.length; i += 500) await redis.hdel(SENT_KEY, ...gone.slice(i, i + 500))

  const urls = pagesToSend(stories, sent, now)
  let status: number | null = null
  if (urls.length > 0) {
    status = await submitToIndexNow(urls, fetchFn)
    if (status === 200 || status === 202) {
      const marks: Record<string, string> = {}
      for (const u of urls) marks[u] = String(now)
      await redis.hset(SENT_KEY, marks)
    } else if (status === 429) {
      await redis.set(PAUSE_KEY, '1', 'EX', 3_600)
    }
  }
  const pass: IndexNowPass = { at, listed: listed.size, sent: status === 200 || status === 202 ? urls.length : 0, status, forgot: gone.length }
  await redis.set(LAST_KEY, JSON.stringify({ ...pass, tried: urls.length }), 'EX', 7 * 86_400)
  if (urls.length > 0 && pass.sent === 0) logger.warn({ ...pass, tried: urls.length }, 'IndexNow did not take the pages')
  else if (urls.length > 0) logger.info(pass, 'IndexNow: pages sent')
  return pass
}

/** Production only; INDEXNOW=off turns it off */
export function indexNowEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if ((env.INDEXNOW ?? '').trim().toLowerCase() === 'off') return false
  return env.NODE_ENV === 'production'
}

let firstPass: ReturnType<typeof setTimeout> | null = null
let timer: ReturnType<typeof setInterval> | null = null

export function startIndexNow(): void {
  if (timer || firstPass || !indexNowEnabled()) return
  const pass = () => {
    void runIndexNow().catch(err => logger.warn({ err }, 'IndexNow pass failed (non-fatal)'))
      // then the coverage-gap reports (imported here: that module imports this one)
      .then(() => import('./indexnow-reports.js'))
      .then(m => m.runReportIndexNow())
      .catch(err => logger.warn({ err }, 'IndexNow reports pass failed (non-fatal)'))
      // then the country pages and the Daily Briefing (Dec 24, 2026; lib/indexnow-pages.ts)
      .then(() => import('./indexnow-pages.js'))
      .then(m => m.runPagesIndexNow())
      .catch(err => logger.warn({ err }, 'IndexNow country pages and briefing pass failed (non-fatal)'))
  }
  firstPass = setTimeout(() => { firstPass = null; pass(); timer = setInterval(pass, TICK_MS) }, FIRST_PASS_MS)
}

export function stopIndexNow(): void {
  if (firstPass) { clearTimeout(firstPass); firstPass = null }
  if (timer) { clearInterval(timer); timer = null }
}
