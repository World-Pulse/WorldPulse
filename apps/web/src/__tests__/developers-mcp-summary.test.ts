import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The developer page as search engines and AI answers read it (Dec 24, 2026; Dot's AI-answer checks, Devon, 1:08 AM:
// "Yes"). Asked for a free API or MCP server for verified world news, Duck.ai and Brave named NewsMCP alone: the page's
// summary named neither MCP nor free, and its opening still said "1,000+ outlets a day" while the site read 2,264 sources.

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

describe('the developer page, as search engines and AI answers read it', () => {
  it('leads its title and summary with the free MCP server and its address', () => {
    const layout = read('app/developers/layout.tsx')
    expect(layout).toContain("title: 'Developer API and MCP server'")
    const description = layout.match(/description: '([^']+)'/)?.[1] ?? ''
    expect(description).toMatch(/^Free, no-key MCP server and REST API for verified world news/)
    expect(description).toContain('api.world-pulse.io/mcp')
    expect(description.length).toBeLessThanOrEqual(160)
  })

  it('names the MCP server in its opening, says what an outlet is as /how-we-count does, and no longer says 1,000+', () => {
    const page = read('app/developers/page.tsx')
    const hero = page.slice(page.indexOf('WorldPulse Developer API'), page.indexOf('The three plans first'))
    expect(hero).toContain('from the 2,000+ news sources WorldPulse reads')
    expect(hero).toContain('a free MCP server')
    expect(hero).toContain('<code className="font-mono text-wp-cyan">https://api.world-pulse.io/mcp</code>')
    expect(hero).toContain('copies count as one source toward “verified”')
    expect(hero).toContain('href="/how-we-count"')
    // what the page says, its comments (which keep the old words for the record) left out
    const said = (src: string) => src.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(said(page)).not.toContain('1,000+')
    expect(said(read('app/developers/api-reference.ts'))).not.toContain('1,000+')
  })
})
