import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import CountriesIndex from '@/app/countries/CountriesIndex'

// /countries as first sent (Dec 1, 2026): its count line read "0 countries tracked" until the list loaded in the
// browser, which is the page search engines read, and then the day's count; it says the 202 covered, as every page
// does (lib/coverage-count.ts; Devon, Nov 12, 2026: "Always list total amount of countries covered")

describe('the Countries page as first sent', () => {
  it('says the 202 countries covered, never 0 or the day\'s count', () => {
    const html = renderToStaticMarkup(<CountriesIndex />)
    expect(html).toContain('Composite risk index · 202 countries tracked')
    expect(html).not.toMatch(/\b0 countries tracked/)
  })
})
