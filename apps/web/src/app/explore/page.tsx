import ExploreView, { type Signal, type Source } from './ExploreView'
import { initialData } from '@/lib/server-initial'

/**
 * Explore, built on the server (Dec 14, 2026): the default view's data is fetched here, at the address the view asks for,
 * so it is in the page itself. The page used to fetch it only in the browser, and AI crawlers got its frame with none of
 * it. Without an answer within a few seconds the view fetches it in the browser, as before
 */
export default async function ExplorePage() {
  const [signals, sources, trending] = await Promise.all([
    initialData<Signal[]>('/api/v1/feed/signals?limit=10', body => {
      const items = (body as { items?: unknown } | null)?.items
      return Array.isArray(items) ? (items as Signal[]).slice(0, 10) : null
    }),
    initialData<Source[]>('/api/v1/sources?limit=8', body => {
      const b = body as { data?: { items?: unknown }; items?: unknown } | null
      const items = b?.data?.items ?? b?.items
      // GET /sources answers database rows: trust_score is a string ("0.990")
      return Array.isArray(items)
        ? (items as Array<Source & { trust_score?: unknown }>).slice(0, 8).map(s => ({ ...s, trustScore: Number(s.trustScore ?? s.trust_score) }))
        : null
    }),
    initialData<{ topic: string; count: number }[]>('/api/v1/feed/trending?window=6h', body => {
      const items = (body as { items?: unknown } | null)?.items
      return Array.isArray(items) ? (items as { topic: string; count: number }[]).slice(0, 8) : null
    }),
  ])
  return <ExploreView initialSignals={signals} initialSources={sources} initialTrending={trending} />
}
