/**
 * A story's share picture as a PNG response (plan G3): reads the story and
 * its outlet count from the API and draws lib/story-card.tsx. Used by
 * app/signals/[id]/opengraph-image.tsx and twitter-image.tsx.
 */

import { ImageResponse } from 'next/og'
import { CARD_SIZE, StoryCard, cardFonts, plainStoryText, storyCardText, type CardOutlets, type CardStory } from './story-card'
import { drawnFirst } from './card-draw'
import { cachedFetch } from './server-fetch'
import { storyHeadline } from './story-headline'

const API_URL = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'https://api.world-pulse.io'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The answer and its HTTP status (0 when the API couldn't be reached) */
async function getJson<T>(path: string): Promise<{ status: number; body: T | null }> {
  try {
    const res = await cachedFetch(`${API_URL}${path}`, 120_000, 8_000)
    return { status: res.status, body: res.ok ? await res.json() as T : null }
  } catch {
    return { status: 0, body: null }
  }
}

export async function storyCardImage(id: string): Promise<Response> {
  let story: CardStory | null = null
  let outlets: CardOutlets | null = null
  if (UUID_RE.test(id)) {
    const [s, o] = await Promise.all([
      getJson<{ data?: CardStory }>(`/api/v1/signals/${id}`),
      getJson<{ data?: { stories?: Record<string, CardOutlets> } }>(`/api/v1/stories/outlets?ids=${id}`),
    ])
    // The API didn't answer (down, overloaded): fail rather than draw the
    // plain card, which X, LinkedIn and the image cache would keep for a story
    // that exists (Oct 12, 2026). A story that doesn't exist gets the plain card.
    if (!s.body && s.status !== 404 && s.status !== 400) throw new Error('Story card: the API did not answer')
    story = s.body?.data?.title ? s.body.data : null
    outlets = o.body?.data?.stories?.[id] ?? null
    // the story's one page leads with its latest verified headline, and so does its picture (Dec 12, 2026;
    // lib/story-headline.ts): asked only for that page; without an answer, the report's own headline
    if (story && outlets?.canonicalId === id) {
      const d = await getJson<{ data?: { headline?: { id: string; title: string } | null } }>(`/api/v1/stories/${id}`)
      story = { ...story, title: storyHeadline({ id, title: story.title }, outlets.canonicalId, d.body?.data ?? null).headline }
    }
  }
  const fonts = await cardFonts()
  const opts = { ...CARD_SIZE, ...(fonts.length ? { fonts } : {}) }
  if (!story) return new ImageResponse(<StoryCard text={null} />, opts)
  const text = storyCardText(story, outlets)
  // drawn before it is sent, again without words it couldn't draw if it fails (lib/card-draw.ts): a headline in a
  // script the picture can't shape becomes "A report from <place>"
  return drawnFirst(
    () => new ImageResponse(<StoryCard text={text} />, opts),
    () => new ImageResponse(<StoryCard text={plainStoryText(text)} />, opts),
  )
}
