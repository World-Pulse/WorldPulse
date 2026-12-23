import { describe, it, expect } from 'vitest'
import { busyOutletsOf, kindLabel, outletJsonUrl, outletPageData, outletSiteOf, shareOf, topicLabel } from '@/lib/outlet-page'

// The outlet pages, /outlets/<website> (Dec 17, 2026; Devon's item 4)
describe('outlet page helpers', () => {
  it('reads a website from the page address, and refuses what is not one', () => {
    expect(outletSiteOf('bbc.co.uk')).toBe('bbc.co.uk')
    expect(outletSiteOf('WWW.Lemonde.FR')).toBe('lemonde.fr')
    expect(outletSiteOf('www.aljazeera.com%20')).toBe('aljazeera.com')
    for (const bad of ['localhost', 'bbc..co.uk', '-bbc.com', 'bbc.com/world', '<script>.com', '', 'a'.repeat(98) + '.com']) {
      expect(outletSiteOf(bad), bad).toBeNull()
    }
  })

  it('links the same data at the public API, and labels topics and kinds as the site does', () => {
    expect(outletJsonUrl('bbc.co.uk')).toBe('https://api.world-pulse.io/api/v1/public/outlet-reports?site=bbc.co.uk&days=14')
    expect(topicLabel('geopolitics')).toBe('Politics')
    expect(topicLabel('conflict')).toBe('Conflict')
    expect(topicLabel(null)).toBe('Other')
    expect(kindLabel('agency')).toBe('News agency')
    expect(kindLabel('made-up')).toBeNull()
    expect(shareOf(581, 1265)).toBe(46)
    expect(shareOf(3, 0)).toBe(0)
  })

  it('makes a page only for an outlet in the directory', () => {
    const body = {
      success: true,
      data: {
        site: 'bbc.co.uk', days: 14, outlet: { site: 'bbc.co.uk', name: 'BBC', country: 'GB', kind: 'international', stateMedia: false },
        total: 1265, verified: 581, topics: [{ topic: 'geopolitics', reports: 402 }], places: [{ country: 'GB', reports: 321 }, { country: 'zz1', reports: 2 }],
        reports: [{ id: '035cdc56-0a70-49c7-984d-7c6299b94e24', title: 'Two catchy songs', status: 'pending', topic: 'other', country: null, at: '2026-12-17T02:08:40.070Z' }, { title: 'no id' }],
      },
    }
    const d = outletPageData(body)!
    expect(d.outlet.name).toBe('BBC')
    expect(d.places).toEqual([{ country: 'GB', reports: 321 }])
    expect(d.reports).toHaveLength(1)
    expect(outletPageData({ success: true, data: { ...body.data, outlet: null } })).toBeNull()
    expect(outletPageData(null)).toBeNull()
  })

  it('lists only the busiest outlets the directory knows, for the outlets index', () => {
    const list = busyOutletsOf({ data: { outlets: [
      { site: 'cnn.com', name: 'CNN', country: 'US', kind: 'national', stateMedia: false, reports: 900, verified: 300 },
      { site: 'unknown.example', name: null, reports: 50 },
      { site: 'not a site', name: 'Bad', reports: 5 },
    ] } })
    expect(list.map(o => o.site)).toEqual(['cnn.com'])
    expect(list[0]).toMatchObject({ name: 'CNN', reports: 900, verified: 300 })
  })
})

describe('sitemap.xml lists the outlet pages', () => {
  it('adds /outlets and the busiest outlets the directory knows', async () => {
    const { vi } = await import('vitest')
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('/api/v1/public/busiest-outlets')) {
        return new Response(JSON.stringify({ data: { outlets: [{ site: 'cnn.com', name: 'CNN', country: 'US', kind: 'national', reports: 900, verified: 300 }, { site: 'x.example', name: null }] } }))
      }
      return new Response('{}', { status: 404 })
    }))
    const { default: sitemap } = await import('@/app/sitemap')
    const pages = await sitemap()
    const urls = pages.map(p => p.url)
    expect(urls).toContain('https://world-pulse.io/outlets')
    expect(urls).toContain('https://world-pulse.io/outlets/cnn.com')
    expect(urls.some(u => u.includes('x.example'))).toBe(false)
    vi.unstubAllGlobals()
  })
})

describe('fetchOutletPage', () => {
  it('waits for an older API (no directory entry in the answer) instead of a 404, and 404s a website outside the directory', async () => {
    const { vi } = await import('vitest')
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const u = String(url)
      const body = u.includes('site=old.example')
        ? { data: { site: 'old.example', days: 14, total: 3, verified: 1, topics: [], places: [], reports: [] } }
        : u.includes('site=none.example')
          ? { data: { site: 'none.example', days: 14, outlet: null, total: 0, verified: 0, topics: [], places: [], reports: [] } }
          : { data: { site: 'cnn.com', days: 14, outlet: { site: 'cnn.com', name: 'CNN', country: 'US', kind: 'national', stateMedia: false }, total: 5, verified: 2, topics: [], places: [], reports: [] } }
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
    }))
    const { fetchOutletPage } = await import('@/lib/outlet-page')
    expect(await fetchOutletPage('old.example')).toBe('unavailable')
    expect(await fetchOutletPage('none.example')).toBe('missing')
    expect(await fetchOutletPage('cnn.com')).toMatchObject({ site: 'cnn.com', outlet: { name: 'CNN' }, total: 5 })
    vi.unstubAllGlobals()
  })
})
