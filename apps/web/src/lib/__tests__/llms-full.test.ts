/**
 * /llms-full.txt (Dec 7, 2026): llms.txt's guide, then every verified story of the last 48 hours, newest first.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { SITE_URL } from '@/lib/page-metadata'
import { LLMS_TEXT } from '@/lib/llms-text'
import { FULL_MAX_STORIES, fullStories, llmsFullText } from '@/lib/llms-full'

const NOW = Date.parse('2026-12-07T16:30:00Z')
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3_600_000).toISOString()
/** The story lines (the guide itself names /signals/<id> when it says how to cite) */
const storyLines = (text: string) => text.match(/^- \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC: \[/gm) ?? []

describe('llms-full.txt', () => {
  it('starts with the llms.txt guide, then lists the stories newest first with their times and pages', () => {
    const text = llmsFullText([
      { id: id(1), title: 'Older story', publishedAt: at(5) },
      { id: id(2), title: 'Newest story', publishedAt: at(0.25) },
    ], NOW)
    expect(text.startsWith(LLMS_TEXT.trimEnd())).toBe(true)
    expect(text).toContain('## The latest verified stories')
    expect(text).toContain('Up to 1,000 from the last 48 hours, newest first, as of 2026-12-07 16:30 UTC.')
    const newest = text.indexOf(`- 2026-12-07 16:15 UTC: [Newest story](${SITE_URL}/signals/${id(2)})`)
    const older = text.indexOf(`- 2026-12-07 11:30 UTC: [Older story](${SITE_URL}/signals/${id(1)})`)
    expect(newest).toBeGreaterThan(0)
    expect(older).toBeGreaterThan(newest)
  })

  it('leaves out stories older than 48 hours, without a usable id, title or time, and repeats', () => {
    const text = llmsFullText([
      { id: id(1), title: 'Kept', publishedAt: at(47) },
      { id: id(2), title: 'Too old', publishedAt: at(49) },
      { id: 'not-an-id', title: 'Bad id', publishedAt: at(1) },
      { id: id(3), title: '   ', publishedAt: at(1) },
      { id: id(4), title: 'No time' },
      { id: id(5), title: 'From the future', publishedAt: at(-3) },
      { id: id(1), title: 'Kept', publishedAt: at(47) },
    ], NOW)
    expect(storyLines(text)).toHaveLength(1)
    for (const gone of ['Too old', 'Bad id', 'No time', 'From the future']) expect(text).not.toContain(gone)
  })

  it('keeps each title on one line and safe inside the link', () => {
    const text = llmsFullText([{ id: id(1), title: 'Talks [live]\n  resume\tin Doha', publishedAt: at(1) }], NOW)
    expect(text).toContain(`[Talks (live) resume in Doha](${SITE_URL}/signals/${id(1)})`)
  })

  it('lists the news sitemap\'s stories: the first 1,000 of the last 48 hours in the API\'s order, shown newest first', () => {
    // The API lists stories by their latest report, so the 1,001st can have the newest headline time
    const many = Array.from({ length: FULL_MAX_STORIES + 1 }, (_, i) => ({ id: id(i + 1), title: `Story ${i + 1}`, publishedAt: at(1 + i / 100) }))
    many.push({ id: id(5000), title: 'Old but busy', publishedAt: at(60) })
    many[FULL_MAX_STORIES] = { id: id(FULL_MAX_STORIES + 1), title: 'Past the first 1,000', publishedAt: at(0.1) }
    const text = llmsFullText(many, NOW)
    expect(storyLines(text)).toHaveLength(FULL_MAX_STORIES)
    expect(text).not.toContain('Past the first 1,000')
    const times = [...text.matchAll(/^- (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC: \[/gm)].map(m => m[1])
    expect([...times].sort().reverse()).toEqual(times)
  })

  it('still answers with the guide and where to find the stories when there are none', () => {
    const text = llmsFullText([], NOW)
    expect(text.startsWith(LLMS_TEXT.trimEnd())).toBe(true)
    expect(text).toContain(`${SITE_URL}/feed.xml`)
    expect(storyLines(text)).toHaveLength(0)
  })

  it('llms.txt names the full file and the feed at the site\'s address', () => {
    expect(LLMS_TEXT).toContain(`${SITE_URL}/llms-full.txt`)
    expect(LLMS_TEXT).toContain(`${SITE_URL}/feed.xml`)
  })
})

describe('the stories for llms-full.txt', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('come from the news sitemap\'s source', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ data: { stories: [{ id: id(1), title: 'A', publishedAt: at(1) }] } })))
    vi.stubGlobal('fetch', fetchMock)
    expect(await fullStories('http://api.test')).toEqual([{ id: id(1), title: 'A', publishedAt: at(1) }])
    expect(fetchMock.mock.calls[0][0]).toBe('http://api.test/api/v1/stories/sitemap')
  })

  it('are none when the API answers with an error or not at all', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 503 })))
    expect(await fullStories('http://api.test')).toEqual([])
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down') }))
    expect(await fullStories('http://api.test')).toEqual([])
  })
})
