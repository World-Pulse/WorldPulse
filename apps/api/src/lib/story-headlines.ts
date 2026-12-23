/**
 * Story headlines pinned by hand (Dec 12, 2026; Devon, 5:14 PM, on an outside review: the page the Princess Diana
 * "revenge dress" story's citation names, its first verified report, still said the dress "returns to auction" days
 * after it sold, and its newest reports lead with the buyer's plans. "Keep the canonical URL and citation. For this
 * story, lead with the verified sale. Put the buyer's plans under 'Latest update' and keep the auction announcement in
 * the timeline. Before making this a sitewide rule, test that a follow-up can't replace the headline describing the
 * main event.").
 *
 * Story id → the verified report whose headline (and summary) its one page leads with. GET /api/v1/stories/:id gives
 * it as headline, with latest beside it (the story list's headline); the page keeps its address and citation, and
 * every story not pinned here keeps its own report's headline, until a sitewide rule is tested.
 */
export const PINNED_HEADLINES: Readonly<Record<string, string>> = {
  // Princess Diana's "revenge dress": the sale, BusinessWorld's "Princess Diana's 'revenge dress' sells for record
  // $7.2 million at auction" (Dec 10), not the Dec 8 announcement its page began with ("Returns To Auction After
  // Nearly 30 Years") nor the buyer's plans its newest reports lead with
  '399d008a-af2d-4cf7-8778-96c88a4b677e': 'fefcb299-d511-4423-9fd1-15a13399113f',
}

/** The report a story's page leads with, when pinned */
export function pinnedHeadlineId(storyId: string): string | null {
  return PINNED_HEADLINES[storyId.toLowerCase()] ?? null
}
