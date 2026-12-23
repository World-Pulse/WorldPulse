import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

// The outlet page as the server sends it (Dec 17, 2026; Devon's item 4): what a crawler reads without running it
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND') } }))

const BBC = {
  success: true,
  data: {
    site: 'bbc.co.uk', days: 14, outlet: { site: 'bbc.co.uk', name: 'BBC', country: 'GB', kind: 'international', stateMedia: false },
    total: 1265, verified: 581,
    topics: [{ topic: 'geopolitics', reports: 402 }, { topic: 'sports', reports: 353 }, { topic: 'conflict', reports: 97 }],
    places: [{ country: 'GB', reports: 321 }, { country: 'US', reports: 98 }],
    reports: [{ id: '035cdc56-0a70-49c7-984d-7c6299b94e24', title: 'Two catchy songs, one familiar tune and a $10m dispute', status: 'verified', topic: 'other', country: null, at: new Date(Date.now() - 3_600_000).toISOString() }],
  },
}

function answering(body: unknown, status = 200) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })))
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

describe('/outlets/<website>', () => {
  it('sends the outlet, its counts, topics, places, newest reports and data link in the page itself', async () => {
    answering(BBC)
    const { default: OutletPage, generateMetadata } = await import('@/app/outlets/[site]/page')
    const html = renderToStaticMarkup(await OutletPage({ params: Promise.resolve({ site: 'www.BBC.co.uk' }) })).replace(/<!-- -->/g, '')
    expect(html).toContain('<h1')
    expect(html).toContain('BBC (bbc.co.uk) is an international outlet from the United Kingdom.')
    expect(html).toContain('46% turned verified')
    expect(html).toContain('Politics')
    expect(html).toContain('href="/countries/GB"')
    expect(html).toContain('href="/signals/035cdc56-0a70-49c7-984d-7c6299b94e24"')
    expect(html).toContain('NewsMediaOrganization')
    expect(html).toContain('https://api.world-pulse.io/api/v1/public/outlet-reports?site=bbc.co.uk&amp;days=14')
    const meta = await generateMetadata({ params: Promise.resolve({ site: 'bbc.co.uk' }) })
    expect(meta.alternates?.canonical).toBe('/outlets/bbc.co.uk')
    expect(meta.robots).toBeUndefined()
  })

  it('has no page for a website the directory does not know', async () => {
    answering({ success: true, data: { ...BBC.data, outlet: null } })
    const { default: OutletPage } = await import('@/app/outlets/[site]/page')
    await expect(OutletPage({ params: Promise.resolve({ site: 'unknown.example' }) })).rejects.toThrow('NOT_FOUND')
  })

  it('says the API is down rather than that the outlet is missing', async () => {
    answering({ code: 'SERVICE_UNAVAILABLE' }, 500)
    const { default: OutletPage } = await import('@/app/outlets/[site]/page')
    await expect(OutletPage({ params: Promise.resolve({ site: 'bbc.co.uk' }) })).rejects.toThrow('did not answer')
  })
})
