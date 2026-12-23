import { createHash } from 'node:crypto'
import type { StoryOutletCounts } from './story-count'

/**
 * Receipts: the exact count each AI bot was served (Dec 10, 2026; Devon: "keep all the data from every AI bot visit
 * to a story or the data feed and then build a check around it", then "Receipts: record the exact count each bot
 * was served, not just the time of the visit, so matches are exact").
 *
 * nginx keeps rendered story pages (a minute for readers, 10 minutes for crawlers; nginx/conf.d/worldpulse.conf),
 * so a bot that gets a kept copy is served the count of the render that filled it, not the count of the moment it
 * asked. Each story page render writes one line to the web app's output with the count it shows:
 *
 *   WPCOUNT {"t":1765411200123,"id":"<id in the address>","s":"<story id>","o":81,"c":36,"oa":143,"v":1,
 *            "a":"<as-of time of its citation line>","u":"<user agent key>","l":"<wp_lang cookie>","r":1}
 *
 * scripts/readers.py matches every AI bot's visit in nginx's log to the render that served it (nginx logs each
 * request's cache status, which copy it used and the time to the millisecond) and keeps the count with the visit in
 * its archive (logs/ai-visits). `u` is the first 8 hex characters of the SHA-1 of the request's User-Agent, so a
 * render can be told apart from another one of the same story at the same moment without writing the whole agent
 * again; `r` marks Next's in-app navigation requests, which nginx never keeps ($page_cache_skip). A missing story
 * count (the API couldn't say) is `"o":null`: the page then shows the report's own outlets.
 */
export const RECEIPT_MARK = 'WPCOUNT'

/** The request headers that keep a page out of nginx's cache ($page_cache_skip): Next's in-app navigation */
export const NAVIGATION_HEADERS = ['rsc', 'next-router-prefetch', 'next-router-state-tree', 'next-router-segment-prefetch']

/** A short key for a User-Agent: the first 8 hex characters of its SHA-1 (UTF-8), as scripts/readers.py works it out */
export function uaKey(userAgent: string | null | undefined): string {
  return createHash('sha1').update(userAgent ?? '', 'utf8').digest('hex').slice(0, 8)
}

/** Whether a request is one of Next's in-app navigations, from a header getter (Headers.get) */
export function isNavigation(header: (name: string) => string | null | undefined): boolean {
  return NAVIGATION_HEADERS.some(name => !!header(name))
}

export interface RenderReceipt {
  /** The story page's id, as in its address */
  id: string
  /** The count the page shows (null: the API couldn't say) */
  counts: StoryOutletCounts | null
  /** Whether the page says verified (the fact line's rule) */
  verified: boolean
  userAgent: string | null | undefined
  /** The wp_lang cookie, part of nginx's key for a kept page */
  lang: string | null | undefined
  /** One of Next's in-app navigations (never kept by nginx) */
  navigation: boolean
  /** Milliseconds since 1970 (now when left out) */
  now?: number
}

/** The line a render writes */
export function receiptLine(r: RenderReceipt): string {
  const c = r.counts
  const fields: Record<string, string | number | null> = { t: r.now ?? Date.now(), id: r.id }
  if (c?.storyId) fields.s = c.storyId
  fields.o = c ? c.outlets : null
  if (c && typeof c.countries === 'number') fields.c = c.countries
  if (c) fields.oa = c.outletsAll
  fields.v = r.verified ? 1 : 0
  if (c?.citation?.asOf) fields.a = c.citation.asOf
  fields.u = uaKey(r.userAgent)
  if (r.lang) fields.l = r.lang
  if (r.navigation) fields.r = 1
  return `${RECEIPT_MARK} ${JSON.stringify(fields)}`
}

/** Writes the render's line to the web app's output; never breaks the page */
export function logRenderReceipt(r: RenderReceipt, write: (line: string) => void = line => console.log(line)): void {
  try {
    write(receiptLine(r))
  } catch {
    // a receipt is never worth a failed page
  }
}
