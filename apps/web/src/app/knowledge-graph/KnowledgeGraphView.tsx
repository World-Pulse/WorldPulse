'use client'

/**
 * The knowledge graph page's view (Dec 14, 2026). It shows what page.tsx fetched on the server: the entity asked for
 * (or the one trending most), the entities named with it most in the last 30 days, the stories naming it, and what is
 * trending. Opening another entity changes the address (/knowledge-graph?entity=<id>), so every view can be shared and
 * every link is a real one a crawler can follow; the server builds the next view while this one stays on screen.
 *
 * It replaced a page built only in the browser whose entity panel listed 30 rows of "co_occurs_with → Unknown,
 * weight 1.00" and 30 connections in no order (Jakarta, Ouagadougou and Nagaland for the United States, not China,
 * Russia or Donald Trump): the connections now come from the entity's profile, most shared reports first.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { entityPath } from '@/lib/entity-links'
import { PRO_PITCH } from '@/lib/pro-plan'
import { ActivityBars } from '../entities/[slug]/ActivityBars'
import { ConnectionWhy } from '../entities/[slug]/ConnectionWhy'
import {
  ago, compact, dayChange, graphHref, starGraph, typeBar, typeChip, typeIcon, typeName, typePlural,
  type EntityNode, type EntityProfile, type GraphStats, type TrendingEntity,
} from './kg-data'

const ForceGraph = dynamic(
  () => import('../../components/knowledge-graph/ForceGraph'),
  // An empty frame the graph's size: words here would be all a reader that doesn't run the page's code gets
  { ssr: false, loading: () => <div className="h-[380px] rounded-xl border border-gray-800 bg-gray-900/40" aria-hidden="true" /> },
)

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'
const num = (n: number) => n.toLocaleString('en-US')

async function fetchJSON<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`)
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

/** A link to another entity's view: a real address, opened here without reloading the page (unless asked for a new tab) */
function EntityLink({ id, onOpen, className, children, label }: {
  id: string
  onOpen: (id: string) => void
  className?: string
  children: ReactNode
  label?: string
}) {
  return (
    <a
      href={graphHref(id)}
      aria-label={label}
      className={className}
      onClick={e => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        onOpen(id)
      }}
    >
      {children}
    </a>
  )
}

