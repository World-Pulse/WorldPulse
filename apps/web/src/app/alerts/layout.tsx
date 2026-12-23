import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/page-metadata'

// The page is a client component, so its title, description and address live here (Dec 14, 2026: it had the home
// page's title and no address of its own, so search engines and AI readers took it for a copy of the home page)
export const metadata: Metadata = pageMetadata({
  path: '/alerts',
  title: 'Alerts',
  description: 'Free alerts: an email when the news you follow is reported, or once several independent outlets have verified it.',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
