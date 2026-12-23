/**
 * sitemap.xml lists only the pages WorldPulse alone has (Dec 16, 2026; Devon, Dec 15, 9:37 PM: "Yes let's do all of
 * them"; claude/google-crawl.md): no story pages (news-sitemap.xml keeps the last 48 hours of them), the most reported
 * entity pages, and a date only on pages whose content changes daily or faster.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import sitemap, { SITEMAP_ENTITIES } from '@/app/sitemap'

const entities = Array.from({ length: 700 }, (_, i) => ({ id: `ent_${String(i).padStart(4, '0')}`, name: `Name ${i}`, lastReport: '2026-12-15T10:00:00.000Z' }))
const countries = [{ code: 'SD', name: 'Sudan', latest_signal_at: '2026-12-15T09:00:00.000Z' }, { code: 'ZZ', name: 'Unknown' }]

function answering(): string[] {
  const asked: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
    const u = String(url)
    asked.push(u)
    if (u.includes('/api/v1/knowledge-graph/sitemap')) return new Response(JSON.stringify({ data: { entities } }))
    if (u.includes('/api/v1/countries')) return new Response(JSON.stringify({ countries }))
    if (u.includes('/api/v1/stories/sitemap')) return new Response(JSON.stringify({ data: { stories: [{ id: '355236b6-919b-4712-918c-da191e988f31', updatedAt: '2026-12-15T10:00:00.000Z' }] } }))
    return new Response('{}', { status: 404 })
  }))
  return asked
}

const at = (pages: Awaited<ReturnType<typeof sitemap>>, path: string) => pages.find(p => p.url === `https://world-pulse.io${path}`)

afterEach(() => { vi.unstubAllGlobals() })

describe('sitemap.xml', () => {
  it('lists no story pages and never asks the API for them', async () => {
    const asked = answering()
    const pages = await sitemap()
    expect(pages.filter(p => p.url.includes('/signals/'))).toEqual([])
    expect(asked.some(u => u.includes('/stories/sitemap'))).toBe(false)
  })

  it('lists the most reported entities only, in the order the API sends them', async () => {
    answering()
    const pages = await sitemap()
    const listed = pages.filter(p => p.url.includes('/entities/'))
    expect(SITEMAP_ENTITIES).toBe(500)
    expect(listed).toHaveLength(SITEMAP_ENTITIES)
    expect(listed[0].url).toBe('https://world-pulse.io/entities/name-0-ent_0000')
    expect(listed.some(p => p.url.endsWith('ent_0500'))).toBe(false)
  })

  it('dates only the pages whose content changes daily or faster', async () => {
    answering()
    const pages = await sitemap()
    for (const path of ['', '/map', '/briefing', '/under-reported', '/c/conflict']) expect(at(pages, path)?.lastModified, path).toBeInstanceOf(Date)
    for (const path of ['/privacy', '/terms', '/pricing', '/about', '/how-we-count', '/developers', '/docs/api']) {
      expect(at(pages, path), path).toBeDefined()
      expect(at(pages, path)?.lastModified, path).toBeUndefined()
    }
    expect(at(pages, '/countries/SD')?.lastModified).toEqual(new Date('2026-12-15T09:00:00.000Z'))
    expect(at(pages, '/countries/ZZ')).toBeUndefined()
    const weeks = pages.filter(p => /\/(week|under-reported)\/\d{4}-W\d{2}$/.test(p.url))
    expect(weeks).toHaveLength(8)
    for (const w of weeks) expect(w.lastModified).toBeInstanceOf(Date)
  })

  it('still lists the main pages when the API is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down') }))
    const pages = await sitemap()
    for (const path of ['', '/under-reported', '/week', '/check', '/developers', '/knowledge-graph']) expect(at(pages, path), path).toBeDefined()
    expect(pages.some(p => p.url.includes('/entities/') || p.url.includes('/countries/'))).toBe(false)
  })
})
