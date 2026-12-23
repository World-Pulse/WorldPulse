/**
 * /ai (Nov 21, 2026): WorldPulse's MCP server step by step in Claude, ChatGPT, Gemini and other apps, for readers
 * (the developer page has the full tool list). Its tool count and smaller sets are the server's, and every
 * address it gives is the one the server answers on.
 */
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('next/navigation', () => ({ usePathname: () => '/ai', useRouter: () => ({ push: vi.fn() }) }))

const { default: UseInAiPage, metadata } = await import('@/app/ai/page')
const { default: sitemap } = await import('@/app/sitemap')
const { GET } = await import('@/app/llms.txt/route')

const read = (...p: string[]) => readFileSync(join(__dirname, '..', ...p), 'utf8')
const source = read('app', 'ai', 'page.tsx')
const developers = read('app', 'developers', 'page.tsx')
const server = readFileSync(join(__dirname, '..', '..', '..', 'api', 'src', 'routes', 'mcp.ts'), 'utf8')

describe('the page', () => {
  const html = renderToStaticMarkup(<UseInAiPage />)

  it('gives the address to add, and a section for each assistant', () => {
    expect(html).toContain('https://api.world-pulse.io/mcp')
    for (const id of ['address', 'claude', 'chatgpt', 'gemini', 'grok', 'copilot', 'le-chat', 'ask', 'other', 'fewer', 'what']) expect(html).toContain(`id="${id}"`)
    expect(String(metadata.title)).toMatch(/Use WorldPulse in Claude, ChatGPT or Gemini/)
  })

  it("gives each app's own steps and help page", () => {
    // support.claude.com 11175166
    for (const s of ['Customize', 'Add custom connector', 'No sign in', 'Free allows one custom connector']) expect(html).toContain(s)
    // help.openai.com 12584461
    for (const s of ['https://chatgpt.com/plugins', 'Add custom MCP server', 'No authentication', 'Create as a plugin']) expect(html).toContain(s)
    // support.google.com/gemini 17209137
    for (const s of ['Connected Apps', 'Add a custom app', 'in the US']) expect(html).toContain(s)
    expect(html).toContain('href="https://support.claude.com/en/articles/11175166')
    expect(html).toContain('href="https://help.openai.com/en/articles/12584461"')
    expect(html).toContain('href="https://support.google.com/gemini/answer/17209137"')
  })

  it('has Grok and Le Chat as their own cards, and Perplexity and Copilot Studio with the other apps (Nov 22, 2026)', () => {
    // docs.x.ai/grok/connectors
    for (const s of ['https://grok.com/connectors', 'New Connector', 'Custom']) expect(html).toContain(s)
    expect(html).toContain('href="https://docs.x.ai/grok/connectors"')
    // help.mistral.ai 393572
    for (const s of ['Custom MCP Connector', 'Connection server']) expect(html).toContain(s)
    expect(html).toContain('href="https://help.mistral.ai/en/articles/393572-configuring-a-custom-connector"')
    // Perplexity (Pro and Enterprise) and Microsoft Copilot Studio (Learn: connect your agent to an existing MCP server)
    for (const s of ['Perplexity', '+ Custom connector', 'Remote', 'Microsoft Copilot Studio', 'Model Context Protocol', 'Add to agent']) expect(html).toContain(s)
    expect(String(metadata.description)).toMatch(/Grok, Copilot, Le Chat, Perplexity/)
  })

  it('has Copilot as its own card, between Grok and Le Chat (Dec 16, 2026)', () => {
    // Microsoft Learn, "Set up custom federated connectors": the admin center's MCP connector, No Auth, Sources in Copilot Chat
    for (const s of ['https://admin.microsoft.com', 'Created by your org', 'Connect to MCP server', 'Base URL', 'no registration ID', 'Deploy to all users', 'Sources', 'personal Microsoft account']) expect(html).toContain(s)
    expect(html).toContain('href="https://learn.microsoft.com/en-us/microsoft-365/copilot/connectors/set-up-custom-federated-connectors"')
    const at = (id: string) => html.indexOf(`id="${id}"`)
    expect(at('grok')).toBeLessThan(at('copilot'))
    expect(at('copilot')).toBeLessThan(at('le-chat'))
  })

  it('gives the same commands as the developer page, and Gemini CLI and VS Code', () => {
    expect(source).toContain('claude mcp add --transport http worldpulse ${MCP_URL}')
    expect(developers).toContain('claude mcp add --transport http worldpulse https://api.world-pulse.io/mcp')
    expect(source).toContain('gemini mcp add --transport http worldpulse ${MCP_URL}')
    expect(source).toContain(`code --add-mcp '{"name":"worldpulse","type":"http","url":"\${MCP_URL}"}'`)
    expect(source).toContain('{"mcpServers":{"worldpulse":{"url":"${MCP_URL}"}}}')
  })

  it("says the server's number of tools", () => {
    const block = server.slice(server.indexOf('export const TOOLS'), server.indexOf('export const PROMPTS'))
    const served = [...block.matchAll(/^\s{4}name: '([a-z_]+)',$/gm)].length
    expect(source).toContain(`const TOOL_COUNT = ${served}`)
    expect(html).toContain(`WorldPulse has ${served} tools`)
  })

  it("lists the server's smaller sets, each the size the developer page gives", () => {
    const sizes = (src: string) => Object.fromEntries([...src.matchAll(/\{ id: '([a-z]+)', what: '[^']*?(\d+)[^']*' \}/g)].map(m => [m[1], m[2]]))
    const plans = server.slice(server.indexOf('const SET_PLANS'), server.indexOf('export const TOOL_SETS'))
    const served = [...plans.matchAll(/id: '([a-z]+)', title:/g)].map(m => m[1]).sort()
    expect(Object.keys(sizes(source)).sort()).toEqual(served)
    expect(sizes(source)).toEqual(sizes(developers))
  })

  it('gives the essentials set as the address to add, all the tools one address away, and Claude in one click (Dec 4, 2026)', () => {
    expect(source).toContain("const MCP_BASE = 'https://api.world-pulse.io/mcp'")
    expect(source).toContain('const MCP_URL = `${MCP_BASE}/essentials`')
    // the address to add, and every app's steps and commands, are the essentials set
    expect(html).toContain('https://api.world-pulse.io/mcp/essentials')
    expect(html).toContain('This address has the 28 most used tools, which answer most questions')
    expect(html).toContain('claude mcp add --transport http worldpulse https://api.world-pulse.io/mcp/essentials')
    // all 100 at the server's own address, and the other sets (the essentials not listed twice)
    expect(html).toContain('For all 100, add')
    expect(html).toContain('>https://api.world-pulse.io/mcp</code>')
    for (const id of ['news', 'places', 'outlets', 'live']) expect(html).toContain(`https://api.world-pulse.io/mcp/${id}</code>`)
    expect(html).not.toContain('https://api.world-pulse.io/mcp/essentials</code>: ')
    // Claude's custom connector install link (claude.com/docs/connectors/building/directory-vs-custom), the address percent-encoded
    expect(html).toContain('href="https://claude.ai/customize/connectors?modal=add-custom-connector&amp;connectorName=WorldPulse&amp;connectorUrl=https%3A%2F%2Fapi.world-pulse.io%2Fmcp%2Fessentials"')
    expect(html).toContain('Add WorldPulse to Claude')
  })

  it('is found from the sitemap, llms.txt and the developer page', async () => {
    expect((await sitemap()).some(p => p.url.endsWith('/ai'))).toBe(true)
    expect(await GET().text()).toContain('https://world-pulse.io/ai')
    expect(developers).toContain('<Link href="/ai"')
  })
})
