import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { isSituationTopic, situationJsonUrl, situationPath, situationStoriesOf, standingOf, topicCountriesOf } from '@/lib/situation-page'

// The situation pages, /c/<topic>/<country> (Dec 17, 2026; Devon's item 3)
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND') } }))

const STORIES = { success: true, data: { stories: [
  { id: 's1', leadId: 'a15537c8-25a5-4085-adc3-c64dea70ab88', title: 'Wife of The Killers guitarist says she jumped from a window', place: 'Los Angeles', country: 'US', outletCount: 23, countries: 11, verifiedAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-16T00:00:00Z' },
  { id: 's2', leadId: '0c1d5ad3-5a1f-4a49-9c1b-1b0c7e4c2f10', title: 'Nigeria Winning War Against Terrorism, Banditry – Ribadu', place: 'Abuja', country: 'NG', outletCount: 10, countries: 1, verifiedAt: '2026-12-16T00:00:00Z', updatedAt: new Date(Date.now() - 7_200_000).toISOString() },
] } }
const COUNTRIES = { success: true, data: { topic: 'security', days: 7, countries: [{ country: 'IN', reports: 2400, verified: 2300 }, { country: 'US', reports: 1800, verified: 1600 }, { country: 'NG', reports: 520, verified: 470 }] } }

function answering() {
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
    const u = String(url)
    if (u.includes('/api/v1/stories?')) return new Response(JSON.stringify(STORIES), { headers: { 'content-type': 'application/json' } })
    if (u.includes('/api/v1/public/topic-countries')) return new Response(JSON.stringify(COUNTRIES), { headers: { 'content-type': 'application/json' } })
    return new Response('{}', { status: 404 })
  }))
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

describe('situation page helpers', () => {
  it('has pages for the four topics the bots over-read, and their data at the public API', () => {
    expect(['security', 'disaster', 'conflict', 'elections'].every(isSituationTopic)).toBe(true)
    expect(isSituationTopic('sports')).toBe(false)
    expect(situationPath('security', 'ng')).toBe('/c/security/NG')
    expect(situationJsonUrl('disaster', 'tr')).toBe('https://api.world-pulse.io/api/v1/stories?country=TR&category=disaster&hours=72&limit=20')
  })

  it('reads the stories and the countries, and where a country stands', () => {
    expect(situationStoriesOf(STORIES)?.map(s => s.country)).toEqual(['US', 'NG'])
    expect(situationStoriesOf({})).toBeNull()
    const countries = topicCountriesOf(COUNTRIES)
    expect(standingOf(countries, 'ng')).toEqual({ reports: 520, rank: 3, of: 3 })
    expect(standingOf(countries, 'FR')).toBeNull()
    expect(standingOf(null, 'NG')).toBeNull()
  })
})

describe('/c/<topic>/<country>', () => {
  it("lists the country's own stories with their WorldPulse Count, where it stands, and its data link", async () => {
    answering()
    const { default: SituationPage, generateMetadata } = await import('@/app/c/[slug]/[code]/page')
    const html = renderToStaticMarkup(await SituationPage({ params: Promise.resolve({ slug: 'security', code: 'ng' }) })).replace(/<!-- -->/g, '')
    expect(html).toContain('Security in Nigeria</h1>')
    expect(html).toContain('520 reports about security in Nigeria in the last 7 days, the 3rd most of any country')
    expect(html).toContain('href="/signals/0c1d5ad3-5a1f-4a49-9c1b-1b0c7e4c2f10"')
    expect(html).toContain('WorldPulse Count: 10 outlets')
    // a story set in another country is left out
    expect(html).not.toContain('Killers guitarist')
    expect(html).toContain('href="/c/disaster/NG"')
    expect(html).toContain('https://api.world-pulse.io/api/v1/stories?country=NG&amp;category=security&amp;hours=72&amp;limit=20')
    const meta = await generateMetadata({ params: Promise.resolve({ slug: 'security', code: 'NG' }) })
    expect(meta.alternates?.canonical).toBe('/c/security/NG')
    expect(meta.robots).toBeUndefined()
  })

  it('has no page for another topic or something that is not a country', async () => {
    answering()
    const { default: SituationPage } = await import('@/app/c/[slug]/[code]/page')
    await expect(SituationPage({ params: Promise.resolve({ slug: 'sports', code: 'NG' }) })).rejects.toThrow('NOT_FOUND')
    await expect(SituationPage({ params: Promise.resolve({ slug: 'security', code: 'N1' }) })).rejects.toThrow('NOT_FOUND')
  })
})
