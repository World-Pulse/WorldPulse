import { countryLink } from '@/lib/story-links'

/**
 * Helpers for the entity pages (world-pulse.io/entities/<name>-<id>), kept out of the page file: Next.js lets a page
 * export only its own fields.
 */

/** The public address of the entity's data (the server's own route to the API is another) */
const PUBLIC_API = 'https://api.world-pulse.io'

/** The page's data as JSON, linked from its head for agents and AI crawlers (Dec 17, 2026; Devon's item 5) */
export const entityJsonUrl = (id: string): string =>
  `${PUBLIC_API}/api/v1/knowledge-graph/entities/${encodeURIComponent(id)}/profile`

/** The places its reports are set in, as links to their country pages; unknown codes and empty counts left out */
export function placeLinks(countries: Array<{ code: string; n: number }> | undefined | null): Array<{ href: string; label: string; n: number }> {
  return (countries ?? []).flatMap(c => {
    const link = countryLink(c?.code)
    return link && Number(c.n) > 0 ? [{ href: link.href, label: link.label, n: Number(c.n) }] : []
  })
}
