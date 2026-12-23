import { LLMS_TEXT } from '@/lib/llms-text'

/**
 * world-pulse.io/llms.txt (plan G16 slice 5, Oct 19, 2026): a plain-text
 * guide for AI assistants (the llms.txt convention): what WorldPulse is, how
 * "verified" is decided, and where the stories, feeds and API are. Without
 * this file the address fell through to the profile page ([handle]).
 */

export function GET(): Response {
  return new Response(LLMS_TEXT, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
