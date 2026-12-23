import { fullStories, llmsFullText } from '@/lib/llms-full'

/**
 * world-pulse.io/llms-full.txt (Dec 7, 2026): llms.txt's guide plus every verified story of the last 48 hours,
 * newest first (lib/llms-full.ts). Kept 5 minutes like the news sitemap; a minute when the API couldn't answer.
 */
export const dynamic = 'force-dynamic'

const API_URL = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'https://api.world-pulse.io'

export async function GET(): Promise<Response> {
  const stories = await fullStories(API_URL)
  return new Response(llmsFullText(stories), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': stories.length > 0 ? 'public, max-age=300' : 'public, max-age=60',
    },
  })
}
