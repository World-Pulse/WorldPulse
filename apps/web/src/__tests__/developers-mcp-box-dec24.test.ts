import { describe, it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The MCP box in the developer page's opening (Dec 24, 2026; Dot's AI-answer checks in the shared Notion queue; Devon,
// 3:07 PM ET: "Yes"). Asked for a free MCP server for world news, none of four AI answers named WorldPulse unaided; asked
// about it, Google's gave both MCP addresses as the homepage, and Brave's said WorldPulse states no limit.

vi.mock('next/navigation', () => ({ usePathname: () => '/developers', useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }))

const page = readFileSync(join(__dirname, '..', 'app', 'developers', 'page.tsx'), 'utf8')
const server = readFileSync(join(__dirname, '..', '..', '..', 'api', 'src', 'routes', 'mcp.ts'), 'utf8')
/** The page's opening: what search engines and AI answers read first */
const hero = page.slice(page.indexOf('WorldPulse Developer API'), page.indexOf('{/* The three plans first'))
const box = hero.slice(hero.indexOf('<section id="mcp-endpoint"'), hero.indexOf('</section>', hero.indexOf('<section id="mcp-endpoint"')))

describe("the developer page's MCP box", () => {
  it('sits in the opening and puts the essentials address right under "Recommended MCP endpoint for AI assistants"', () => {
    expect(box.length).toBeGreaterThan(0)
    expect(box).toMatch(/Recommended MCP endpoint for AI assistants\s*<\/h2>\s*<CopyText text=\{MCP_ESSENTIALS\} \/>/)
    expect(page).toContain("const MCP_ESSENTIALS = 'https://api.world-pulse.io/mcp/essentials'")
    expect(box).toContain('The essentials set: 28 of the most used tools')
    expect(box).toContain('Free, no key or sign-up, read-only.')
  })

  it('gives the full address apart, with the count of tools the page lists', () => {
    expect(box).toContain('Full server, all {MCP_TOOLS.length} tools:')
    expect(box).toContain('<code className="font-mono text-wp-cyan break-all">https://api.world-pulse.io/mcp</code> (also at world-pulse.io/mcp)')
  })

  it("states the MCP route's own limit, as the API sets it", () => {
    expect(box).toContain('60 requests a minute per address (600 for the addresses Anthropic and')
    expect(server).toContain("config: { rateLimit: { max: 60, timeWindow: '1 minute' }, aiPlatforms: true }")
  })

  it('says the homepage is not the MCP endpoint', () => {
    expect(box).toContain('world-pulse.io on its own is the website, not an MCP endpoint')
    expect(box).toContain('path included')
  })

  it('gives the setup lines to copy: Claude in one click, Claude Code and the JSON config', () => {
    expect(box).toContain('href={CLAUDE_ADD}')
    expect(page).toContain('const CLAUDE_CODE_ADD = `claude mcp add --transport http worldpulse ${MCP_ESSENTIALS}`')
    expect(box).toContain('<CopyText text={CLAUDE_CODE_ADD} />')
    expect(box).toContain('<CopyText text={MCP_CURSOR} />')
    expect(page).toContain("import { CopyText } from '@/components/ai/CopyText'")
    expect(box).toContain('href="/ai"')
    expect(box).toContain('href="#mcp"')
  })

  it('renders near the top of the page, before the full MCP section, its addresses as text', async () => {
    const { default: DevelopersPage } = await import('@/app/developers/page')
    const html = renderToStaticMarkup(createElement(DevelopersPage))
    const at = html.indexOf('id="mcp-endpoint"')
    expect(at).toBeGreaterThan(0)
    expect(at).toBeLessThan(html.indexOf('id="mcp"'))
    const shown = html.slice(at, html.indexOf('</section>', at))
    expect(shown).toMatch(/Recommended MCP endpoint for AI assistants<\/h2><div[^>]*><code[^>]*>https:\/\/api\.world-pulse\.io\/mcp\/essentials<\/code>/)
    expect(shown).toMatch(/Full server, all \d+ tools:<\/span> <code[^>]*>https:\/\/api\.world-pulse\.io\/mcp<\/code>/)
    expect(shown).toContain('>claude mcp add --transport http worldpulse https://api.world-pulse.io/mcp/essentials</code>')
    expect(shown).toContain('connectorUrl=https%3A%2F%2Fapi.world-pulse.io%2Fmcp%2Fessentials')
  })
})
