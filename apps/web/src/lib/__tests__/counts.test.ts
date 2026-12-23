/**
 * Privacy-safe counters (Nov 30, 2026; lib/counts.ts): one empty request per use, no cookie, nothing about the
 * reader, and only names the API counts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Call = { url: string; init: RequestInit }
let calls: Call[] = []
let store: Record<string, string> = {}

function browser(webdriver = false) {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { webdriver })
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v },
  })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(null, { status: 204 }) }))
}

beforeEach(() => { calls = []; store = {}; vi.resetModules() })
afterEach(() => { vi.unstubAllGlobals() })

describe('count', () => {
  it('asks the API to count the name: an empty POST, no cookie, no answer read', async () => {
    browser()
    const { count } = await import('../counts')
    count('map.dot')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toMatch(/\/api\/v1\/public\/count\/map\.dot$/)
    expect(calls[0]!.init).toMatchObject({ method: 'POST', mode: 'no-cors', credentials: 'omit', keepalive: true })
    expect(calls[0]!.init.body).toBeUndefined()
    expect(calls[0]!.init.headers).toBeUndefined()
  })

  it("doesn't count automated browsers, or on the server", async () => {
    browser(true)
    const { count } = await import('../counts')
    count('map.visit')
    expect(calls).toHaveLength(0)
    vi.unstubAllGlobals()
    const again = await import('../counts')
    again.count('map.visit')
    expect(calls).toHaveLength(0)
  })

  it('never throws, whatever fetch does', async () => {
    browser()
    vi.stubGlobal('fetch', () => { throw new Error('blocked') })
    const { count } = await import('../counts')
    expect(() => count('map.story')).not.toThrow()
  })
})

describe('countOnce', () => {
  it('counts a name once a visit, kept in this tab only', async () => {
    browser()
    const { countOnce } = await import('../counts')
    countOnce('map.visit')
    countOnce('map.visit')
    countOnce('map.dot')
    expect(calls.map(c => c.url.split('/').pop())).toEqual(['map.visit', 'map.dot'])
    // a page loaded again in the same tab doesn't count the visit again
    vi.resetModules()
    const reloaded = await import('../counts')
    reloaded.countOnce('map.visit')
    expect(calls).toHaveLength(2)
    expect(JSON.parse(store['wp-counted']!)).toEqual(['map.visit', 'map.dot'])
  })

  it("still counts once a page when the tab's storage can't be used", async () => {
    browser()
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } })
    const { countOnce } = await import('../counts')
    countOnce('map.visit')
    countOnce('map.visit')
    expect(calls).toHaveLength(1)
  })
})

describe('sharePage and layerCount', () => {
  it('names the page a share menu is on', async () => {
    const { sharePage } = await import('../counts')
    expect(sharePage('/signals/0b5c9b1e-1111-4a5b-9c9d-123456789abc')).toBe('story')
    expect(sharePage('/countries/sd')).toBe('country')
    expect(sharePage('/entities')).toBe('entities')
    expect(sharePage('/entities/ukraine')).toBe('entity')
    expect(sharePage('/under-reported')).toBe('under-reported')
    expect(sharePage('/under-reported?week=2026-W47')).toBe('under-reported')
    expect(sharePage('/week/')).toBe('week')
    expect(sharePage('/week/2026-W47')).toBe('week')
    expect(sharePage('/day/2026-11-29')).toBe('day')
    expect(sharePage('/map')).toBe('map')
    expect(sharePage('/')).toBe('other')
    expect(sharePage('/mapping')).toBe('other')
  })

  it("gives each map layer its name, and none to a layer the counters don't list", async () => {
    const { layerCount } = await import('../counts')
    expect(layerCount('under-reported')).toBe('map.layer.under-reported')
    expect(layerCount('storms')).toBe('map.layer.storms')
    expect(layerCount('risk')).toBeNull()
  })
})

describe('the API counts the same names', () => {
  // apps/api/src/lib/counts.ts keeps its own lists (the apps share no code); they must agree, or uses go uncounted
  const api = readFileSync(join(__dirname, '../../../../api/src/lib/counts.ts'), 'utf8')
  const list = (name: string) => {
    const m = api.match(new RegExp(`export const ${name} = \\[([^\\]]*)\\]`))
    if (!m) throw new Error(`${name} not found in the API's counts`)
    return [...m[1]!.matchAll(/'([^']+)'/g)].map(x => x[1]).sort()
  }
  it('the share pages, the map events, every map layer, the story events and the link check events', async () => {
    const { SHARE_PAGES, MAP_EVENTS, MAP_LAYERS, STORY_EVENTS, CHECK_EVENTS } = await import('../counts')
    expect(list('SHARE_PAGES')).toEqual([...SHARE_PAGES].sort())
    expect(list('MAP_EVENTS')).toEqual([...MAP_EVENTS].sort())
    expect(list('MAP_LAYERS')).toEqual([...MAP_LAYERS].sort())
    expect(list('STORY_EVENTS')).toEqual([...STORY_EVENTS].sort())
    expect(list('CHECK_EVENTS')).toEqual([...CHECK_EVENTS].sort())
  })
  it("the live players are the TV channels and the live cameras (live.fail.<id>, a player that wouldn't play)", async () => {
    const { TV_CHANNELS } = await import('../map-tv')
    const { LIVE_CAMS } = await import('../map-livecams')
    expect(list('LIVE_PLAYERS')).toEqual([...TV_CHANNELS.map(c => c.id), ...LIVE_CAMS.map(c => c.id)].sort())
  })
})
