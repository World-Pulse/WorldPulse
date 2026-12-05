import type { Metadata } from 'next'
import { SITE_NAME, changingPicture } from '@/lib/page-metadata'

// The page is a client component, so its title, description and address for
// search engines and share previews live here (plan G2, Oct 11, 2026)
const title = 'Live World Map'
const description = 'Every verified event on one live map: conflicts, disasters, protests and breaking news, each with the outlets that confirm it.'

// The share picture is the map's own card (share-image/route.ts, plan M29), its address carrying the hour; a
// morning video's day (/map/day/<date>) has its own picture file, which takes the place of this one
export function generateMetadata(): Metadata {
  const image = changingPicture('/map', 'WorldPulse live world map: verified stories and outlets in the last 24 hours, the 202 countries and territories it covers, and the busiest places')
  return {
    title: `${title} — ${SITE_NAME}`,
    description,
    alternates: { canonical: '/map' },
    openGraph: { title, description, url: '/map', siteName: SITE_NAME, type: 'website', images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  }
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