export default function KnowledgeGraphView({ stats, trending, profile, askedId, featured }: {
  stats: GraphStats | null
  trending: TrendingEntity[] | null
  profile: EntityProfile | null
  askedId: string | null
  featured: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const open = useCallback((id: string) => {
    startTransition(() => router.push(graphHref(id), { scroll: false }))
  }, [router])

  // What the server couldn't get within its few seconds, fetched here instead
  const [lateStats, setLateStats] = useState<GraphStats | null>(null)
  const [lateTrending, setLateTrending] = useState<TrendingEntity[] | null>(null)
  const [lateProfile, setLateProfile] = useState<EntityProfile | null>(null)
  const [profileFailed, setProfileFailed] = useState(false)
  useEffect(() => {
    if (!stats) void fetchJSON<GraphStats>('/api/v1/knowledge-graph/stats').then(s => { if (s?.entities) setLateStats(s) })
    if (!trending) void fetchJSON<{ trending: TrendingEntity[] }>('/api/v1/knowledge-graph/trending?limit=15').then(t => setLateTrending(t?.trending ?? []))
  }, [stats, trending])
  useEffect(() => {
    setProfileFailed(false)
    if (profile || !askedId) return
    let live = true
    void fetchJSON<{ data: EntityProfile }>(`/api/v1/knowledge-graph/entities/${encodeURIComponent(askedId)}/profile`).then(d => {
      if (!live) return
      if (d?.data?.entity) setLateProfile(d.data)
      else setProfileFailed(true)
    })
    return () => { live = false }
  }, [profile, askedId])

  const shownStats = stats ?? lateStats
  const shownTrending = trending ?? lateTrending
  const shown = profile ?? (lateProfile && lateProfile.entity.id === askedId ? lateProfile : null)

  // Opening another entity brings its panel into view (not on arrival: the page starts at the top)
  const panel = useRef<HTMLDivElement>(null)
  const lastShown = useRef(shown?.entity.id ?? null)
  useEffect(() => {
    const id = shown?.entity.id ?? null
    if (id && id !== lastShown.current) {
      lastShown.current = id
      const top = panel.current?.getBoundingClientRect().top ?? 0
      if (top < 0 || top > window.innerHeight * 0.6) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [shown?.entity.id])

  // Search, in the browser
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [results, setResults] = useState<EntityNode[] | null>(null)
  const [searching, setSearching] = useState(false)
  const search = useCallback(async () => {
    const q = query.trim()
    if (!q) return
    setSearching(true)
    const data = await fetchJSON<{ data: EntityNode[] }>(
      `/api/v1/knowledge-graph/entities?search=${encodeURIComponent(q)}${type ? `&type=${encodeURIComponent(type)}` : ''}&limit=20`,
    )
    setResults(data?.data ?? [])
    setSearching(false)
  }, [query, type])

  const types = useMemo(
    () => Object.entries(shownStats?.entities.by_type ?? {}).filter(([, n]) => n > 0).sort(([, a], [, b]) => b - a),
    [shownStats],
  )

  return (
    <main className="min-h-screen bg-gray-950 text-gray-100">
      {/* Heading, what the graph holds, and the ways in */}
      <section className="border-b border-gray-800 bg-gradient-to-r from-gray-900 via-indigo-950/30 to-gray-900">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8">
          <h1 className="text-3xl font-bold tracking-tight">Knowledge graph</h1>
          <p className="mt-2 max-w-3xl text-gray-400">
            Who is named with whom in the news: the people, places and organisations in the reports WorldPulse follows,
            and how often the same reports name them together.
          </p>
          {shownStats && (
            <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <div><dt className="inline text-gray-500">Entities </dt><dd className="inline font-semibold text-gray-100">{num(shownStats.entities.total)}</dd></div>
              <div><dt className="inline text-gray-500">Mentions </dt><dd className="inline font-semibold text-gray-100">{compact(shownStats.entities.total_mentions)}</dd></div>
              <div><dt className="inline text-gray-500">Connections </dt><dd className="inline font-semibold text-gray-100">{num(shownStats.edges.total)}</dd></div>
            </dl>
          )}
          {types.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Entities by type">
              {types.map(([t, n]) => (
                <li key={t} className={`rounded-full border px-2.5 py-0.5 text-xs ${typeChip(t)}`}>
                  {typeIcon(t)} {typePlural(t)} <span className="opacity-80">{num(n)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <a href="/knowledge-graph/explorer" className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 transition-colors">
              Open the full graph
            </a>
            <Link href="/entities" className="inline-flex items-center gap-2 rounded-lg border border-indigo-500/40 px-4 py-2 text-sm font-medium text-indigo-200 hover:bg-indigo-500/10 transition-colors">
              Who&apos;s in the news this week →
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-6 grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6 min-w-0">
          {/* Search */}
          <form
            role="search"
            className="rounded-xl border border-gray-800 bg-gray-900/50 p-4"
            onSubmit={e => { e.preventDefault(); void search() }}
          >
            <label htmlFor="kg-search" className="sr-only">Find an entity</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="kg-search"
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Find a person, place or organisation (e.g. NATO, Putin, Gaza)"
                className="flex-1 rounded-lg border border-gray-700 bg-gray-800 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-500 focus:border-indigo-500 focus:outline-none"
              />
              <select
                value={type}
                onChange={e => setType(e.target.value)}
                aria-label="Type"
                className="rounded-lg border border-gray-700 bg-gray-800 px-3 py-2.5 text-sm text-gray-300"
              >
                <option value="">All types</option>
                {(types.length ? types.map(([t]) => t) : ['person', 'location', 'organisation']).map(t => (
                  <option key={t} value={t}>{typePlural(t)}</option>
                ))}
              </select>
              <button type="submit" className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 transition">
                {searching ? 'Finding…' : 'Find'}
              </button>
            </div>
            {results && (
              results.length === 0 ? (
                <p className="mt-3 text-sm text-gray-500">Nothing by that name yet.</p>
              ) : (
                <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                  {results.map(r => (
                    <li key={r.id}>
                      <EntityLink
                        id={r.id}
                        onOpen={id => { setResults(null); open(id) }}
                        className="flex items-center gap-2 rounded-lg border border-gray-800 px-3 py-2 text-sm hover:border-indigo-500/50 hover:bg-gray-800/70 transition"
                      >
                        <span>{typeIcon(r.type)}</span>
                        <span className="flex-1 truncate font-medium">{r.canonical_name}</span>
                        <span className="text-xs text-gray-500">{compact(r.report_count ?? r.mention_count)} reports</span>
                      </EntityLink>
                    </li>
                  ))}
                </ul>
              )
            )}
          </form>

          {/* The entity */}
          <div ref={panel} aria-busy={pending} className={`scroll-mt-4 transition-opacity ${pending ? 'opacity-60' : ''}`}>
            {shown ? (
              <EntityPanel p={shown} featured={featured} onOpen={open} />
            ) : askedId && (profileFailed || profile === null) && !lateProfile ? (
              <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-6 text-sm text-gray-400">
                {profileFailed ? 'This entity could not be loaded just now. Try another, or come back in a minute.' : 'Opening the entity…'}
              </div>
            ) : (
              <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-6 text-sm text-gray-400">
                Pick an entity from the list, or find one by name, to see who it is named with.
              </div>
            )}
          </div>
        </div>

        {/* Trending */}
        <aside className="space-y-6 min-w-0">
          <section className="rounded-xl border border-gray-800 bg-gray-900/50 p-4 sm:p-5">
            <h2 className="text-base font-semibold">Trending in the last 24 hours</h2>
            <p className="mt-0.5 text-xs text-gray-500">Reports naming each, against the 24 hours before</p>
            {!shownTrending ? (
              <ol className="mt-3 space-y-1.5" aria-hidden="true">
                {Array.from({ length: 8 }, (_, i) => <li key={i} className="h-9 rounded-lg bg-gray-800/50 animate-pulse" />)}
              </ol>
            ) : shownTrending.length === 0 ? (
              <p className="mt-3 text-sm text-gray-500">Nothing stands out right now.</p>
            ) : (
              <ol className="mt-3 space-y-1">
                {shownTrending.map((t, i) => {
                  const active = shown?.entity.id === t.entity.id
                  return (
                    <li key={t.entity.id}>
                      <EntityLink
                        id={t.entity.id}
                        onOpen={open}
                        className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-sm transition ${
                          active ? 'border-indigo-500/50 bg-indigo-500/10' : 'border-transparent hover:border-gray-700 hover:bg-gray-800/60'
                        }`}
                      >
                        <span className="w-5 text-right text-xs font-semibold text-gray-600 tabular-nums">{i + 1}</span>
                        <span aria-hidden="true">{typeIcon(t.entity.type)}</span>
                        <span className="flex-1 min-w-0 truncate font-medium">{t.entity.canonical_name}</span>
                        <span className="text-right leading-tight">
                          <span className="block text-xs text-gray-300 tabular-nums">{num(t.recent_mentions)}</span>
                          {t.is_new ? (
                            <span className="block text-[10px] font-semibold text-amber-400">new</span>
                          ) : t.spike_ratio != null && t.spike_ratio >= 1.5 ? (
                            <span className="block text-[10px] font-semibold text-red-400">↑ {t.spike_ratio.toFixed(1)}×</span>
                          ) : null}
                        </span>
                      </EntityLink>
                    </li>
                  )
                })}
              </ol>
            )}
          </section>

          <section className="rounded-xl border border-gray-800 bg-gray-900/30 p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-gray-400">How the graph is made</h2>
            <p className="mt-2 text-xs leading-relaxed text-gray-500">
              Entities and relationships are extracted from WorldPulse signals using AI-powered Named Entity Recognition
              (NER) and relationship inference. Two entities are connected when the same report names both; the more
              reports name both, the stronger the connection. The graph updates as new reports come in. Trending compares
              each entity&apos;s reports in the last 24 hours with the 24 before.
            </p>
          </section>
        </aside>
      </div>

      {/* Pro */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 pb-10">
        <div className="rounded-xl border border-indigo-500/30 bg-gradient-to-r from-indigo-950/40 to-purple-950/40 p-6 text-center">
          <h2 className="text-lg font-semibold text-indigo-300 mb-2">WorldPulse Pro</h2>
          <p className="text-sm text-gray-400 mb-4">{PRO_PITCH}</p>
          <a href="/pricing#pro" className="inline-block rounded-lg bg-indigo-600 px-8 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 transition">
            Upgrade to Pro
          </a>
        </div>
      </div>
    </main>
  )
}

/** One entity: its activity, its graph, the entities named with it most, and the stories naming it */
function EntityPanel({ p, featured, onOpen }: { p: EntityProfile; featured: boolean; onOpen: (id: string) => void }) {
  const { entity, activity } = p
  const change = dayChange(activity.last24h, activity.previous24h)
  const graph = useMemo(() => starGraph(p), [p])
  const most = Math.max(1, ...p.connections.map(c => c.shared))
  return (
    <article className="rounded-xl border border-indigo-500/30 bg-gray-900/50 p-4 sm:p-6">
      {featured && <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-amber-400/90">Trending most right now</p>}
      <header className="flex flex-wrap items-start gap-3">
        <span className="text-2xl" aria-hidden="true">{typeIcon(entity.type)}</span>
        <div className="flex-1 min-w-[12rem]">
          <h2 className="text-2xl font-bold leading-tight">{entity.name}</h2>
          <p className="mt-1 text-sm text-gray-400">
            <span className={`mr-2 rounded border px-1.5 py-0.5 text-xs ${typeChip(entity.type)}`}>{typeName(entity.type)}</span>
            Named in {num(activity.last24h)} {activity.last24h === 1 ? 'report' : 'reports'} in the last 24 hours
            {change ? `, ${change}` : ''}; {num(activity.last7d)} in 7 days.
          </p>
        </div>
        <Link
          href={entityPath(entity.id, entity.name)}
          className="inline-flex items-center rounded-lg border border-indigo-500/40 px-3 py-2 text-sm font-medium text-indigo-300 hover:bg-indigo-500/10 transition"
        >
          Its page →
        </Link>
      </header>

      {activity.daily.length > 0 && (
        <div className="mt-4">
          <ActivityBars name={entity.name} daily={activity.daily} />
        </div>
      )}

      {p.connections.length > 0 ? (
        <>
          <div className="mt-5">
            <ForceGraph
              nodes={graph.nodes}
              edges={graph.edges}
              selectedNodeId={entity.id}
              onNodeClick={node => { if (node.id !== entity.id) onOpen(node.id) }}
              height={380}
              labelCount={20}
              className="rounded-xl overflow-hidden"
            />
            <p className="mt-1.5 text-[11px] text-gray-600">Thicker lines: more reports naming both. Click a circle to open it here.</p>
          </div>

          <section className="mt-6">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-400">
              Named with {entity.name} most
            </h3>
            <p className="mt-0.5 text-xs text-gray-500">Reports naming both in the last 30 days</p>
            <ol className="mt-3 space-y-3">
              {p.connections.map((c, i) => (
                <li key={c.id}>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="w-5 text-right text-xs text-gray-600 tabular-nums">{i + 1}</span>
                    <span aria-hidden="true">{typeIcon(c.type)}</span>
                    {/* flex: on touch screens the site makes links 44 px tall to tap, and the name stays centred in them */}
                    <EntityLink id={c.id} onOpen={onOpen} className="flex min-w-0 items-center font-medium text-gray-100 hover:text-indigo-300">
                      <span className="truncate">{c.name}</span>
                    </EntityLink>
                    <span className={`hidden sm:inline rounded border px-1.5 py-0.5 text-[10px] ${typeChip(c.type)}`}>{typeName(c.type)}</span>
                    <span className="ml-auto shrink-0 text-xs text-gray-300 tabular-nums">
                      {num(c.shared)} {c.shared === 1 ? 'report' : 'reports'}
                    </span>
                  </div>
                  <div className="ml-7 mt-1 h-1.5 rounded-full bg-gray-800">
                    <div className={`h-1.5 rounded-full ${typeBar(c.type)}`} style={{ width: `${Math.max(3, Math.round((c.shared / most) * 100))}%` }} />
                  </div>
                  <div className="ml-7">
                    <ConnectionWhy entityId={entity.id} otherId={c.id} names={[entity.name, c.name]} />
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </>
      ) : (
        <p className="mt-5 text-sm text-gray-500">No other entity was named with {entity.name} in the last 30 days.</p>
      )}

      {p.stories.length > 0 && (
        <section className="mt-6">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-400">Stories naming {entity.name}</h3>
          <ul className="mt-3 divide-y divide-gray-800 rounded-lg border border-gray-800">
            {p.stories.slice(0, 6).map(s => (
              <li key={s.id}>
                <Link href={`/signals/${s.leadId}`} className="block px-3 py-2.5 hover:bg-gray-800/50 transition">
                  <span className="block text-sm text-gray-100">{s.title}</span>
                  <span className="mt-0.5 block text-xs text-gray-500">
                    {num(s.outletCount)} {s.outletCount === 1 ? 'outlet' : 'outlets'}
                    {s.countries > 1 ? ` in ${s.countries} countries` : ''}
                    {s.place ? ` · ${s.place}` : ''}
                    <span suppressHydrationWarning>{s.updatedAt ? ` · updated ${ago(s.updatedAt)}` : ''}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  )
}
