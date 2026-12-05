import { directoryCardImage } from '@/lib/directory-card-image'

// The picture a shared world-pulse.io/entities link shows: who was in the news this week
// (lib/directory-card.tsx). Drawn when asked, not at build time: the build has no API to read.
// Named in the page's metadata with the hour (lib/page-metadata.ts, changingPicture), so X and the rest fetch it
// afresh (Nov 29, 2026); its old addresses (opengraph-image, twitter-image) lead here (next.config.mjs).
export const dynamic = 'force-dynamic'

export async function GET() {
  return directoryCardImage()
}
