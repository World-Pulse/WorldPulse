/**
 * The topic pages, /c/<topic>: their names and descriptions, the report category each shows, and which are listed in
 * the sitemap (Dec 14, 2026). Shared by the page and app/sitemap.ts.
 */

export interface TopicMeta { label: string; icon: string; description: string; color: string }

export const TOPIC_META: Record<string, TopicMeta> = {
  breaking:   { label: 'Breaking News',  icon: '🚨', description: 'Real-time breaking news verified across multiple sources', color: '#ff3b5c' },
  conflict:   { label: 'Conflict',       icon: '⚔️', description: 'Global conflict zones, military operations, and peace negotiations', color: '#ff3b5c' },
  markets:    { label: 'Markets',        icon: '📈', description: 'Financial markets, economic signals, and global trade', color: '#f5a623' },
  climate:    { label: 'Climate',        icon: '🌡️', description: 'Climate events, policy, scientific data, and environmental signals', color: '#00e676' },
  health:     { label: 'Health',         icon: '🏥', description: 'WHO alerts, disease outbreaks, and global health policy', color: '#00d4ff' },
  technology: { label: 'Technology',     icon: '💻', description: 'AI governance, tech regulation, cybersecurity, and digital policy', color: '#a855f7' },
  politics:   { label: 'Politics',       icon: '🏛️', description: 'Elections, governance, geopolitics, and international relations', color: '#f5a623' },
  culture:    { label: 'Culture',        icon: '🎭', description: 'Art, society, sports, and cultural movements worldwide', color: '#00d4ff' },
  geopolitics:{ label: 'Geopolitics',    icon: '🌐', description: 'International relations, diplomacy, and global power dynamics', color: '#f5a623' },
  economy:    { label: 'Economy',        icon: '💰', description: 'Global economics, trade, inflation, and fiscal policy', color: '#f5a623' },
  science:    { label: 'Science',        icon: '🔬', description: 'Scientific discoveries, research, and academic breakthroughs', color: '#00d4ff' },
  elections:  { label: 'Elections',      icon: '🗳️', description: 'Electoral events, voter rights, and democratic processes', color: '#00d4ff' },
  disaster:   { label: 'Disaster',       icon: '🌊', description: 'Natural disasters, emergency response, and humanitarian crises', color: '#ff3b5c' },
  security:   { label: 'Security',       icon: '🔒', description: 'Cybersecurity, national security, and intelligence signals', color: '#f97316' },
  space:      { label: 'Space',          icon: '🛰️', description: 'Launches, satellites, space weather, and space policy', color: '#a855f7' },
  sports:     { label: 'Sports',         icon: '🏅', description: 'Major sporting events and the politics and business around them', color: '#00e676' },
}

/** The report category a topic page shows (markets and politics show economy and elections) */
export const TOPIC_CATEGORY: Record<string, string> = {
  breaking: 'breaking', conflict: 'conflict', markets: 'economy', climate: 'climate', health: 'health',
  technology: 'technology', politics: 'elections', culture: 'culture', geopolitics: 'geopolitics', economy: 'economy',
  science: 'science', elections: 'elections', disaster: 'disaster', security: 'security', space: 'space', sports: 'sports',
}

/** The topic pages in the sitemap: one per category (not markets or politics, which show economy's and elections' reports) */
export const SITEMAP_TOPICS = Object.keys(TOPIC_CATEGORY).filter(slug => slug !== 'markets' && slug !== 'politics')
