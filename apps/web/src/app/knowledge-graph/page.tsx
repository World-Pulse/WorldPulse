import { cachedFetch } from '@/lib/server-fetch'
import KnowledgeGraphView from './KnowledgeGraphView'
import { ENTITY_ID_RE, type EntityProfile, type GraphStats, type TrendingEntity } from './kg-data'

const API_BASE = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

/**
 * The knowledge graph, built on the server (Dec 14, 2026). Every entity's page links here with ?entity=<id>, and AI
 * bots followed those links 16,868 times on Dec 5-14, but the page was built in the browser, so they got the same
 * frame each time ("Loading trending entities...") with nothing about the entity. Now the entity's activity, the
 * entities named with it most and the stories naming it are in the page itself; without ?entity= it opens the
 * entity trending most. Anything the API doesn't answer within a few seconds is left to the view to fetch.
 */
async function load<T>(path: string, ttlMs: number, pick: (body: unknown) => T | null): Promise<T | null> {
  try {
    const res = await cachedFetch(`${API_BASE}${path}`, ttlMs, 4_000)
    if (!res.ok) return null
    return pick(await res.json())
  } catch {
    return null
  }
}

const loadProfile = (id: string) =>
  load<EntityProfile>(`/api/v1/knowledge-graph/entities/${encodeURIComponent(id)}/profile`, 120_000, body => {
    const data = (body as { data?: EntityProfile } | null)?.data
    return data?.entity?.id && Array.isArray(data.connections) ? data : null
  })

export default async function KnowledgeGraphPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const asked = typeof params.entity === 'string' && ENTITY_ID_RE.test(params.entity) ? params.entity : null
  const [stats, trending, askedProfile] = await Promise.all([
    load<GraphStats>('/api/v1/knowledge-graph/stats', 300_000, body => {
      const s = body as GraphStats | null
      return s?.entities && s?.edges ? s : null
    }),
    load<TrendingEntity[]>('/api/v1/knowledge-graph/trending?limit=15', 300_000, body => {
      const t = (body as { trending?: unknown } | null)?.trending
      return Array.isArray(t) ? t as TrendingEntity[] : null
    }),
    asked ? loadProfile(asked) : Promise.resolve(null),
  ])
  // With no entity asked for, the one trending most, so the page opens on a graph and not an empty panel
  const featured = !asked && trending?.[0]?.entity?.id ? await loadProfile(trending[0].entity.id) : null
  return (
    <KnowledgeGraphView
      stats={stats}
      trending={trending}
      profile={askedProfile ?? featured}
      askedId={asked}
      featured={!asked && !!featured}
    />
  )
}
