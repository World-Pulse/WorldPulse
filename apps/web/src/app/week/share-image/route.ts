import { weekCardImage } from '@/lib/week-card-image'

// The picture a shared world-pulse.io/week link shows: the week under way's top verified stories
// (lib/week-card.ts). Drawn when asked, not at build time (the build has no API).
// Named in the page's metadata with the hour (lib/page-metadata.ts, changingPicture), so X and the rest fetch it
// afresh (Nov 29, 2026); its old addresses (opengraph-image, twitter-image) lead here (next.config.mjs).
export const dynamic = 'force-dynamic'

export async function GET() {
  return weekCardImage()
}
