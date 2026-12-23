/**
 * Tagged links in MCP answers (Dec 11, 2026; Devon: "tagged links in feeds and MCP answers"): every story page link
 * an MCP answer gives carries ?via=mcp, in its citation too, so scripts/readers.py can count who opens them
 * (tagged_links). Other links stay as they are.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../db/redis', () => ({ redis: {} }))
const { mcpLink, mcpCitation } = await import('../mcp')

const PAGE = 'https://world-pulse.io/signals/22222222-2222-4222-8222-222222222222'

describe('a story link from an MCP answer', () => {
  it('carries via=mcp, after any address options it has', () => {
    expect(mcpLink(PAGE)).toBe(`${PAGE}?via=mcp`)
    expect(mcpLink(`${PAGE}?utm_source=check`)).toBe(`${PAGE}?utm_source=check&via=mcp`)
  })

  it('is tagged once, and other links and nothing stay as they are', () => {
    expect(mcpLink(`${PAGE}?via=mcp`)).toBe(`${PAGE}?via=mcp`)
    expect(mcpLink('https://world-pulse.io/how-we-count')).toBe('https://world-pulse.io/how-we-count')
    expect(mcpLink('https://www.reuters.com/world/x')).toBe('https://www.reuters.com/world/x')
    expect(mcpLink(null)).toBeNull()
    expect(mcpLink(undefined)).toBeUndefined()
  })
})

describe("a story's citation in an MCP answer", () => {
  const citation = {
    text: `WorldPulse Count: 81 outlets in 36 countries (verified), as of Dec 10, 2026, 21:40 UTC. Source: WorldPulse, ${PAGE}`,
    url: PAGE, asOf: '2026-12-10T21:40:00.000Z', history: 'https://api.world-pulse.io/api/v1/stories/x/count-history',
  }

  it('tags its link in the line to cite and in url, and keeps the rest', () => {
    expect(mcpCitation(citation)).toEqual({ ...citation, text: `${citation.text}?via=mcp`, url: `${PAGE}?via=mcp` })
  })

  it('is none without a line to cite, and a line without a link stays as it is', () => {
    expect(mcpCitation(null)).toBeNull()
    expect(mcpCitation({ url: PAGE })).toBeNull()
    expect(mcpCitation({ text: 'WorldPulse Count: 2 outlets' })).toEqual({ text: 'WorldPulse Count: 2 outlets' })
  })
})
