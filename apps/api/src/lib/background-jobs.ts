/**
 * Whether this API process runs the background work: the alert, push and email loops, the AI publisher, the
 * summaries, the cache warmers, the search consumer and the startup backfills (Dec 16, 2026).
 *
 * The deploy swaps the API with an overlap (scripts/api-swap.sh): a bridge container from the new image,
 * wp_api_next, answers the API's requests for a minute or two while wp_api is recreated. It starts with
 * API_BACKGROUND=off, so it answers requests and nothing else: wp_api runs the background work, and nothing
 * runs twice (the AI publisher's briefing check, for one, keeps its "done today" in memory). Unset, or any
 * other value, the work runs, as before.
 */
export function runsBackgroundJobs(env: NodeJS.ProcessEnv = process.env): boolean {
  return String(env.API_BACKGROUND ?? '').trim().toLowerCase() !== 'off'
}
