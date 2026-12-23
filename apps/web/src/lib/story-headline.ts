/**
 * The headline a story's page leads with (Dec 12, 2026; an outside review Devon passed on: the page the Princess Diana
 * "revenge dress" story's citation names, its first verified report, still said the dress "returns to auction" days
 * after it sold, and its newest reports lead with the buyer's plans. Devon, 5:14 PM: "Keep the canonical URL and
 * citation. For this story, lead with the verified sale. Put the buyer's plans under 'Latest update' and keep the
 * auction announcement in the timeline. Before making this a sitewide rule, test that a follow-up can't replace the
 * headline describing the main event.").
 *
 * On a story's one page (its canonical page: the one its citation, the sitemap and search engines name), the headline
 * pinned for it by hand (GET /api/v1/stories/:id headline, apps/api/src/lib/story-headlines.ts) or, from Dec 13, 2026,
 * chosen by the rule (apps/api/src/lib/main-headline.ts: the one most of its reports agree on, never a follow-up, in
 * English when two or more are), with that report's summary, and its latest headline (latest: the story list's) under
 * "Latest update" when that says something else. Every other page, and every story whose page keeps its own headline
 * (the API gives none), keeps its own report's headline. The address and the citation stay; the first report stays in
 * the timeline, and as alternativeHeadline in the structured data.
 */

export interface StoryHeadline {
  /** What the page leads with */
  headline: string
  /** The page's own report's headline, when the page leads with the pinned one */
  original: string | null
  /** The pinned report's summary, to go under the headline in place of the page's own */
  summary: string | null
  /** The story's latest headline, for "Latest update", when the page leads with the pinned one and it says something else */
  latest: { id: string; title: string } | null
}

type Pinned = { id: string; title: string; summary?: string | null }

/** Two headlines that say the same, case and punctuation aside */
function sameWords(a: string, b: string): boolean {
  const norm = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ' ').trim()
  return norm(a) === norm(b)
}

export function storyHeadline(
  page: { id: string; title: string },
  canonicalId: string | null | undefined,
  story: { headline?: Pinned | null; latest?: { id: string; title: string } | null } | null | undefined,
): StoryHeadline {
  const own: StoryHeadline = { headline: page.title, original: null, summary: null, latest: null }
  const h = story?.headline
  if (!h || typeof h.title !== 'string' || !h.title.trim()) return own
  if (!canonicalId || canonicalId !== page.id || h.id === page.id) return own
  if (sameWords(h.title, page.title)) return own
  const headline = h.title.trim()
  const l = story?.latest
  const latest = l && typeof l.title === 'string' && l.title.trim() && l.id !== h.id && l.id !== page.id
    && !sameWords(l.title, headline) && !sameWords(l.title, page.title)
    ? { id: l.id, title: l.title.trim() }
    : null
  return { headline, original: page.title, summary: typeof h.summary === 'string' && h.summary.trim() ? h.summary.trim() : null, latest }
}
