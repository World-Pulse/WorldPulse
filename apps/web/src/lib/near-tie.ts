/**
 * When the under-reported list's top two are nearly tied (Nov 29, 2026). Sudan had 120,564 displaced people per outlet
 * and South Sudan 118,375, 1.8% apart: two more outlets on Sudan, or one fewer on South Sudan, swapped them, so "the
 * most under-reported crisis" went from one to the other hour by hour, and a post named one while its picture, drawn
 * later, named the other. Within NEAR_TIE of each other, the page, the share picture and the post name both. No
 * imports: the browser's share menu uses it too.
 */

/** How close (relative to the larger) two crises' displaced people per outlet are to count as nearly tied */
export const NEAR_TIE = 0.05

export interface TieCrisis {
  name: string
  displaced: number
  outlets: number
  peoplePerOutlet: number
}

/**
 * The list's first two when they are nearly tied, else null. A crisis no outlet covered is first on its own (its
 * people per outlet has no size to compare).
 */
export function nearTie<T extends TieCrisis>(crises: readonly T[]): [T, T] | null {
  const [a, b] = crises
  if (!a || !b || a.outlets <= 0 || b.outlets <= 0) return null
  const hi = Math.max(a.peoplePerOutlet, b.peoplePerOutlet)
  if (!(hi > 0)) return null
  return Math.abs(a.peoplePerOutlet - b.peoplePerOutlet) / hi < NEAR_TIE ? [a, b] : null
}

/** "1.8%": how far apart the two are, for the page and the post */
export function tieGap(a: TieCrisis, b: TieCrisis): string {
  const hi = Math.max(a.peoplePerOutlet, b.peoplePerOutlet)
  const pct = hi > 0 ? (Math.abs(a.peoplePerOutlet - b.peoplePerOutlet) / hi) * 100 : 0
  return pct < 0.1 ? 'under 0.1%' : `${pct.toFixed(1)}%`
}
