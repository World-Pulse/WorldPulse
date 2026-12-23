import CamerasView, { type CameraFeed } from './CamerasView'
import { initialData } from '@/lib/server-initial'

/**
 * Live public cameras, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view asks for,
 * so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got its frame with none of
 * it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function CamerasPage() {
  const page = await initialData<{ cameras: CameraFeed[]; total: number }>('/api/v1/cameras?region=global&limit=48', body => {
    const b = body as { cameras?: unknown; total?: unknown } | null
    return Array.isArray(b?.cameras) ? { cameras: b.cameras as CameraFeed[], total: Number(b.total) || b.cameras.length } : null
  })
  return <CamerasView initialCameras={page?.cameras ?? null} initialTotal={page?.total ?? 0} />
}
