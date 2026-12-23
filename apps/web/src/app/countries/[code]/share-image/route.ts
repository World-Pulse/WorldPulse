import { countryCardImage } from '@/lib/country-card-image'

// The picture a shared country page shows (lib/country-card.ts), redrawn at most every 10 minutes
// Named in the page's metadata with the hour (lib/page-metadata.ts, changingPicture), so X and the rest fetch it
// afresh (Nov 29, 2026); its old addresses (opengraph-image, twitter-image) lead here (next.config.mjs).
export const revalidate = 600

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  return countryCardImage(code)
}
