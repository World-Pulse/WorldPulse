/**
 * When a finished week's report was counted (Dec 28, 2026; Devon, 12:37 AM: "Yes"). A past week's report, the
 * under-reported crises' and the week's top stories', is counted again from the reports as WorldPulse holds them, so a
 * correction made later (a report moved to its right country or story) changes it: Week 49's Sudan went from 101 outlets
 * to 98 on Dec 27 with nothing on the page saying so, and an AI answer check took the older figure, right when it was
 * read, for an error. The page now says when it was counted and why it can change, and its structured data gives the
 * time as dateModified.
 */

/** "Dec 27, 2026, 11:35 UTC"; null for a time that isn't one */
export function utcTime(at: string | null | undefined): string | null {
  const t = new Date(String(at ?? ''))
  if (!at || Number.isNaN(t.getTime())) return null
  const month = t.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
  const hh = String(t.getUTCHours()).padStart(2, '0')
  const mm = String(t.getUTCMinutes()).padStart(2, '0')
  return `${month} ${t.getUTCDate()}, ${t.getUTCFullYear()}, ${hh}:${mm} UTC`
}

/** The note under a finished week's citation line; null without a time */
export function recountNote(at: string | null | undefined): string | null {
  const when = utcTime(at)
  if (!when) return null
  return `Counted ${when}, from the reports as WorldPulse holds them then. A past week is counted again as reports are `
    + 'corrected (a report moved to its right country or story), so its figures can change: quote them with this time.'
}

/** dateModified for a report's structured data: the time it was counted, when it is one */
export function countedAt(at: string | null | undefined): { dateModified: string } | Record<string, never> {
  const t = new Date(String(at ?? ''))
  return at && !Number.isNaN(t.getTime()) ? { dateModified: t.toISOString() } : {}
}
