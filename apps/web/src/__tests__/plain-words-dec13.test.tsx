/**
 * The site in the reader's own words (Dec 13, 2026; Dot's advice, passed on by Devon as the night's homework: "The
 * product isn't too niche. The language people have to use to find it might be"). People ask "Who else reported
 * this?", "How many news sites covered this story?", "What's happening in Indonesia?": the home page's band, the link
 * check, story pages and country pages now lead with those questions. No rebrand and no new addresses.
 */
import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

vi.mock('@/lib/server-fetch', () => ({ cachedFetch: vi.fn() }))
vi.mock('@/components/alerts/PushAlerts', () => ({ PushCountryButton: () => null }))

const { WelcomeBand } = await import('@/components/home/WelcomeBand')
const { default: CountryDetail, countryQuestion } = await import('@/app/countries/[code]/CountryDetail')
const { countryLabel } = await import('@/lib/story-reach')
const { LLMS_TEXT } = await import('@/lib/llms-text')

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

describe("the home page's band: the reader's question, then what to tap", () => {
  const html = renderToStaticMarkup(<WelcomeBand />)

  it('asks "Who else reported this?" and says what to do in one line', () => {
    expect(html).toMatch(/<h2[^>]*>\s*Who else reported this\?\s*<\/h2>/)
    expect(html).toContain('Paste a news link to see who else reported the story.')
    expect(html).toContain('href="/how-we-count"')
    expect(html).not.toContain('World news, with the number of newsrooms behind each story')
  })

  it('its main button opens the link check; today’s stories second; the briefing stays, quieter', () => {
    const main = html.indexOf('href="/check"')
    const second = html.indexOf('href="#developing-stories"')
    expect(main).toBeGreaterThan(-1)
    expect(second).toBeGreaterThan(main)
    expect(html.slice(main, main + 400)).toContain('Check a news link')
    expect(html.slice(second, second + 400)).toContain('See today’s stories')
    expect(html).toContain('href="/briefing"')
    expect(html).toContain('Or get the 7 AM briefing')
  })

  it('counts the taps on its main button (to see whether more visitors check a link)', () => {
    expect(read('components/home/WelcomeBand.tsx')).toContain("onClick={() => count('check.home')}")
  })
})

describe('a story page: the question over its count, and the way to who reported it', () => {
  const page = read('app/signals/[id]/SignalDetailClient.tsx')

  it('asks "How many news sites covered this story?" right over the sentence that answers it', () => {
    const q = page.indexOf('>How many news sites covered this story?</h2>')
    const fact = page.indexOf('data-story-facts>{fact}</p>')
    expect(q).toBeGreaterThan(-1)
    expect(fact).toBeGreaterThan(q)
    // the sentence that answers it is unchanged: WorldPulse named in it, as AI answers quote it
    expect(read('lib/story-count.ts')).toContain('const lead = `WorldPulse counted ${n} outlet')
  })

  it('"See who reported it" goes to the block that lists them', () => {
    expect(page).toContain('<a href="#who-reported"')
    expect(page).toContain('See who reported it ↓')
    expect(page).toMatch(/<div id="who-reported" className="scroll-mt-20 space-y-5">\s*<WhoReported/)
  })
})

describe('a country page: "What’s happening in Indonesia?", in the first HTML', () => {
  const story = { id: 's1', title: 'Death toll rises to 62 in Papua riots', outletCount: 30, verifiedAt: '2026-12-02T11:42:05Z' }

  it('says the country as people do, with "the" where English has it', () => {
    expect(countryQuestion(countryLabel('ID')!)).toBe('What’s happening in Indonesia?')
    expect(countryQuestion(countryLabel('US')!)).toBe('What’s happening in the United States?')
  })

  it('the server page passes the name, so the heading is there before the rest loads', () => {
    const html = renderToStaticMarkup(<CountryDetail code="id" topStories={[story as never]} place="Indonesia" />)
    expect(html).toMatch(/<h1[^>]*>What’s happening in Indonesia\?<\/h1>/)
    expect(html).toContain('href="#top-stories-heading"')
    expect(html).toContain('See who’s reporting it ↓')
    expect(html).toContain('id="top-stories-heading"')
    expect(read('app/countries/[code]/page.tsx')).toContain('place={place}')
  })

  it('no stories: the question alone, no link to nothing', () => {
    const html = renderToStaticMarkup(<CountryDetail code="fr" topStories={[]} place="France" />)
    expect(html).toMatch(/<h1[^>]*>What’s happening in France\?<\/h1>/)
    expect(html).not.toContain('See who’s reporting it')
  })

  it('without a name from the server, the page is as before until it loads', () => {
    expect(renderToStaticMarkup(<CountryDetail code="id" topStories={[]} />)).not.toContain('<h1')
  })
})

