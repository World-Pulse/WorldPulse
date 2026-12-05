import { mapCardImage } from '@/lib/map-card-image'

// The picture a shared world-pulse.io/map link shows: the day's verified stories and outlets (lib/map-card.tsx,
// plan M29). Drawn when asked, not at build time.
// Named in the page's metadata with the hour (lib/page-metadata.ts, changingPicture), so X and the rest fetch it
// afresh (Nov 29, 2026); its old addresses (opengraph-image, twitter-image) lead here (next.config.mjs).
export const dynamic = 'force-dynamic'

export async function GET() {
  return mapCardImage()
}
