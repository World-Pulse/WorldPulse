import { storyCardImage } from '@/lib/story-card-image'

// The picture a shared story link shows (plan G3, lib/story-card.tsx), redrawn at most every 10 minutes:
// verification and outlet counts change.
// Named in the page's metadata with the hour (lib/page-metadata.ts, changingPicture), so X and the rest fetch it
// afresh (Nov 29, 2026); its old addresses (opengraph-image, twitter-image) lead here (next.config.mjs).
export const revalidate = 600

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return storyCardImage(id)
}
