import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/page-metadata'

// The page is a client component, so its title, description and address for
// search engines and share previews live here (plan G2, Oct 11, 2026)
export const metadata: Metadata = pageMetadata({
  path: '/pricing',
  title: 'Pricing',
  description: 'WorldPulse is free to read, and free for personal, research, education and non-profit use. Pro, $12 a month, adds a bigger API budget, commercial use and priority support. Data licenses for building on it at scale.',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
