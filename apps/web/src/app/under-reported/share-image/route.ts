import { coverageGapCardImage } from '@/lib/coverage-gap-card-image'

// The picture a shared world-pulse.io/under-reported link shows: the least covered crisis of the last 7 days
// (lib/coverage-gap.ts). Drawn when asked, not at build time (the build has no API).
// Named in the page's metadata with the hour (lib/page-metadata.ts, changingPicture), so X and the rest fetch it
// afresh (Nov 29, 2026); its old addresses (opengraph-image, twitter-image) lead here (next.config.mjs).
export const dynamic = 'force-dynamic'

export async function GET() {
  return coverageGapCardImage()
}
