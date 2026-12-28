import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'

// "Unconfirmed is not false, and verified is not proven" (Dec 25, 2026): Dot's AI-answer checks of Dec 24 asked four
// engines how to treat a story only one outlet carries. None named WorldPulse, and all four explained its rule once
// given the link, so the method page answers it first, with an example (Devon, 2:11 AM ET: "Yes" to building it).

vi.mock('@/lib/home-totals', () => ({ fetchHomeTotals: async () => ({}) }))

const page = readFileSync(join(__dirname, '..', 'app', 'how-we-count', 'page.tsx'), 'utf8')
/** The method page's score rule: each further independent outlet closes 40% of the gap to 98% */
const next = (score: number) => score + 0.4 * (98 - score)

describe("the method page's answer on unconfirmed and verified", () => {
  it('comes first, before the steps', () => {
    const at = page.indexOf('<section id="unconfirmed"')
    expect(at).toBeGreaterThan(0)
    expect(at).toBeLessThan(page.indexOf('{STEPS.map('))
    expect(page).toContain('Unconfirmed is not false, and verified is not proven')
  })

  it("says what each means, in the steps' own terms", () => {
    expect(page).toContain('Only one outlet has reported the story so far, or its reliability score is still under 65%.')
    expect(page).toContain('Two or more outlets report it and its reliability score reaches 65%.')
    expect(page).toContain('not that it is proven true')
    expect(page).toContain('Copies of one article on other websites count as one source toward it.')
    expect(page).toContain('for English reports of medium seriousness or higher, every 15 minutes in GDELT’s list of articles')
  })

  it("works its example by the page's score rule", () => {
    expect(Math.round(next(80))).toBe(87)
    expect(page).toContain('rated 80% is unconfirmed. Once another outlet reports the same event in an article of its own, the score rises to 87%')
    expect(Math.round(next(40))).toBe(63)
    expect(next(40)).toBeLessThan(65)
    expect(Math.round(next(next(40)))).toBe(77)
    expect(page).toContain('one at 40% reaches 63% with a second outlet, still under 65%, and 77% with a third')
    expect(page).toContain('Each further independent outlet that reports the story closes 40% of the gap to 98%')
  })

  it('says where to see it, and why a search may not find a story one outlet carries', () => {
    expect(page).toContain('href="/developers#mcp"')
    expect(page).toContain('(unconfirmed: leads, not facts)')
    expect(page).toContain('(newly_verified)')
    expect(page).toContain('Story pages are offered to search engines once a story is verified')
    // as the story pages do: indexed when verified (lib/story-count.ts storyIndexable)
    const rule = readFileSync(join(__dirname, '..', 'lib', 'story-count.ts'), 'utf8')
    expect(rule).toContain("return status === 'verified' || counts?.verified === true")
  })

  it('gives both as defined terms and renders', async () => {
    expect(page).toContain("name: 'Unconfirmed (WorldPulse)'")
    expect(page).toContain("name: 'Verified (WorldPulse)'")
    const { default: HowWeCountPage } = await import('@/app/how-we-count/page')
    const html = renderToStaticMarkup(await HowWeCountPage())
    const at = html.indexOf('id="unconfirmed"')
    expect(at).toBeGreaterThan(0)
    expect(at).toBeLessThan(html.indexOf('1. An outlet is a website'))
    expect(html).toContain('Unconfirmed (WorldPulse)')
    expect(html).toContain('<dt class="font-semibold text-wp-text">An example</dt>')
  })
})
