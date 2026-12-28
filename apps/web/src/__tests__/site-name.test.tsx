/**
 * The name locked in (Dec 7, 2026, Devon: "Spell WorldPulse one way everywhere. Add a line to the About page and the
 * site's machine-readable labels saying we're world-pulse.io, not World Pulse (worldpulse.org) or WorldPulseWire"):
 * the same line on the About page, in the structured data of the About and home pages, and in llms.txt.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import AboutPage, { metadata } from '@/app/about/page'
import { NAME_LINE, organizationJsonLd } from '@/lib/site-name'
import { LLMS_TEXT } from '@/lib/llms-text'
import { MORE_LINKS } from '@/components/nav/TopNav'

/** The page's structured data, parsed */
function jsonLdOf(html: string): Record<string, any> {
  const json = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]!
  return JSON.parse(json)
}

describe('the name line', () => {
  it('names the one address and the others with a near name', () => {
    expect(NAME_LINE).toContain('WorldPulse is one word')
    expect(NAME_LINE).toContain('world-pulse.io')
    expect(NAME_LINE).toContain('World Pulse (worldpulse.org)')
    expect(NAME_LINE).toContain('WorldPulseWire')
    // Dec 28, 2026: the two AI answers cited for WorldPulse (Gemini: tryworldpulse.com; Duck.ai: worldpulse.ai)
    expect(NAME_LINE).toContain('worldpulse.ai')
    expect(NAME_LINE).toContain('tryworldpulse.com')
    expect(NAME_LINE).toMatch(/is not affiliated with any of them\.$/)
  })

  it('tells the organization apart in its structured data', () => {
    const org = organizationJsonLd('What it is.')
    expect(org).toMatchObject({ '@type': 'Organization', name: 'WorldPulse', url: 'https://world-pulse.io', disambiguatingDescription: NAME_LINE })
    expect(org.sameAs).toEqual(['https://x.com/WorldPulse_io', 'https://github.com/World-Pulse/WorldPulse'])
  })

  it('is in llms.txt, right after what WorldPulse is, with the About page among the guides', () => {
    expect(LLMS_TEXT).toContain(`\n\n${NAME_LINE}\n\n`)
    expect(LLMS_TEXT.indexOf(NAME_LINE)).toBeLessThan(LLMS_TEXT.indexOf('A story is "verified"'))
    expect(LLMS_TEXT).toContain('- [About WorldPulse](https://world-pulse.io/about)')
  })
})

describe('the About page', () => {
  const html = renderToStaticMarkup(<AboutPage />)

  it('says what WorldPulse is, its name line and how to reach it', () => {
    expect(html).toContain('<h1 class="text-2xl font-bold text-wp-text">About WorldPulse</h1>')
    expect(html).toContain('how many independent newsrooms reported each world story')
    expect(html).toContain(NAME_LINE)
    expect(html).toContain('202 countries')
    expect(html).toContain('support@world-pulse.io')
    expect(html).toContain('href="/how-we-count"')
  })

  it('is an AboutPage about the organization, with the line', () => {
    const ld = jsonLdOf(html)
    expect(ld['@type']).toBe('AboutPage')
    expect(ld.url).toBe('https://world-pulse.io/about')
    expect(ld.mainEntity).toMatchObject({ '@type': 'Organization', name: 'WorldPulse', disambiguatingDescription: NAME_LINE })
  })

  it('has its own title and address', () => {
    expect(metadata.title).toBe('About — WorldPulse')
    expect(metadata.alternates?.canonical).toBe('/about')
  })

  it('is linked from the phone menu', () => {
    expect(MORE_LINKS.map(l => l.href)).toContain('/about')
  })
})

describe('the home page', () => {
  it('gives the line in its organization and website data', () => {
    const src = readFileSync(join(__dirname, '../app/page.tsx'), 'utf8')
    expect(src).toContain("{ '@context': 'https://schema.org', ...organizationJsonLd(DESCRIPTION) }")
    expect(src).toContain('disambiguatingDescription: NAME_LINE')
  })
})

describe('one spelling', () => {
  it('no page or component writes the name another way', () => {
    // (the share pictures draw the wordmark in capitals: those are pictures, not text)
    // (the header's wordmark and the sign-in pages' too: "World" and "Pulse" in capitals by style since Dec 7 evening)
    const files = [
      '../app/developers/page.tsx', '../components/sidebar/RightSidebar.tsx', '../components/embed/StoryCardView.tsx',
      '../app/about/page.tsx', '../app/layout.tsx', '../lib/llms-text.ts', '../components/nav/TopNav.tsx',
      '../components/OnboardingModal.tsx', '../components/map/PlayOverlay.tsx', '../app/onboarding/page.tsx',
      '../app/auth/login/page.tsx', '../app/auth/register/page.tsx', '../app/auth/forgot-password/page.tsx',
      '../app/auth/reset-password/page.tsx',
    ]
    for (const f of files) {
      const src = readFileSync(join(__dirname, f), 'utf8')
      expect(src, f).not.toMatch(/World Pulse(?! \(worldpulse\.org\))|Worldpulse|WORLDPULSE|WORLD<span/)
    }
  })
})
