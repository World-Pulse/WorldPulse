/**
 * Search engines and share previews (plan G2, Oct 11, 2026): every page said
 * it was the home page, robots.txt and sitemap.xml didn't exist, and story
 * links had no picture.
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { pageMetadata, newsArticleJsonLd, jsonLdText, metaDescription, SITE_IMAGE } from '../page-metadata'
import { robotsText } from '../robots-text'
import { GET } from '../../app/robots.txt/route'
import sitemap from '../../app/sitemap'

describe('pageMetadata', () => {
  it('gives a page its own address, title and picture', () => {
    const m = pageMetadata({ path: '/map', title: 'Live World Map', description: 'Every verified event.' })
    expect(m.title).toBe('Live World Map — WorldPulse')
    expect(m.alternates).toEqual({ canonical: '/map' })
    expect(m.openGraph).toMatchObject({ url: '/map', siteName: 'WorldPulse', images: [SITE_IMAGE] })
    expect(m.twitter).toMatchObject({ card: 'summary_large_image', images: ['/og-image.png'] })
  })

  it("names no picture for a page with its own picture files, so they're the ones announced", () => {
    const m = pageMetadata({ path: '/week', title: 'WorldPulse Week', description: 'The week.', image: null })
    expect(m.openGraph).not.toHaveProperty('images')
    expect(m.twitter).not.toHaveProperty('images')
    expect(m.openGraph).toMatchObject({ url: '/week', siteName: 'WorldPulse' })
  })
})

describe('newsArticleJsonLd', () => {
  it('describes a story for search engines', () => {
    const ld = newsArticleJsonLd({
      id: 'abc', title: 'Twelve killed in attack on Riyadh airport', description: 'Saudi officials said…',
      published: '2026-10-10T20:00:00Z', modified: '2026-10-11T08:00:00Z', place: 'Riyadh, Saudi Arabia',
    })
    expect(ld).toMatchObject({
      '@type': 'NewsArticle',
      url: 'https://world-pulse.io/signals/abc',
      datePublished: '2026-10-10T20:00:00Z',
      dateModified: '2026-10-11T08:00:00Z',
      contentLocation: { '@type': 'Place', name: 'Riyadh, Saudi Arabia' },
      publisher: { '@type': 'Organization', name: 'WorldPulse' },
    })
  })

  it('keeps headlines within 110 characters', () => {
    const ld = newsArticleJsonLd({ id: 'x', title: 'a'.repeat(140), description: 'd' })
    expect(String(ld.headline)).toHaveLength(110)
  })

  // Dec 11, 2026 (Devon, 12:17 PM: "Ok to proceed"): the WorldPulse Count as WorldPulse's own data, with its time
  describe('its WorldPulse Count', () => {
    const citation = {
      text: 'WorldPulse Count: 81 outlets in 36 countries (verified), as of Dec 8, 2026, 03:13 UTC. Source: WorldPulse, https://world-pulse.io/signals/abc',
      url: 'https://world-pulse.io/signals/abc',
      asOf: '2026-12-08T03:13:00.000Z',
      history: 'https://api.world-pulse.io/api/v1/stories/s1/count-history',
    }

    it('gives the count with when it was counted, how, its history and the line to cite it by', () => {
      const ld = newsArticleJsonLd({ id: 'abc', title: 'Strike on Kharkiv', description: 'd', count: { storyId: 's1', outlets: 81, countries: 36, citation } })
      expect(ld).toMatchObject({
        '@type': 'NewsArticle',
        identifier: { '@type': 'PropertyValue', propertyID: 'WorldPulse story id', value: 's1' },
        creditText: citation.text,
        isBasedOn: {
          '@type': 'Dataset',
          '@id': 'https://world-pulse.io/signals/abc#worldpulse-count',
          name: 'WorldPulse Count: Strike on Kharkiv',
          url: 'https://world-pulse.io/signals/abc',
          creator: { '@type': 'Organization', name: 'WorldPulse' },
          dateModified: '2026-12-08T03:13:00.000Z',
          measurementTechnique: 'https://world-pulse.io/how-we-count#worldpulse-count',
          variableMeasured: [
            { '@type': 'PropertyValue', name: 'WorldPulse Count', value: 81, unitText: 'outlets' },
            { '@type': 'PropertyValue', value: 36, unitText: 'countries' },
          ],
          distribution: { '@type': 'DataDownload', contentUrl: citation.history, encodingFormat: 'application/json' },
          isAccessibleForFree: true,
          creditText: citation.text,
        },
      })
      // asked for, not demanded: "credit required" waits for the terms
      const description = String((ld.isBasedOn as { description: string }).description)
      expect(description).toContain(`please cite it with its time: ${citation.text}`)
      expect(JSON.stringify(ld)).not.toMatch(/required|must/i)
      // the outlets' articles stay its citations
      expect(newsArticleJsonLd({ id: 'abc', title: 't', description: 'd', citations: [{ url: 'https://bbc.co.uk/x', outlet: 'bbc.co.uk' }], count: { outlets: 81, citation } }).citation).toEqual([
        { '@type': 'NewsArticle', url: 'https://bbc.co.uk/x', publisher: { '@type': 'Organization', name: 'bbc.co.uk' } },
      ])
    })

    it('leaves out the countries under two, and the history and id it was not given', () => {
      const ld = newsArticleJsonLd({ id: 'abc', title: 't', description: 'd', count: { outlets: 1, countries: 1, citation: { ...citation, history: null } } })
      const data = ld.isBasedOn as Record<string, unknown>
      expect(data.variableMeasured).toHaveLength(1)
      expect(data).not.toHaveProperty('distribution')
      expect(ld).not.toHaveProperty('identifier')
    })

    it('says nothing of a count without its time or line to cite', () => {
      for (const count of [
        null,
        { outlets: 0, citation },
        { outlets: 81, citation: { ...citation, asOf: 'soon' } },
        { outlets: 81, citation: { ...citation, text: '81 outlets' } },
      ]) {
        const ld = newsArticleJsonLd({ id: 'abc', title: 't', description: 'd', count })
        expect(ld).not.toHaveProperty('isBasedOn')
        expect(ld).not.toHaveProperty('creditText')
      }
    })
  })

  it("can't close the script tag it is written into", () => {
    const text = jsonLdText({ headline: 'Bad </script><script>alert(1)</script>' })
    expect(text).not.toContain('<')
    expect(JSON.parse(text).headline).toBe('Bad </script><script>alert(1)</script>')
  })
})

describe('robots.txt', () => {
  /** The lines of the group for one user agent (the lines after its User-Agent line, up to a blank line) */
  const group = (text: string, agent: string): string[] => {
    const lines = text.split('\n')
    const start = lines.findIndex(l => l === `User-Agent: ${agent}`)
    if (start < 0) return []
    const end = lines.findIndex((l, i) => i > start && l === '')
    return lines.slice(start + 1, end < 0 ? undefined : end)
  }

  it('points to the sitemap and keeps account pages out, but not /developers', () => {
    const text = robotsText()
    expect(text).toContain('Sitemap: https://world-pulse.io/sitemap.xml\nSitemap: https://world-pulse.io/news-sitemap.xml\n')
    const disallow = group(text, '*').filter(l => l.startsWith('Disallow: ')).map(l => l.slice('Disallow: '.length))
    expect(disallow).toEqual(expect.arrayContaining(['/api/', '/admin', '/settings', '/auth/']))
    // robots.txt rules are prefixes ("$" ends one)
    const blocked = (path: string) => disallow.some(d => d.endsWith('$') ? path === d.slice(0, -1) : path.startsWith(d))
    expect(blocked('/developers')).toBe(false)
    expect(blocked('/developer')).toBe(true)
    expect(blocked('/signals/abc')).toBe(false)
    expect(blocked('/map')).toBe(false)
    expect(group(text, 'AionBot')).toEqual(['Disallow: /'])
  })

  it('says yes to search and AI training under User-Agent: *, and leaves AI answers unset (Dec 10, 2026)', () => {
    const star = group(robotsText(), '*')
    expect(star[0]).toBe('Content-Signal: search=yes, ai-train=yes')
    expect(star[1]).toBe('Allow: /')
    expect(robotsText()).not.toContain('ai-input')
    expect(robotsText().match(/Content-Signal/g)).toHaveLength(1)
  })

  it('says yes to AI training in the AI preferences format too: a group of its own, after the * group (Dec 10, 2026)', () => {
    const text = robotsText()
    expect(group(text, '__usage_ai-training')).toEqual(['Allow: /'])
    expect(group(text, '*')).not.toContain('User-Agent: __usage_ai-training')
    expect(text.match(/__usage_ai-training/g)).toHaveLength(1)
    expect(text.indexOf('User-Agent: __usage_ai-training')).toBeGreaterThan(text.indexOf('User-Agent: AionBot'))
  })

  it('is the file that was live on Dec 10, 2026, line for line, with only the Content-Signal line and the training group added', () => {
    const live = [
      'User-Agent: *', 'Allow: /',
      'Disallow: /api/', 'Disallow: /admin', 'Disallow: /settings', 'Disallow: /auth/', 'Disallow: /onboarding',
      'Disallow: /embed', 'Disallow: /developer$', 'Disallow: /developer/', 'Disallow: /alerts', 'Disallow: /search',
      '', 'User-Agent: AionBot', 'Disallow: /',
      '', 'Host: https://world-pulse.io',
      'Sitemap: https://world-pulse.io/sitemap.xml', 'Sitemap: https://world-pulse.io/news-sitemap.xml', '',
    ]
    const now = robotsText('https://world-pulse.io').replace('User-Agent: __usage_ai-training\nAllow: /\n\n', '').split('\n')
    expect(now.filter(l => !l.startsWith('Content-Signal: '))).toEqual(live)
  })

  it('is served as plain text with the headers robots.ts sent', async () => {
    const res = GET()
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate')
    expect(await res.text()).toBe(robotsText())
  })
})

