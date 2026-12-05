'use client'

/**
 * The tab's live badge (lib/live-tab.ts): a count, on the tab's icon and in its title, of the banner's breaking
 * stories that came in while the tab was in the background; cleared when the reader comes back. The first stories a
 * page gets count as seen (a tab opened in the background isn't "new news"), and so does every story shown while the
 * tab is in front.
 */

import { useEffect, useRef, type MutableRefObject } from 'react'
import { drawBadgedIcon, setTabIcon, titleWithCount, unseen } from '@/lib/live-tab'

/** Shows a count of n on the tab (0 clears it), once per change */
function showCount(shownCount: MutableRefObject<number>, n: number): void {
  if (n === shownCount.current) return
  shownCount.current = n
  document.title = titleWithCount(document.title, n)
  setTabIcon(n > 0 ? drawBadgedIcon(n) : null)
}

/**
 * @param shownIds the banner's stories now (their alert ids)
 * @param enabled off until the banner's first answer, and on the embedded widget (another site's page)
 */
export function useLiveTab(shownIds: readonly string[], enabled: boolean): void {
  const seen = useRef<Set<string> | null>(null)
  const latest = useRef<readonly string[]>(shownIds)
  const shownCount = useRef(0)

  useEffect(() => {
    latest.current = shownIds
    if (!enabled) return
    if (seen.current === null) {
      seen.current = new Set(shownIds)
      return
    }
    if (document.visibilityState === 'visible') {
      for (const id of shownIds) seen.current.add(id)
      showCount(shownCount, 0)
      return
    }
    showCount(shownCount, unseen(seen.current, shownIds))
  }, [shownIds, enabled])

  useEffect(() => {
    if (!enabled) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (seen.current) for (const id of latest.current) seen.current.add(id)
      showCount(shownCount, 0)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      showCount(shownCount, 0)
    }
  }, [enabled])
}
