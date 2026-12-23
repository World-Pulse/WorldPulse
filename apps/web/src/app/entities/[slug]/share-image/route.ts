import { entityCardImage } from '@/lib/entity-card-image'

// The picture a shared entity page shows (lib/entity-card.tsx), redrawn at most every 10 minutes: the counts and
// the top story change.
// Named in the page's metadata with the hour (lib/page-metadata.ts, changingPicture), so X and the rest fetch it
// afresh (Nov 29, 2026); its old addresses (opengraph-image, twitter-image) lead here (next.config.mjs).
export const revalidate = 600

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return entityCardImage(slug)
}
