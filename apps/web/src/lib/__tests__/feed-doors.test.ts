/**
 * The addresses crawlers and feed readers try first (Dec 7, 2026): /feed, /rss and /atom answer with the live
 * Atom feed, and the API's address has a robots.txt (nginx/conf.d/worldpulse.conf).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const conf = readFileSync(join(__dirname, '..', '..', '..', '..', '..', 'nginx', 'conf.d', 'worldpulse.conf'), 'utf8')

/** One server block, from its server_name line to the next server block */
function serverBlock(name: string): string {
  const start = conf.indexOf(`server_name ${name};`)
  expect(start, name).toBeGreaterThan(0)
  const next = conf.indexOf('\nserver {', start)
  return conf.slice(start, next < 0 ? undefined : next)
}

/** A location block's body, from its line to the closing brace at its own indent */
function locationBody(block: string, head: string): string {
  const start = block.indexOf(`    location ${head} {`)
  expect(start, head).toBeGreaterThanOrEqual(0)
  return block.slice(start, block.indexOf('\n    }', start))
}

describe('the feed at the addresses people and crawlers try', () => {
  const site = serverBlock('world-pulse.io')
  const head = '~ ^/(?:feed|rss|atom)(?:\\.xml)?/?$'
  const feed = locationBody(site, head)

  it('answers with the API\'s Atom feed itself, not a redirect', () => {
    expect(feed).toContain('rewrite ^ /api/v1/rss/signals.xml break;')
    // Dec 17, 2026: the API's locations pass to worldpulse_api_live (nginx/conf.d/api-upstream.conf), the copy the
    // deploy can point at a bridge while the API is recreated (scripts/api-swap.sh)
    expect(feed).toMatch(/proxy_pass\s+http:\/\/worldpulse_api(?:_live)?;/)
    expect(feed).toContain('proxy_set_header   Host              api.world-pulse.io;')
    expect(feed).toContain('proxy_set_header   X-Real-IP         $remote_addr;')
    expect(feed).not.toMatch(/return\s+30\d/)
  })

  it('is limited like every other page', () => {
    expect(feed).toContain('limit_req          zone=pages burst=100 nodelay;')
    expect(feed).toContain('limit_req_status   429;')
  })

  it('takes exactly the feed addresses, nothing that only starts like one', () => {
    const pattern = /^\/(?:feed|rss|atom)(?:\.xml)?\/?$/
    for (const path of ['/feed', '/feed/', '/feed.xml', '/rss', '/rss.xml', '/rss/', '/atom', '/atom.xml']) {
      expect(pattern.test(path), path).toBe(true)
    }
    for (const path of ['/feedback', '/rss-feeds', '/atomic', '/feed.json', '/signals/feed', '/feed/x', '/RSS.xml']) {
      expect(pattern.test(path), path).toBe(false)
    }
  })

  it('comes before the main app, which would answer 404', () => {
    expect(site.indexOf(`location ${head}`)).toBeLessThan(site.indexOf('    location / {'))
  })
})

describe('robots.txt on the API\'s address', () => {
  const api = serverBlock('api.world-pulse.io')
  const robots = locationBody(api, '= /robots.txt')

  it('allows everything, as before, and names the site\'s sitemaps', () => {
    expect(robots).toContain('default_type text/plain;')
    expect(robots).toContain('return 200 "User-agent: *\\nAllow: /\\n\\nSitemap: https://world-pulse.io/sitemap.xml\\nSitemap: https://world-pulse.io/news-sitemap.xml\\n";')
    expect(robots).not.toContain('Disallow')
  })

  it('keeps the http-level headers (no add_header of its own)', () => {
    expect(robots).not.toContain('add_header')
  })
})
