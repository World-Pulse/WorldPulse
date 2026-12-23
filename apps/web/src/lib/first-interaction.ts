/**
 * A page's optional extras ask the API once the person first scrolls, points, types or touches (Dec 16, 2026; Devon,
 * Dec 15, 9:37 PM: "Yes let's do all of them"; claude/google-crawl.md).
 *
 * Crawlers that draw pages, Google's among them, never do any of that, so they skip extras that ask the API from the
 * browser. Google's crawl stats showed 831 of its 2,300 requests (Oct 28 - Dec 13) going to api.world-pulse.io while it
 * drew our pages: each one counted against that address's crawl and met its restarts ("host had problems last week").
 * What a page needs to say stays in its first HTML, from the server; only extras wait.
 *
 * Someone who has already acted (a click that opened a tab) gets the extra at once: the watch starts when this module
 * loads, before any extra asks.
 */

export const FIRST_INTERACTION_EVENTS = ['scroll', 'wheel', 'pointerdown', 'pointermove', 'keydown', 'touchstart'] as const

type Target = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

const seen = new WeakSet<object>()
const watching = new WeakSet<object>()

/** Notes the first interaction on a target, once */
function watch(target: Target): void {
  if (watching.has(target)) return
  watching.add(target)
  const note = () => {
    seen.add(target)
    for (const e of FIRST_INTERACTION_EVENTS) target.removeEventListener(e, note)
  }
  for (const e of FIRST_INTERACTION_EVENTS) target.addEventListener(e, note, { passive: true })
}

/** Whether the person has scrolled, pointed, typed or touched yet */
export function hasInteracted(target: Target | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  return target !== undefined && seen.has(target)
}

/**
 * Runs `run` once, at the person's first scroll, point, key or touch (at once if there has been one), and never on the
 * server or for a visitor that does none of them. Returns a function that stops waiting (for an effect's cleanup).
 */
export function onFirstInteraction(run: () => void, target: Target | undefined = typeof window === 'undefined' ? undefined : window): () => void {
  if (!target) return () => {}
  watch(target)
  if (seen.has(target)) {
    run()
    return () => {}
  }
  let done = false
  const stop = () => {
    for (const e of FIRST_INTERACTION_EVENTS) target.removeEventListener(e, fire)
  }
  function fire() {
    if (done) return
    done = true
    stop()
    run()
  }
  for (const e of FIRST_INTERACTION_EVENTS) target.addEventListener(e, fire, { passive: true })
  return () => {
    done = true
    stop()
  }
}

// Start watching as soon as a page loads this, so an action taken before an extra asks still counts
if (typeof window !== 'undefined') watch(window)
