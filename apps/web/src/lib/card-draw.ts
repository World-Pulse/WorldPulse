import type { ImageResponse } from 'next/og'

/**
 * A share picture drawn before it is sent (Nov 29, 2026). The renderer can fail partway through on words it can't
 * shape (lib/drawable.ts), and once sending has begun that can't be caught: the reader's app got half a picture and
 * nginx answered 502. Drawn here first, a failure is caught, and `plain` draws the picture again without such words.
 */
export async function drawnFirst(make: () => ImageResponse, plain: () => ImageResponse): Promise<Response> {
  try {
    return await settle(make())
  } catch {
    return settle(plain())
  }
}

async function settle(res: ImageResponse): Promise<Response> {
  const body = await res.arrayBuffer()
  return new Response(body, { status: res.status, headers: res.headers })
}
