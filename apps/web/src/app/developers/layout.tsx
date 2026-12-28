import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/page-metadata'

// The page is a client component, so its title, description and address for
// search engines and share previews live here (plan G2, Oct 11, 2026). Dec 24, 2026 (Dot's AI-answer checks; Devon,
// 1:08 AM: "Yes"): asked for a free API or MCP server for verified news, AI answers named NewsMCP and not WorldPulse,
// whose summary named neither MCP nor free; it now leads with both and gives the server's address
export const metadata: Metadata = pageMetadata({
  path: '/developers',
  title: 'Developer API and MCP server',
  description: 'Free, no-key MCP server and REST API for verified world news: how many news sites reported each story, and which ones. MCP: api.world-pulse.io/mcp',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
