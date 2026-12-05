/**
 * What the map can show at once (Dec 1, 2026; ships worldwide and all planes): the ships or planes inside the part
 * of the world the map shows, and when there are more than a phone draws smoothly, an even spread of the most
 * notable ones. The view is cut into a grid of cells and every occupied cell gets an equal share, its most
 * notable first, so a busy strait and an empty ocean both look like themselves and no region crowds out the rest.
 */

export interface View {
  west:  number
  south: number
  east:  number
  north: number
  /** The whole world, or west and east the other way round across the date line */
  world: boolean
}

export const WORLD_VIEW: View = { west: -180, south: -90, east: 180, north: 90, world: true }
/** Cells along the longer side of the view */
export const VIEW_GRID = 24

const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180

/** The view the map asks for (bbox=west,south,east,north in degrees); anything missing or wrong is the whole world */
export function parseView(bbox: unknown): View {
  if (typeof bbox !== 'string') return WORLD_VIEW
  const n = bbox.split(',').map(Number)
  if (n.length !== 4 || n.some(v => !Number.isFinite(v))) return WORLD_VIEW
  let [west, south, east, north] = n as [number, number, number, number]
  south = Math.max(-90, Math.min(90, south))
  north = Math.max(-90, Math.min(90, north))
  if (north <= south) return WORLD_VIEW
  // all the way round: every longitude, between these latitudes
  if (east - west >= 360) return { west: -180, south, east: 180, north, world: south === -90 && north === 90 }
  // the map's bounds run past ±180 when it is turned across the date line; brought back, west is then east of east
  west = wrap(west)
  east = wrap(east)
  if (east === -180) east = 180
  if (west === east) return { west: -180, south, east: 180, north, world: south === -90 && north === 90 }
  return { west, south, east, north, world: false }
}

/** Whether a point is in the view (a view across the date line has west greater than east) */
export function inView(v: View, lng: number, lat: number): boolean {
  if (lat < v.south || lat > v.north) return false
  if (v.west <= v.east) return lng >= v.west && lng <= v.east
  return lng >= v.west || lng <= v.east
}

/** How wide the view is, in degrees of longitude */
export function viewWidth(v: View): number {
  return v.west <= v.east ? v.east - v.west : 360 - (v.west - v.east)
}

/**
 * The most notable `limit` items inside the view, spread evenly over it. `at` says where an item is and how
 * notable (higher first). Answers the items to show and how many were in view.
 */
export function thinToView<T>(
  items: readonly T[], v: View, limit: number, at: (t: T) => { lng: number; lat: number; rank: number },
): { shown: T[]; inView: number } {
  const inside: Array<{ t: T; lng: number; lat: number; rank: number }> = []
  for (const t of items) {
    const p = at(t)
    if (Number.isFinite(p.lng) && Number.isFinite(p.lat) && inView(v, p.lng, p.lat)) inside.push({ t, ...p })
  }
  if (inside.length <= limit) {
    return { shown: inside.sort((a, b) => b.rank - a.rank).map(x => x.t), inView: inside.length }
  }
  const width = viewWidth(v)
  const cell = Math.max(width, v.north - v.south) / VIEW_GRID
  const cells = new Map<string, typeof inside>()
  for (const x of inside) {
    const dx = v.west <= v.east || x.lng >= v.west ? x.lng - v.west : x.lng + 360 - v.west
    const key = `${Math.floor(dx / cell)}:${Math.floor((x.lat - v.south) / cell)}`
    const list = cells.get(key)
    if (list) list.push(x)
    else cells.set(key, [x])
  }
  const lists = [...cells.values()].map(l => l.sort((a, b) => b.rank - a.rank))
  // the cells whose best is most notable go first in each round
  lists.sort((a, b) => b[0]!.rank - a[0]!.rank)
  const shown: T[] = []
  for (let round = 0; shown.length < limit; round++) {
    let any = false
    for (const l of lists) {
      if (round < l.length) {
        any = true
        shown.push(l[round]!.t)
        if (shown.length === limit) break
      }
    }
    if (!any) break
  }
  return { shown, inView: inside.length }
}

/** A whole number between min and max, else the default */
export function boundedInt(v: unknown, fallback: number, min: number, max: number): number {
  if (v === undefined || v === null || v === '') return fallback
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}
