import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// AI crawlers don't run a page's code (Vercel's study of GPTBot, ClaudeBot and others): a page that fetches its data
// only in the browser sends them a frame with none of it. These pages were such (Dec 5-14, 2026: 17 AI reads in all,
// against 1,081,089 of the story pages, which are built on the server) and are built on the server now: page.tsx
// fetches the default view and hands it to the view, which asks the API again only when it needs to
const read = (p: string) => readFileSync(join(__dirname, '..', 'app', p), 'utf8')

const PAGES: [dir: string, view: string, prop: string][] = [
  ['water-security', 'WaterSecurityView', 'initialRegions'],
  ['digital-rights', 'DigitalRightsView', 'initialCountries'],
  ['food-security', 'FoodSecurityView', 'initialList'],
  ['labor-rights', 'LaborRightsView', 'initialList'],
  ['governance', 'GovernanceView', 'initialList'],
  ['undersea-cables', 'UnderseaCablesView', 'initialList'],
  ['internet-outages', 'InternetOutagesView', 'initialEvents'],
  ['cyber-threats', 'CyberThreatsView', 'initialSignals'],
  ['space-weather', 'SpaceWeatherView', 'initialEvents'],
  ['ai-infrastructure', 'AIInfrastructureView', 'initialDatacenters'],
  ['countries/resilience', 'ResilienceView', 'initialRankings'],
  ['finance', 'FinanceView', 'initialSummary'],
  ['briefings', 'BriefingsView', 'initialBriefing'],
  ['briefing', 'BriefingView', 'initialDaily'],
  ['maritime', 'MaritimeView', 'initialOverview'],
  // Dec 14, 2026, second request ("Look into all 16")
  ['clusters', 'ClustersView', 'initialClusters'],
  ['cameras', 'CamerasView', 'initialCameras'],
  ['explore', 'ExploreView', 'initialSignals'],
  ['status', 'StatusView', 'initialStatus'],
  ['claims', 'ClaimsView', 'initialClaims'],
  ['patents', 'PatentsView', 'initialData'],
]

describe('pages built on the server, so their data is in the page itself', () => {
  it.each(PAGES)('%s', (dir, view, prop) => {
    const page = read(`${dir}/page.tsx`)
    expect(page, dir).not.toMatch(/^'use client'/m)
    expect(page, dir).toMatch(/export default async function/)
    expect(page, dir).toMatch(/initialData|cachedFetch/)
    expect(page, dir).toContain(`<${view} `)
    expect(page, dir).toContain(`${prop}=`)
    const src = read(`${dir}/${view}.tsx`)
    expect(src, view).toMatch(/^'use client'/m)
    // the view starts from the server's data rather than an empty page
    expect(src, view).toMatch(new RegExp(`${prop}`))
  })

  it('the sources page hands its list to the list', () => {
    expect(read('sources/page.tsx')).toMatch(/initialData<unknown>\('\/api\/v1\/sources\?limit=100'/)
    expect(read('sources/SourcesList.tsx')).toMatch(/useState<Source\[\]>\(\(\) => \(initialSources \? toSources\(initialSources\) : \[\]\)\)/)
  })

  it("maritime's Show all lists are in the page whole, hidden past the first few until opened", () => {
    const src = read('maritime/MaritimeView.tsx')
    expect(src).not.toMatch(/\.slice\(0, [56]\)\)?\.map/)
    for (const key of ['carriers', 'darkShips', 'vessels']) {
      expect(src).toContain(`className={!expandedSections['${key}'] && i >= 5 ? 'hidden' : 'block'}`)
    }
    expect(src).toContain("${!expandedSections['chokepoints'] && i >= 6 ? 'hidden' : 'flex'}")
  })

  it("the map: drawn in the browser, so /map's own page adds the busiest places in words for readers without JavaScript", () => {
    const page = read('map/page.tsx')
    expect(page).not.toMatch(/^'use client'/m)
    expect(page).toContain("import MapPage from './MapView'")
    expect(page).toMatch(/<noscript>[\s\S]*\/api\/v1\/signals\/map\/hotspots|\/api\/v1\/signals\/map\/hotspots[\s\S]*<noscript>/)
    expect(read('map/MapView.tsx')).toMatch(/^'use client'/m)
    // the day maps and the embed draw the map alone, without today's summary
    expect(read('map/day/[date]/page.tsx')).toContain("import MapPage from '../../MapView'")
    expect(read('embed/map/page.tsx')).toContain("import MapPage from '../../map/MapView'")
  })

  it('a quiet feed opens on the shortest window with any events, and space weather is all clear by the last 24 hours', () => {
    for (const dir of ['internet-outages', 'space-weather']) {
      expect(read(`${dir}/page.tsx`)).toContain('firstWindowWithAny')
      expect(read(`${dir}/page.tsx`)).toContain('initialHours=')
    }
    expect(read('space-weather/SpaceWeatherView.tsx')).toContain("{ label: '30d', value: 720 }")
    expect(read('space-weather/SpaceWeatherView.tsx')).toMatch(/const allClear = !loading && \(summary \? summary\.active_events === 0 : events\.length === 0\)/)
  })

  it("the patents page says plainly that its updates are paused while it has no data, without the setup behind it", () => {
    const view = read('patents/PatentsView.tsx')
    expect(view).toMatch(/data !== null && data\.total_patents === 0[\s\S]{0,800}Patent updates are paused for now\./)
    const notice = view.slice(view.indexOf('<strong className="text-wp-text">Patent updates'), view.indexOf('</div>', view.indexOf('<strong className="text-wp-text">Patent updates')))
    expect(notice).not.toMatch(/API key|PatentsView|Open Data Portal|connected/)
  })

  it("pages that showed the home page's title have their own title and address, and the API reference is in the sitemap", () => {
    for (const [dir, path, title] of [['docs/api', '/docs/api', 'API reference'], ['search', '/search', 'Search'],
      ['sources/suggest', '/sources/suggest', 'Suggest a source'], ['developer', '/developer', 'Your API keys'],
      ['developer/embed', '/developer/embed', 'Embed widget'], ['alerts', '/alerts', 'Alerts']]) {
      const layout = read(`${dir}/layout.tsx`)
      expect(layout, dir).toContain(`path: '${path}'`)
      expect(layout, dir).toContain(`title: '${title}'`)
    }
    expect(read('sitemap.ts')).toContain("{ path: '/docs/api', changeFrequency: 'weekly', priority: 0.5 }")
  })
})
