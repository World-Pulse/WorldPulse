/**
 * The imaging satellites' orbits for a story's passes (lib/sat-passes.ts), loaded only when a reader asks: the API's
 * (GET /api/v1/map/satellites, kept 6 hours), else CelesTrak's Earth-observation group straight to this browser, kept
 * here 2 hours, as the map's Satellites layer does (lib/map-satellites.ts). satellite.js comes with them.
 */

import { celestrakGroup, prepareWith, type PreparedSats, type SatTle } from './map-satellites'
import { imagerOf } from './sat-passes'

const API = process.env.NEXT_PUBLIC_API_URL || 'https://api.world-pulse.io'

export async function imagingSatellites(fetchImpl: typeof fetch = fetch): Promise<PreparedSats> {
  const lib = await import('satellite.js')
  let list: SatTle[] = []
  try {
    const res = await fetchImpl(`${API}/api/v1/map/satellites`)
    const json = res.ok ? await res.json() as { satellites?: SatTle[] } : null
    list = (json?.satellites ?? []).filter(s => s && s.group === 'resource' && imagerOf(String(s.name ?? '')))
  } catch { /* the API didn't answer: CelesTrak's */ }
  if (list.length === 0) {
    list = (await celestrakGroup('resource', fetchImpl).catch(() => [] as SatTle[])).filter(s => imagerOf(String(s.name ?? '')))
  }
  return prepareWith(lib, { satellites: list })
}
