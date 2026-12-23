import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { languageName, storyCoverage, utcLabel } from '@/lib/story-coverage'
import { StoryCoverage } from '@/app/signals/[id]/StoryCoverage'

// Who covered it where, on every story page with two or more outlets (Dec 17, 2026; Devon's item 2)
const STORY = {
  country: 'US',
  languages: ['en', 'es', 'xx-bad'],
  firstReportAt: '2026-12-12T21:38:51.847Z',
  signals: [
    { outlet: 'billboard.com', createdAt: '2026-12-12T21:38:51.847Z' },
    { outlet: 'cooperativa.cl', createdAt: '2026-12-13T02:00:00.000Z' },
  ],
  outletInfo: [
    { site: 'billboard.com', name: 'Billboard', country: 'US' },
    { site: 'cbsnews.com', name: 'CBS News', country: 'US' },
    { site: 'nytimes.com', name: 'The New York Times', country: 'US' },
    { site: 'cooperativa.cl', name: 'Radio Cooperativa', country: 'CL' },
    { site: 'infobae.com', name: 'Infobae', country: 'AR' },
    { site: 'lanacion.com.ar', name: 'La Nación', country: 'AR' },
    { site: 'unknown.example', name: null, country: null },
  ],
}

describe('storyCoverage', () => {
  it('names the first reporter, the outlets by country (where it happened first) and the languages', () => {
    const c = storyCoverage(STORY)!
    expect(c.first).toEqual({ name: 'Billboard', country: 'US', at: '2026-12-12T21:38:51.847Z' })
    expect(c.countries.map(x => [x.code, x.outlets.length, x.own])).toEqual([['US', 3, true], ['AR', 2, false], ['CL', 1, false]])
    expect(c.unplaced).toBe(1)
    expect(c.languages).toEqual(['English', 'Spanish'])
  })

  it('says nothing for a story with fewer than two outlets', () => {
    expect(storyCoverage({ outletInfo: [{ site: 'a.com', name: 'A', country: 'US' }] })).toBeNull()
    expect(storyCoverage(null)).toBeNull()
  })

  it('labels languages and times in plain words', () => {
    expect(languageName('fr')).toBe('French')
    expect(utcLabel('2026-12-12T21:38:51.847Z')).toBe('Dec 12, 21:38 UTC')
  })
})

describe('<StoryCoverage>', () => {
  it('is in the page as sent, with links to the country pages', () => {
    const html = renderToStaticMarkup(<StoryCoverage coverage={storyCoverage(STORY)!} />).replace(/<!-- -->/g, '')
    expect(html).toContain('Who covered it where')
    expect(html).toContain('First reported by <strong class="text-wp-text font-medium">Billboard</strong> (the United States), Dec 12, 21:38 UTC.')
    expect(html).toContain('href="/countries/US"')
    expect(html).toContain('(where it happened)')
    expect(html).toContain('Reported in 2 languages: English, Spanish.')
  })
})
