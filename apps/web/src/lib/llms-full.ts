import { SITE_URL } from '@/lib/page-metadata'
import { LLMS_TEXT } from '@/lib/llms-text'

/**
 * world-pulse.io/llms-full.txt (Dec 7, 2026): llms.txt's guide, then the latest verified stories, newest first, each
 * with its time and its page on world-pulse.io. AI crawlers ask for /llms-full.txt next to
 * /llms.txt (the convention's "everything in one file"), and it answered 404: on Dec 7 Epochal's crawler, which
 * read 19,000 to 26,000 pages a day from Nov 4 to 17, asked only for files like these and read no story (Devon:
 * "I want to get them back and addicted to the data again"). The stories are the news sitemap's: GET
 * /api/v1/stories/sitemap (kept by the API for 30 minutes) lists them by their latest report, and the first 1,000
 * published in the last 48 hours are taken, as app/news-sitemap.xml/route.ts takes them, so the two list the same ones.
 */
export interface FullStory { id?: string; title?: string; publishedAt?: string }

/** The news sitemap's window and its most stories (app/news-sitemap.xml/route.ts) */
export const FULL_WINDOW_MS = 48 * 3_600_000
export const FULL_MAX_STORIES = 1_000

const STORY_ID = /^[0-9a-f-]{36}$/i

/** A title on one line, safe inside a Markdown link's text */
function oneLine(title: string): string {
  return title.replace(/\s+/g, ' ').replace(/\[/g, '(').replace(/\]/g, ')').trim()
}

/** "2026-12-07 16:05 UTC" */
function utcMinute(at: Date): string {
  return `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/** The whole file: the guide, then the news sitemap's stories (as `now` sees them), newest first */
export function llmsFullText(stories: FullStory[], now: number = Date.now()): string {
  const since = now - FULL_WINDOW_MS
  const rows: Array<{ at: Date; line: string }> = []
  const seen = new Set<string>()
  for (const s of stories) {
    if (rows.length >= FULL_MAX_STORIES) break
    const title = typeof s.title === 'string' ? oneLine(s.title) : ''
    const at = new Date(s.publishedAt ?? '')
    if (typeof s.id !== 'string' || !STORY_ID.test(s.id) || seen.has(s.id) || !title) continue
    if (Number.isNaN(at.getTime()) || at.getTime() < since || at.getTime() > now + 3_600_000) continue
    seen.add(s.id)
    rows.push({ at, line: `- ${utcMinute(at)}: [${title}](${SITE_URL}/signals/${s.id})` })
  }
  rows.sort((a, b) => b.at.getTime() - a.at.getTime())
  const list = rows.map(r => r.line)
  const head = `## The latest verified stories\n\n`
    + `Up to ${FULL_MAX_STORIES.toLocaleString('en-US')} from the last 48 hours, newest first, as of ${utcMinute(new Date(now))}. `
    + `Each story's page names every outlet that reported it, with links to their reports. The same stories are in `
    + `${SITE_URL}/news-sitemap.xml; the newest reports are also in the Atom feed (${SITE_URL}/feed.xml).\n\n`
  const body = list.length > 0
    ? `${list.join('\n')}\n`
    : `The list is being refreshed; the newest verified stories are at ${SITE_URL}/ and in ${SITE_URL}/feed.xml.\n`
  return `${LLMS_TEXT.trimEnd()}\n\n${head}${body}`
}

/** The stories for the file, from the API (the news sitemap's source); none when it can't answer */
export async function fullStories(apiUrl: string): Promise<FullStory[]> {
  try {
    const res = await fetch(`${apiUrl}/api/v1/stories/sitemap`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return []
    const json = await res.json() as { data?: { stories?: FullStory[] } }
    return Array.isArray(json.data?.stories) ? json.data.stories : []
  } catch {
    return []
  }
}
