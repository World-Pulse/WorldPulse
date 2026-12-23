/**
 * The data license made visible (Dec 8, 2026; Devon, Dec 7: "Adoption and monetization are the main focus"). The AI
 * companies that read WorldPulse most find it on the pricing page (its own address, /pricing#data-license, linked from
 * the top), in the FAQ, whose answers are now in the page's HTML while closed, and in llms.txt. It says what the terms
 * say: assistants and crawlers are welcome within the published limits; beyond them, or to resell or redistribute the
 * data, a data license.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SITE_URL } from '@/lib/page-metadata'
import { LLMS_TEXT } from '@/lib/llms-text'

const app = (p: string) => readFileSync(join(__dirname, '..', '..', 'app', p), 'utf8')

describe('the data license', () => {
  const page = app('pricing/page.tsx')

  it('has its own address on the pricing page, linked from the top', () => {
    expect(page).toContain('id="data-license"')
    expect(page).toContain('href="#data-license"')
    expect(page).toContain('For AI companies and data teams building on WorldPulse at scale')
    expect(page).toContain('Every verified story with its WorldPulse Count, outlets, figures and places')
  })

  it("answers AI companies in the FAQ, and every FAQ answer is in the page's HTML while closed", () => {
    expect(page).toContain('We build AI products. Can we use WorldPulse?')
    expect(page).toContain('hidden={!open}')
    expect(page).not.toMatch(/\{open && \(\s*<div[^>]*>\s*\{a\}/)
  })

  it('is in llms.txt with the same address, next to the line the terms test reads', () => {
    expect(LLMS_TEXT).toContain(`[Data license](${SITE_URL}/pricing#data-license)`)
    expect(LLMS_TEXT).toContain(`(${SITE_URL}/pricing#data-license)`)
    expect(LLMS_TEXT).toContain('Reselling or redistributing the data needs a data license')
  })

  it('says what the terms say about the published limits', () => {
    const terms = app('terms/page.tsx')
    expect(terms).toContain('Apps, AI assistants and crawlers are welcome within those limits.')
    expect(page).toContain('AI assistants and crawlers are welcome within the published limits')
    expect(page).toContain('To go beyond those limits, or to resell or redistribute the data, a data license sets the limits and terms for your product')
  })
})
