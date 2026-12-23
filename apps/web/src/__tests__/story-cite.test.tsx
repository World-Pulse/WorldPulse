/**
 * The WorldPulse Count on a story page (Dec 7, 2026; Devon: "Why wouldn't we proceed with all of these?"): the line to
 * cite it by, with the time it was counted and the story's page, and its count history, in the page's own HTML so
 * search engines and AI assistants read them too. The count moves as reports come in: the history lets a number
 * quoted earlier be checked against the time it was quoted.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { StoryCite } from '@/app/signals/[id]/StoryCite'
import { storyCountsOf, storyCitationOf, countPointsOf, countPointText, type CountPoint } from '@/lib/story-count'
import { LLMS_TEXT } from '@/lib/llms-text'

const PAGE = '99999999-9999-4999-8999-999999999999'
const CITATION = {
  measure: 'WorldPulse Count', source: 'WorldPulse',
  text: `WorldPulse Count: 311 outlets in 52 countries (verified), as of Dec 8, 2026, 03:13 UTC. Source: WorldPulse, https://world-pulse.io/signals/${PAGE}`,
  url: `https://world-pulse.io/signals/${PAGE}`, asOf: '2026-12-08T03:13:20.000Z', countedUpTo: '2026-12-08T03:05:11.000Z',
  history: 'https://api.world-pulse.io/api/v1/stories/11111111-1111-4111-8111-111111111111/count-history',
}
const HISTORY: CountPoint[] = [
  { at: '2026-12-06T18:02:00.000Z', outlets: 120, countries: 30 },
  { at: '2026-12-07T21:05:00.000Z', outlets: 324, countries: 53 },
  { at: '2026-12-08T03:05:11.000Z', outlets: 311, countries: 52 },
]

describe("the story count's citation and history, as the page reads them", () => {
  it('takes the citation the API gives with the count, and leaves out one not as expected', () => {
    const counts = storyCountsOf({ outlets: 311, outletsAll: 400, verified: true, countries: 52, citation: CITATION })
    expect(counts?.citation).toEqual({ text: CITATION.text, url: CITATION.url, asOf: CITATION.asOf, history: CITATION.history })
    expect(storyCountsOf({ outlets: 3, citation: { text: 'Something else', url: CITATION.url, asOf: CITATION.asOf } })).not.toHaveProperty('citation')
    expect(storyCitationOf({ ...CITATION, url: 'javascript:alert(1)' })).toBeUndefined()
    expect(storyCitationOf({ ...CITATION, asOf: 'soon' })).toBeUndefined()
    expect(storyCitationOf({ ...CITATION, history: 'not a link' })?.history).toBeNull()
  })

  it('reads the count history, its well-formed points only, and says each in words', () => {
    expect(countPointsOf({ points: [...HISTORY, { at: 'never', outlets: 3, countries: 1 }, { at: HISTORY[0]!.at, outlets: 0, countries: 0 }] })).toEqual(HISTORY)
    expect(countPointsOf(null)).toEqual([])
    expect(countPointText(HISTORY[1]!)).toBe('Dec 7, 21:05 UTC: 324 outlets in 53 countries')
    expect(countPointText({ at: '2026-12-08T00:00:00Z', outlets: 1, countries: 1 })).toBe('Dec 8, 00:00 UTC: 1 outlet')
  })
})

describe('StoryCite', () => {
  it('gives the line to cite in the HTML, and the history newest first', () => {
    const html = renderToStaticMarkup(<StoryCite citation={storyCitationOf(CITATION)!} history={HISTORY} now={{ outlets: 311, countries: 52 }} />)
    expect(html).toContain('Cite this count')
    expect(html).toContain(CITATION.text)
    expect(html).toContain('Count history: every count this story has had')
    // the newest first, each from when it held: a quote of 324 at 22:00 on Dec 7 checks out
    const rows = [...html.matchAll(/<li>(.*?)<\/li>/g)].map(m => m[1]!.replace(/<[^>]+>/g, ''))
    expect(rows).toEqual([
      'From Dec 8, 03:05 UTC: 311 outlets in 52 countries',
      'From Dec 7, 21:05 UTC: 324 outlets in 53 countries',
      'From Dec 6, 18:02 UTC: 120 outlets in 30 countries',
    ])
    expect(html).toContain('<time dateTime="2026-12-07T21:05:00.000Z">')
    expect(html).toContain(`href="${CITATION.history}"`)
    expect(html).toContain('href="/how-we-count#worldpulse-count"')
  })

  it('leads with the count now when the kept history has not caught up with it', () => {
    const html = renderToStaticMarkup(<StoryCite citation={storyCitationOf(CITATION)!} history={HISTORY.slice(0, 2)} now={{ outlets: 311, countries: 52 }} />)
    const rows = [...html.matchAll(/<li>(.*?)<\/li>/g)].map(m => m[1]!.replace(/<[^>]+>/g, ''))
    expect(rows[0]).toBe('As of Dec 8, 03:13 UTC: 311 outlets in 52 countries')
    expect(rows).toHaveLength(3)
  })

  it('gives no history for a story with one count, only how the count works', () => {
    const html = renderToStaticMarkup(<StoryCite citation={storyCitationOf(CITATION)!} history={HISTORY.slice(2)} now={{ outlets: 311, countries: 52 }} />)
    expect(html).not.toContain('Count history')
    expect(html).toContain('How the WorldPulse Count works')
  })
})

describe('where the WorldPulse Count is explained', () => {
  const read = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8')

  it('is defined on How we count, with its anchor and as a defined term', () => {
    const page = read('app/how-we-count/page.tsx')
    expect(page).toContain("id: 'worldpulse-count'")
    expect(page).toContain("h: 'The WorldPulse Count, and how to cite it'")
    expect(page).toContain("'@type': 'DefinedTerm'")
  })

  it('is in llms.txt, with the line to cite and the count history', () => {
    expect(LLMS_TEXT).toContain('That count is the WorldPulse Count')
    expect(LLMS_TEXT).toContain('"WorldPulse Count: N outlets in M countries (verified), as of <date>, <time> UTC. Source: WorldPulse, https://world-pulse.io/signals/<id>"')
    expect(LLMS_TEXT).toContain('https://api.world-pulse.io/api/v1/stories/<id>/count-history')
  })

  it('is cited under the story facts on the story page, and its history is fetched with the page', () => {
    expect(read('app/signals/[id]/SignalDetailClient.tsx')).toContain('<StoryCite citation={storyCounts.citation}')
    expect(read('app/signals/[id]/page.tsx')).toContain('/count-history`')
  })
})
