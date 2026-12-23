import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/page-metadata'

// The page is a client component, so its title, description and address live here (Dec 14, 2026: it had the home
// page's title and no address of its own, so search engines and AI readers took it for a copy of the home page)
export const metadata: Metadata = pageMetadata({
  path: '/search',
  title: 'Search',
  description: 'Search WorldPulse: reports, posts, people and tags.',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
