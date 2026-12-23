/**
 * The 404 page (Nov 29, 2026; Devon: "fix the 404 tab title, let's make it more than just a basic page"): its own tab
 * title, "Signal lost", the address that isn't a page and the closest one that is, a search box and the main places.
 */
import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const nav = vi.hoisted(() => ({ path: '/about-us' }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.path, notFound: () => { throw new Error('NEXT_NOT_FOUND') } }))
vi.mock('@/lib/profile-exists', () => ({ profileStatus: async (h: string) => (h === 'devon' ? 'exists' : h === 'down' ? 'unknown' : 'missing') }))

const { default: NotFound, metadata, NOT_FOUND_PLACES } = await import('@/app/not-found')
const { generateMetadata: handleMetadata } = await import('@/app/[handle]/layout')
const { editDistance, searchWordsFrom, suggestPage, KNOWN_PAGES, NOT_FOUND_TITLE } = await import('@/lib/not-found-suggestion')

describe('a one-part address with no account behind it (/about-us, a typo)', () => {
  it('says "Page not found" in the tab too, not the home page’s title', async () => {
    expect(await handleMetadata({ params: Promise.resolve({ handle: 'about-us' }) })).toEqual({ title: NOT_FOUND_TITLE })
    // a real profile, and an API that can't say, keep the site's own title
    expect(await handleMetadata({ params: Promise.resolve({ handle: 'devon' }) })).toEqual({})
    expect(await handleMetadata({ params: Promise.resolve({ handle: 'down' }) })).toEqual({})
  })
})

describe('the 404 page', () => {
  it('has a tab title of its own, not the home page’s', () => {
    expect(metadata.title).toBe('Page not found — WorldPulse')
    expect(String(metadata.description)).toMatch(/no page at this address/)
  })

  it('says the signal is lost, shows the address and the page it was probably after', () => {
    // (/about itself is a page since Dec 7, 2026)
    nav.path = '/about-us'
    const html = renderToStaticMarkup(<NotFound />)
    expect(html).toContain('<h1')
    expect(html).toContain('Signal lost')
    expect(html).toContain('/about-us</code>')
    expect(html).toContain('Did you mean')
    expect(html).toContain('href="/about"')
    expect(html).toContain('Back to WorldPulse')
    // the line that goes flat, still for readers who turn motion off
    expect(html).toContain('class="nf-line"')
    expect(html).toContain('prefers-reduced-motion')
  })

  it('searches the site from the page, starting with the address’s words', () => {
    nav.path = '/sudan-ceasefire'
    const html = renderToStaticMarkup(<NotFound />)
    const form = html.slice(html.indexOf('<form'), html.indexOf('>', html.indexOf('<form')) + 1)
    for (const attr of ['role="search"', 'action="/search"', 'method="get"']) expect(form).toContain(attr)
    expect(html).toContain('name="q"')
    expect(html).toContain('value="sudan ceasefire"')
  })

  it('offers the main places, each a page of the site', () => {
    nav.path = '/xqzvw'
    const html = renderToStaticMarkup(<NotFound />)
    expect(html).not.toContain('Did you mean')
    for (const p of NOT_FOUND_PLACES) expect(html).toContain(`href="${p.href}"`)
  })

  it('cuts a very long address', () => {
    nav.path = `/${'a'.repeat(300)}`
    const html = renderToStaticMarkup(<NotFound />)
    expect(html).toContain('…</code>')
    expect(html).not.toContain('a'.repeat(100))
  })
})

describe('the closest real page', () => {
  it('knows the addresses people guess', () => {
    // (the About page since Dec 7, 2026: /About, /about-us and /about/team lead there)
    expect(suggestPage('/About')?.path).toBe('/about')
    expect(suggestPage('/about-us')?.path).toBe('/about')
    expect(suggestPage('/about/team')?.path).toBe('/about')
    expect(suggestPage('/contact')?.path).toBe('/help')
    expect(suggestPage('/login')?.path).toBe('/auth/login')
    expect(suggestPage('/signup')?.path).toBe('/auth/register')
    expect(suggestPage('/API')?.path).toBe('/developers')
  })

  it('turns a singular into the site’s plural, keeping the rest as typed', () => {
    expect(suggestPage('/country/US')).toEqual({ path: '/countries/US', name: '/countries/US' })
    expect(suggestPage('/signal/abc-123')?.path).toBe('/signals/abc-123')
    expect(suggestPage('/country')?.path).toBe('/countries')
    expect(suggestPage('/signal')?.path).toBe('/')
  })

  it('leads a page that isn’t there to its section, and a capital letter to the page', () => {
    expect(suggestPage('/countries/XX')?.path).toBe('/countries')
    expect(suggestPage('/signals/gone')?.path).toBe('/')
    expect(suggestPage('/Map')?.path).toBe('/map')
  })

  it('fixes a typo of a page’s name, but not a word that is merely short', () => {
    expect(suggestPage('/pricng')?.path).toBe('/pricing')
    expect(suggestPage('/undereported')?.path).toBe('/under-reported')
    expect(suggestPage('/mapp')?.path).toBe('/map')
    expect(suggestPage('/cat')).toBeNull()
    expect(suggestPage('/wp-admin')).toBeNull()
    expect(suggestPage('/')).toBeNull()
    expect(suggestPage(null)).toBeNull()
  })

  it('only ever suggests the site’s own pages', () => {
    for (const p of KNOWN_PAGES) expect(p.path).toMatch(/^\/[a-z-]+$/)
    expect(suggestPage('/country//evil.example')?.path.startsWith('/countries/')).toBe(true)
    expect(suggestPage('/%E0%A4%A')).toBeNull()
  })

  it('counts letters to change', () => {
    expect(editDistance('pricng', 'pricing')).toBe(1)
    expect(editDistance('undereported', 'under-reported')).toBe(2)
    expect(editDistance('', 'map')).toBe(3)
  })

  it('takes search words only from addresses that read like words', () => {
    expect(searchWordsFrom('/sudan-war')).toBe('sudan war')
    expect(searchWordsFrom('/signals/0f3a9c1e-77aa')).toBe('')
    expect(searchWordsFrom('/x')).toBe('')
    expect(searchWordsFrom('/countries/US')).toBe('')
  })
})