describe('sitemap.xml', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('lists the main pages, and from Dec 16, 2026 no story page (news-sitemap.xml has them; claude/google-crawl.md)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      success: true, data: { stories: [{ id: 's1', updatedAt: '2026-10-11T18:00:00.000Z' }] },
    }))))
    const entries = await sitemap()
    expect(entries[0]!.url).toBe('https://world-pulse.io')
    expect(entries.map(e => e.url)).toEqual(expect.arrayContaining(['https://world-pulse.io/map', 'https://world-pulse.io/briefing']))
    expect(entries.some(e => e.url.includes('/signals/'))).toBe(false)
  })

  it('lists a page per entity the knowledge graph names often (Oct 13, 2026)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
      url.includes('/knowledge-graph/sitemap')
        ? { success: true, data: { entities: [{ id: 'a84d671cb97c1d91', name: 'Houthis', lastReport: '2026-10-12T20:00:00.000Z', reports: 216 }] } }
        : { success: true, data: { stories: [] } },
    ))))
    const entries = await sitemap()
    expect(entries.at(-1)).toMatchObject({ url: 'https://world-pulse.io/entities/houthis-a84d671cb97c1d91', lastModified: new Date('2026-10-12T20:00:00.000Z') })
  })

  it('lists the index and topic pages that have their own titles (H-0023, Oct 20, 2026)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { stories: [] } }))))
    const urls = (await sitemap()).map(e => e.url)
    // the camera wall is back since Oct 21, 2026 (M45)
    for (const path of ['/countries', '/maritime', '/sources', '/explore', '/cyber-threats', '/internet-outages', '/cameras']) {
      expect(urls).toContain(`https://world-pulse.io${path}`)
    }
    // pages that don't load yet stay out
    for (const path of ['/sanctions', '/audio-claims', '/video-claims', '/patents']) {
      expect(urls).not.toContain(`https://world-pulse.io${path}`)
    }
  })

  it('lists "WorldPulse Week": the week under way and the four finished weeks (G11, Oct 20, 2026)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { stories: [] } }))))
    const weeks = (await sitemap()).filter(e => e.url.includes('/week'))
    expect(weeks[0]!.url).toBe('https://world-pulse.io/week')
    const finished = weeks.slice(1)
    expect(finished).toHaveLength(4)
    for (const w of finished) {
      expect(w.url).toMatch(/\/week\/\d{4}-W\d{2}$/)
      expect((w.lastModified as Date).getTime()).toBeLessThanOrEqual(Date.now())
    }
  })

  it('still lists the main pages when the API is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED') }))
    const entries = await sitemap()
    expect(entries.length).toBeGreaterThan(3)
    expect(entries.every(e => !e.url.includes('/signals/'))).toBe(true)
  })
})

describe('metaDescription', () => {
  it('cuts long summaries at a word, about where search results stop', () => {
    const long = 'At least 139 migrants, including at least 15 children, have died and around 84 are missing after a boat carrying more than 300 people capsized while sailing from Djibouti to Yemen, the United Nations said on Sunday.'
    const d = metaDescription(long)
    expect(d.length).toBeLessThanOrEqual(200)
    expect(d.endsWith('…')).toBe(true)
    expect(long.startsWith(d.slice(0, -1))).toBe(true)
    expect(metaDescription('Short one.')).toBe('Short one.')
  })
})
