/**
 * The closest real page for an address that isn't one (Nov 29, 2026, the 404 page: Devon, "let's make it more than
 * just a basic page"). An address people guess (/about, /contact, /login), a singular for one of the site's plurals
 * (/country/US for /countries/US), a capital letter (/Map) or a typo (/pricng, /undereported) leads to the page that
 * is there. Nothing is fetched: the 404 page is asked for by every bot that guesses addresses.
 */

/** The 404 page's tab title (app/not-found.tsx, and a profile address with no account: app/[handle]/layout.tsx) */
export const NOT_FOUND_TITLE = 'Page not found — WorldPulse'

export interface PageSuggestion {
  /** The page's address, always one of the site's own (it starts with a single "/") */
  path: string
  /** What the page is, for "Did you mean …?" */
  name: string
}

/** The site's own top-level pages, matched against the address's first part */
export const KNOWN_PAGES: ReadonlyArray<PageSuggestion> = [
  { path: '/map', name: 'the live map' },
  { path: '/briefing', name: 'the daily briefing' },
  { path: '/briefings', name: 'the briefings' },
  { path: '/week', name: 'this week’s top stories' },
  { path: '/under-reported', name: 'the under-reported crises' },
  { path: '/check', name: 'Check a link' },
  { path: '/entities', name: 'who’s in the news' },
  { path: '/countries', name: 'the countries' },
  { path: '/how-we-count', name: 'How we count' },
  { path: '/about', name: 'About WorldPulse' },
  { path: '/ai', name: 'WorldPulse in AI assistants' },
  { path: '/help', name: 'Help & FAQ' },
  { path: '/pricing', name: 'Pricing' },
  { path: '/developers', name: 'the API for developers' },
  { path: '/privacy', name: 'the privacy policy' },
  { path: '/terms', name: 'the terms of use' },
  { path: '/sources', name: 'the sources we read' },
  { path: '/cameras', name: 'the live cameras' },
  { path: '/maritime', name: 'Maritime' },
  { path: '/finance', name: 'Finance' },
  { path: '/explore', name: 'Explore' },
  { path: '/claims', name: 'the claims' },
  { path: '/search', name: 'Search' },
  { path: '/alerts', name: 'Alerts' },
  { path: '/status', name: 'the system status' },
  { path: '/knowledge-graph', name: 'the knowledge graph' },
  { path: '/sanctions', name: 'Sanctions' },
  { path: '/internet-outages', name: 'Internet outages' },
  { path: '/cyber-threats', name: 'Cyber threats' },
  { path: '/undersea-cables', name: 'Undersea cables' },
  { path: '/space-weather', name: 'Space weather' },
  { path: '/governance', name: 'Governance' },
  { path: '/food-security', name: 'Food security' },
  { path: '/water-security', name: 'Water security' },
  { path: '/digital-rights', name: 'Digital rights' },
  { path: '/labor-rights', name: 'Labor rights' },
  { path: '/ai-infrastructure', name: 'AI infrastructure' },
  { path: '/clusters', name: 'Story clusters' },
  { path: '/communities', name: 'Communities' },
  { path: '/patents', name: 'Patents' },
  { path: '/commodities', name: 'Commodities' },
  { path: '/analytics', name: 'Analytics' },
  { path: '/settings', name: 'Settings' },
]

const FEED: PageSuggestion = { path: '/', name: 'the live feed' }

/** Addresses people guess, by their first part */
const GUESSES: Readonly<Record<string, PageSuggestion>> = {
  // (the About page since Dec 7, 2026; How we count until then)
  'about': { path: '/about', name: 'About WorldPulse' },
  'about-us': { path: '/about', name: 'About WorldPulse' },
  'contact': { path: '/help', name: 'Help & FAQ' },
  'contact-us': { path: '/help', name: 'Help & FAQ' },
  'faq': { path: '/help', name: 'Help & FAQ' },
  'support': { path: '/help', name: 'Help & FAQ' },
  'api': { path: '/developers', name: 'the API for developers' },
  'docs': { path: '/developers', name: 'the API for developers' },
  'login': { path: '/auth/login', name: 'Sign in' },
  'signin': { path: '/auth/login', name: 'Sign in' },
  'sign-in': { path: '/auth/login', name: 'Sign in' },
  'signup': { path: '/auth/register', name: 'Join free' },
  'sign-up': { path: '/auth/register', name: 'Join free' },
  'register': { path: '/auth/register', name: 'Join free' },
  'join': { path: '/auth/register', name: 'Join free' },
  'home': FEED,
  'index': FEED,
  'feed': FEED,
  'news': FEED,
  'stories': { path: '/week', name: 'this week’s top stories' },
  'top': { path: '/week', name: 'this week’s top stories' },
  'daily': { path: '/briefing', name: 'the daily briefing' },
  'privacy-policy': { path: '/privacy', name: 'the privacy policy' },
  'tos': { path: '/terms', name: 'the terms of use' },
  'terms-of-use': { path: '/terms', name: 'the terms of use' },
  'terms-of-service': { path: '/terms', name: 'the terms of use' },
}

/** A singular for a plural whose pages hold one thing each: /country/US is /countries/US */
const PLURALS: Readonly<Record<string, string>> = {
  'signal': '/signals',
  'story': '/signals',
  'country': '/countries',
  'entity': '/entities',
}

/** A section without a page of its own, when one of its pages isn't there (a story that was taken down) */
const SECTION_HOMES: Readonly<Record<string, PageSuggestion>> = {
  'signals': FEED,
  'threads': FEED,
  'posts': FEED,
}

/** How many letters to add, take out or change to turn one word into the other */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = row
  }
  return prev[b.length]!
}

function decoded(part: string): string {
  try { return decodeURIComponent(part) } catch { return part }
}

/** The closest real page for an address that isn't one, or null when nothing is close */
export function suggestPage(pathname: string | null | undefined): PageSuggestion | null {
  const parts = (pathname ?? '').split('/').filter(Boolean)
  if (parts.length === 0) return null
  const first = decoded(parts[0]!).toLowerCase()
  const guess = GUESSES[first]
  if (guess) return guess
  const plural = PLURALS[first]
  if (plural) {
    // the rest of the address is kept as it was typed (/country/US, not /country/us)
    const rest = parts.slice(1).join('/')
    return rest ? { path: `${plural}/${rest}`, name: decoded(`${plural}/${rest}`) } : KNOWN_PAGES.find(p => p.path === plural) ?? FEED
  }
  const exact = KNOWN_PAGES.find(p => p.path.slice(1) === first)
  if (exact) {
    // /Map is /map; a page inside a section that isn't there (/countries/XX) leads to the section
    return exact
  }
  const home = SECTION_HOMES[first]
  if (home) return home
  // a typo in a top-level page's name: within one letter in four (/pricng, /undereported; not /cat for /ai)
  const most = Math.max(1, Math.floor(first.length / 4))
  let best: { page: PageSuggestion; d: number } | null = null
  for (const page of KNOWN_PAGES) {
    const d = editDistance(first, page.path.slice(1))
    if (d <= most && (!best || d < best.d)) best = { page, d }
  }
  return best?.page ?? null
}

/** Search words from an address that reads like words (/sudan-war: "sudan war"), or '' for ids and codes */
export function searchWordsFrom(pathname: string | null | undefined): string {
  const parts = (pathname ?? '').split('/').filter(Boolean)
  const last = decoded(parts[parts.length - 1] ?? '').replace(/[-_+]+/g, ' ').trim()
  return /^[\p{L} ]{3,40}$/u.test(last) && /\p{L}{3}/u.test(last) ? last : ''
}
