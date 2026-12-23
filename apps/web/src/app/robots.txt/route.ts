import { robotsText } from '@/lib/robots-text'

/**
 * world-pulse.io/robots.txt: the rules and the Content-Signal line are in
 * lib/robots-text.ts (why each is there, from Oct 11, 2026). Served as plain
 * text since Dec 10, 2026, because Next's robots.ts can't add a line of its
 * own; the headers are the ones robots.ts sent.
 */
export function GET(): Response {
  return new Response(robotsText(), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
    },
  })
}
