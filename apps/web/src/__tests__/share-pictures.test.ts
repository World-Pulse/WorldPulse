/**
 * The share pictures of pages whose figures change carry the hour in their address (Nov 29, 2026; Devon: "Yes it
 * seems to make sense"): X keeps a link's picture for about a week, by its address, so a post linking the live list
 * could show a picture days older than its words. Those pages name their picture with the hour
 * (lib/page-metadata.ts, changingPicture), draw it in a share-image route, and their old picture addresses lead there;
 * their share links carry the hour too (lib/share-links.ts). Finished weeks and days keep their own picture files.
 */

import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { changingPicture } from '../lib/page-metadata'
import { hourStamp, shareLinks, stampLink, stampUrl } from '../lib/share-links'
import nextConfig from '../../next.config.mjs'

const APP = join(__dirname, '..', 'app')
const CHANGING = ['under-reported', 'week', 'countries/[code]', 'entities', 'entities/[slug]', 'signals/[id]', 'map']
const FIXED = ['under-reported/[week]', 'week/[week]', 'map/day/[date]']

describe('pictures whose figures change', () => {
  it('are drawn by a share-image route, with no picture files left to take the place of the named one', () => {
    for (const dir of CHANGING) {
      expect(existsSync(join(APP, dir, 'share-image', 'route.ts')), dir).toBe(true)
      expect(existsSync(join(APP, dir, 'opengraph-image.tsx')), dir).toBe(false)
      expect(existsSync(join(APP, dir, 'twitter-image.tsx')), dir).toBe(false)
    }
  })

  it('are named with the hour, in UTC', () => {
    const at = Date.parse('2026-11-29T23:41:07Z')
    expect(hourStamp(at)).toBe('2026-11-29T23')
    expect(changingPicture('/under-reported', 'The list', at)).toEqual({ url: '/under-reported/share-image?at=2026-11-29T23', width: 1200, height: 630, alt: 'The list' })
    const pages = ['under-reported/page.tsx', 'week/page.tsx', 'countries/[code]/layout.tsx', 'entities/page.tsx', 'entities/[slug]/page.tsx', 'signals/[id]/page.tsx', 'map/layout.tsx']
    for (const page of pages) expect(readFileSync(join(APP, page), 'utf8'), page).toContain('changingPicture(')
  })

  it('keep their old addresses, already in posts, leading to the new route', async () => {
    const all = await (nextConfig as { rewrites: () => Promise<Array<{ source: string; destination: string }>> }).rewrites()
    // (the config's wrappers add rewrites of their own)
    const rewrites = all.filter(r => r.destination.endsWith('/share-image'))
    expect(rewrites).toContainEqual({ source: '/under-reported/opengraph-image', destination: '/under-reported/share-image' })
    expect(rewrites).toContainEqual({ source: '/signals/:id/twitter-image', destination: '/signals/:id/share-image' })
    expect(rewrites).toHaveLength(CHANGING.length * 2)
    // a finished week's picture addresses are its own files, never rewritten
    expect(rewrites.some(r => r.source.includes('[week]') || r.source.startsWith('/map/day'))).toBe(false)
  })

  it('leave the pictures of finished weeks and days as they were', () => {
    for (const dir of FIXED) {
      expect(existsSync(join(APP, dir, 'opengraph-image.tsx')), dir).toBe(true)
      expect(existsSync(join(APP, dir, 'twitter-image.tsx')), dir).toBe(true)
    }
  })
})

describe('share links with the hour', () => {
  it('add it to the address, before the networks’ tags', () => {
    const url = stampUrl('https://world-pulse.io/under-reported', '2026-11-29T23')
    expect(url).toBe('https://world-pulse.io/under-reported?at=2026-11-29T23')
    const x = new URL(new URL(shareLinks(url, 'Words', 'under-reported')[0]!.href).searchParams.get('url')!)
    expect(x.searchParams.get('at')).toBe('2026-11-29T23')
    expect(x.searchParams.get('utm_source')).toBe('x')
    // the map's view rides in the address's end (#), after the hour
    expect(stampUrl('https://world-pulse.io/map#lat=20|lng=10|z=2', '2026-11-29T23')).toBe('https://world-pulse.io/map?at=2026-11-29T23#lat=20|lng=10|z=2')
  })

  it('print it in a post’s address', () => {
    expect(stampLink('world-pulse.io/under-reported', '2026-11-29T23')).toBe('world-pulse.io/under-reported?at=2026-11-29T23')
    expect(stampLink('world-pulse.io/map?x=1', '2026-11-29T23')).toBe('world-pulse.io/map?x=1&at=2026-11-29T23')
  })

  it('are left off where the picture never changes', () => {
    const menu = readFileSync(join(__dirname, '..', 'components', 'signals', 'ShareMenu.tsx'), 'utf8')
    expect(menu).toMatch(/const at = fixed \? null/)
    expect(readFileSync(join(__dirname, '..', 'components', 'under-reported', 'CoverageGapView.tsx'), 'utf8')).toContain('fixed={week}')
    expect(readFileSync(join(__dirname, '..', 'components', 'week', 'WeekView.tsx'), 'utf8')).toContain('fixed={!data.underWay}')
    expect(readFileSync(join(__dirname, '..', 'components', 'map', 'ShareButton.tsx'), 'utf8')).toContain('const fixed = DAY_PATH.test(pathname)')
  })
})
