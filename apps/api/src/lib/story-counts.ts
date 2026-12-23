/**
 * A story's counts, as GET /stories/outlets gives them (routes/stories.ts countStories): its reports, whether one is
 * verified, its first and newest report, the outlets (websites) in its last two days and since it began, and its one
 * page for search engines. Moved here on Dec 8, 2026 so the running story totals (lib/story-totals.ts) count with
 * the very same SQL. Since Dec 15, 2026 the live count asks by story too (storyKeyCountsSql: each story counted
 * once, however many of its reports are asked); storyCountsSql asks by report, for the tests.
 */
import { EVENT_TEMPLATE_SQL } from './story-list'
import { inCountedWindow } from './story-window'

/** An article link's website, for Postgres (bound as values: a "?" in knex's SQL is a placeholder) */
export const HOST_PATTERN = '^https?://([^/:?#]+)'
export const WWW_PATTERN = '^www\\.'

/** The columns the counts give, one row per asked report (or story) */
export const STORY_COUNTS_COLUMNS =
  'a.id::text AS id, a.story_key::text AS story_id, f.size, f.verified, f.first_at, f.newest, o.outlets, o.hosts, o.outlets_all,\n' +
  '              c.canonical_id'

/**
 * The counts' FROM part, over a CTE `asked` (id, story_key): the story's reports, whether one is verified, first and
 * newest (f); the outlets of its last two days, those outlets, and its outlets since it began (o); its first verified
 * report whose headline isn't an event template (c). Six bindings after the CTE's: HOST_PATTERN, WWW_PATTERN three
 * times, then EVENT_TEMPLATE_SQL (storyCountsBindings).
 */
export function storyCountsFrom(hasStories: boolean): string {
  const inStory = hasStories ? '(m.story_id = a.story_key OR m.id = a.story_key)' : 'm.id = a.story_key'
  return `FROM asked a
         CROSS JOIN LATERAL (
           SELECT count(*)::int AS size, bool_or(m.status = 'verified') AS verified,
                  min(m.created_at) AS first_at, max(m.created_at) AS newest
             FROM signals m
            WHERE ${inStory} AND m.status IN ('verified', 'pending')
         ) f
         CROSS JOIN LATERAL (
           -- the story's last two days, as /stories/:id counts them (lib/story-window.ts)
           SELECT count(DISTINCT lower(regexp_replace(substring(link.url from ?), ?, '')))
                    FILTER (WHERE ${inCountedWindow('m.created_at', 'f.newest')})::int AS outlets,
                  COALESCE(array_agg(DISTINCT lower(regexp_replace(substring(link.url from ?), ?, '')))
                    FILTER (WHERE ${inCountedWindow('m.created_at', 'f.newest')}), '{}') AS hosts,
                  count(DISTINCT lower(regexp_replace(substring(link.url from ?), ?, '')))::int AS outlets_all
             FROM signals m CROSS JOIN LATERAL unnest(m.original_urls) AS link(url)
            WHERE ${inStory} AND m.status IN ('verified', 'pending')
         ) o
         LEFT JOIN LATERAL (
           -- the one page search engines should read for the story (Nov 8, 2026): its first verified report whose
           -- headline isn't an event template, the one the sitemap lists (storySitemap orders them the same way)
           SELECT m.id::text AS canonical_id
             FROM signals m
            WHERE ${inStory} AND m.status = 'verified'
            ORDER BY (m.title ~ ?) ASC, m.created_at ASC, m.id ASC
            LIMIT 1
         ) c ON true`
}

/** The counts of the stories of these reports (one binding: their ids), as countStories asks */
export function storyCountsSql(hasStories: boolean): string {
  const storyKey = hasStories ? 'COALESCE(s.story_id, s.id)' : 's.id'
  return `WITH asked AS (
         SELECT s.id, ${storyKey} AS story_key FROM signals s WHERE s.id = ANY(?::uuid[])
       )
       SELECT ${STORY_COUNTS_COLUMNS}
         ${storyCountsFrom(hasStories)}`
}

/** The counts of these stories (one binding: their keys, a story_id or the id of a report in no story), each once,
 *  as countStories asks (routes/stories.ts countStoryKeys); `id` and `story_id` are both the key */
export function storyKeyCountsSql(hasStories: boolean): string {
  return `WITH asked AS (
         SELECT DISTINCT u.story_key AS id, u.story_key FROM unnest(?::uuid[]) AS u(story_key)
       )
       SELECT ${STORY_COUNTS_COLUMNS}
         ${storyCountsFrom(hasStories)}`
}

/** The bindings of storyCountsFrom, after the CTE's own */
export function storyCountsBindings(): unknown[] {
  return [HOST_PATTERN, WWW_PATTERN, HOST_PATTERN, WWW_PATTERN, HOST_PATTERN, WWW_PATTERN, EVENT_TEMPLATE_SQL]
}

/** One row of the counts, as Postgres gives it */
export interface StoryCountRow {
  id: string; story_id: string; size: unknown; verified: unknown; first_at?: unknown; newest?: unknown
  outlets: unknown; hosts?: unknown; outlets_all: unknown; canonical_id?: unknown
}