describe("a country page's flag", () => {
  // Found taking the pictures for this change (Dec 13, 2026): the page's own flag helper counted from U+1F1E0, six
  // letters short of the regional-indicator A (U+1F1E6), so the United States showed Oman's flag (US read as OM)
  it("is the country's own, from the site's one flag helper", async () => {
    const { flagEmoji } = await import('@/lib/country-shapes')
    expect(flagEmoji('US')).toBe('🇺🇸')
    expect(flagEmoji('ID')).toBe('🇮🇩')
    const html = renderToStaticMarkup(<CountryDetail code="us" topStories={[]} place="the United States" />)
    expect(html).toContain('🇺🇸')
    expect(html).not.toContain('🇴🇲')
  })

  it('no page counts flags from U+1F1E0 any more', () => {
    for (const p of ['app/countries/[code]/CountryDetail.tsx', 'app/countries/resilience/ResilienceView.tsx']) {
      expect(read(p)).not.toMatch(/0x1F1E0 - 65/i)
      expect(read(p)).toContain("import { flagEmoji } from '@/lib/country-shapes'")
    }
  })
})

describe('what the pages say about copies is what the count does', () => {
  // The WorldPulse Count counts every website in a story's links (the API's outletsOf), a site that ran a copy of a
  // wire article included; copies count once only toward "verified" (the scraper's source_count). So Dot's "If five
  // sites post the same report, we count it once" isn't said anywhere, and the pages that implied it say it right.
  it('the method page and the link check say a site that ran a copy still counts', () => {
    const method = read('app/how-we-count/page.tsx')
    expect(method).toContain('each website counts once, however many articles it runs on the story')
    expect(method).toContain('count as one source toward “verified”')
    expect(method).toContain('in the outlet count, each website that ran a copy still counts: it carried the story')
    expect(method).toContain('and so do two sites that ran the same wire article')
    expect(method).not.toContain('copies not counted twice')
    const check = read('app/check/page.tsx')
    expect(check).toContain('each website that ran the story counts once, one that ran a wire article word for word included')
    expect(check).not.toContain('rewritten under a new headline')
  })

  it('the count is the websites in the links, copies and all', async () => {
    const api = readFileSync(join(__dirname, '../../../api/src/lib/stories.ts'), 'utf8')
    expect(api).toContain('export function outletsOf(urls: unknown[], max = 12): string[]')
    expect(api).not.toMatch(/isCopyOf|independentReports/)
  })
})

describe('the other pages', () => {
  it("the under-reported report's label is plain words, its title the term people search", () => {
    const view = read('components/under-reported/CoverageGapView.tsx')
    expect(view).toContain('Big crises, little news coverage · {week')
    expect(view).not.toContain('Coverage gap · {week')
    expect(view).toContain('>Under-reported crises</h1>')
  })

  it('llms.txt lists the questions WorldPulse answers, in the words people ask them', () => {
    expect(LLMS_TEXT).toContain('## Questions it answers')
    expect(LLMS_TEXT).toContain('- Who else reported this story? Paste its link at https://world-pulse.io/check')
    expect(LLMS_TEXT).toContain('- Which big crises got little news coverage? https://world-pulse.io/under-reported')
    expect(LLMS_TEXT.indexOf('## Questions it answers')).toBeLessThan(LLMS_TEXT.indexOf('## Read'))
  })
})
