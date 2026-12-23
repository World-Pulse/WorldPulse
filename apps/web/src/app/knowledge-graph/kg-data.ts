/**
 * The knowledge graph page's data, as the API gives it, and the small helpers its server page and its view share
 * (Dec 14, 2026: the page is built on the server, so an entity opened from its own page, /knowledge-graph?entity=…,
 * reaches readers and AI crawlers with its connections and stories in the page)
 */

export interface EntityNode {
  id: string
  type: string
  canonical_name: string
  aliases: string[]
  first_seen: string
  last_seen: string
  mention_count: number
  /** How many reports name it in all (the API's links table, Dec 2, 2026) */
  report_count?: number
}

export interface TrendingEntity {
  entity: EntityNode
  /** Reports in the window against the window before (null: too few before to compare) */
  spike_ratio: number | null
  recent_mentions: number
  previous_mentions?: number
  is_new?: boolean
  daily_avg: number
}

export interface GraphStats {
  entities: { total: number; total_mentions: number; last_updated: string; by_type: Record<string, number> }
  edges: { total: number; avg_weight: string; by_predicate: Record<string, number> }
  generated_at: string
}

/** A story naming the entity (GET /knowledge-graph/entities/:id/profile, lib/story-list.ts on the API) */
export interface ProfileStory {
  id: string
  leadId: string
  title: string
  category: string | null
  place: string | null
  severity: string
  size: number
  outlets: string[]
  /** Websites that reported it in its last two days */
  outletCount: number
  /** How many countries those websites are from */
  countries: number
  updatedAt: string
}

/** An entity's profile: its activity, the stories naming it and the entities named with it most (30 days) */
export interface EntityProfile {
  entity: { id: string; type: string; name: string; firstSeen: string | null; lastSeen: string | null }
  activity: { last24h: number; previous24h: number; last7d: number; daily: Array<{ day: string; n: number }> }
  stories: ProfileStory[]
  latest: Array<{ id: string; title: string; category: string | null; severity: string | null; place: string | null; verified: boolean; createdAt: string }>
  connections: Array<{ id: string; type: string; name: string; shared: number }>
}

/** An entity id as the API makes them */
export const ENTITY_ID_RE = /^[A-Za-z0-9_-]{4,64}$/

export const TYPE_ICON: Record<string, string> = {
  person: '\u{1F464}',
  organisation: '\u{1F3DB}',
  location: '\u{1F4CD}',
  event: '\u{26A1}',
  weapon_system: '\u{1F6E1}',
  legislation: '\u{1F4DC}',
  commodity: '\u{1F4E6}',
  technology: '\u{1F4BB}',
}

/** One of a type, and many (the counts by type) */
export const TYPE_NAME: Record<string, [string, string]> = {
  person: ['person', 'People'],
  organisation: ['organisation', 'Organisations'],
  location: ['place', 'Places'],
  event: ['event', 'Events'],
  weapon_system: ['weapon system', 'Weapon systems'],
  legislation: ['law', 'Laws'],
  commodity: ['commodity', 'Commodities'],
  technology: ['technology', 'Technologies'],
}

export const TYPE_CHIP: Record<string, string> = {
  person: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  organisation: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  location: 'bg-green-500/15 text-green-300 border-green-500/30',
  event: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
  weapon_system: 'bg-red-500/15 text-red-300 border-red-500/30',
  legislation: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  commodity: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  technology: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
}

/** The bar colour of a connection, by its type (the graph's colours, components/knowledge-graph/ForceGraph.tsx) */
export const TYPE_BAR: Record<string, string> = {
  person: 'bg-blue-500/60',
  organisation: 'bg-purple-500/60',
  location: 'bg-green-500/60',
  event: 'bg-yellow-500/60',
  weapon_system: 'bg-red-500/60',
  legislation: 'bg-cyan-500/60',
  commodity: 'bg-orange-500/60',
  technology: 'bg-indigo-500/60',
}

export const typeIcon = (type: string): string => TYPE_ICON[type] ?? '\u{1F539}'
export const typeName = (type: string): string => TYPE_NAME[type]?.[0] ?? type.replace(/_/g, ' ')
export const typePlural = (type: string): string => TYPE_NAME[type]?.[1] ?? type.replace(/_/g, ' ')
export const typeChip = (type: string): string => TYPE_CHIP[type] ?? 'bg-gray-800 text-gray-300 border-gray-700'
export const typeBar = (type: string): string => TYPE_BAR[type] ?? 'bg-gray-500/60'

/**
 * The aliases worth showing a reader (Dec 14, 2026). The name extraction keeps phrases it caught around a name as
 * aliases ("Group Says Ukraine", "Black Sea Ukraine", "April Despite Ukrainian" for Ukraine), so a phrase holding the
 * name or a word of it, with other words, is left out; a shorter form of the name ("Trump") and a different name
 * ("US") stay
 */
export function readableAliases(name: string, aliases: string[] | null | undefined, max = 6): string[] {
  const n = name.trim().toLowerCase()
  const stems = n.split(/\s+/).filter(w => w.length >= 4).map(w => w.slice(0, 5))
  const out: string[] = []
  for (const a of aliases ?? []) {
    const shown = a.trim()
    const l = shown.toLowerCase()
    if (!shown || l === n || out.some(o => o.toLowerCase() === l)) continue
    const words = l.split(/\s+/)
    const holdsName = l.includes(n) || words.some(w => stems.some(s => w.startsWith(s)))
    if ((holdsName && words.length > 1 && !n.includes(l)) || words.length > 4) continue
    out.push(shown)
    if (out.length >= max) break
  }
  return out
}

/** This page with an entity open: a real address, so it can be shared, and read by crawlers */
export const graphHref = (id: string): string => `/knowledge-graph?entity=${encodeURIComponent(id)}`

/** "1.7M", "26.3K", "812" */
export function compact(n: number): string {
  if (!Number.isFinite(n)) return '0'
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`
  if (n >= 1e4) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K`
  return n.toLocaleString('en-US')
}

/** How the last 24 hours compare with the 24 before, in words; null when there's nothing to compare with */
export function dayChange(now: number, before: number): string | null {
  if (!before || before < 5) return null
  const pct = Math.round((now / before - 1) * 100)
  if (pct === 0) return 'the same as the day before'
  return `${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}% on the day before`
}

/** "3h ago", "12d ago"; empty for no time */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return ''
  const h = Math.floor((now - t) / 3_600_000)
  if (h < 1) return 'just now'
  if (h < 48) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

/**
 * The graph drawn from a profile: the entity in the middle and the entities named with it most, each line as heavy
 * as the reports they share. The middle is drawn biggest (the graph sizes nodes by mention_count)
 */
export function starGraph(p: EntityProfile, max = 12) {
  const links = p.connections.slice(0, max)
  const top = Math.max(1, ...links.map(c => c.shared))
  return {
    nodes: [
      { id: p.entity.id, type: p.entity.type, canonical_name: p.entity.name, mention_count: top * 4 },
      ...links.map(c => ({ id: c.id, type: c.type, canonical_name: c.name, mention_count: c.shared })),
    ],
    // The graph draws a line 1.5 + weight px wide: 1.8 px for the fewest shared reports to 4.2 px for the most
    edges: links.map(c => ({
      id: `${p.entity.id}~${c.id}`, source: p.entity.id, target: c.id, predicate: 'named together',
      weight: Math.round((0.3 + 2.7 * (c.shared / top)) * 100) / 100,
    })),
  }
}
