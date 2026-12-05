'use client'
/**
 * The map's under-reported layer (Nov 30, 2026; lib/under-reported-layer.ts): the crises of /under-reported, each
 * country shaded by its displaced people per outlet over the last 7 days. Like the other shading layers it is
 * scenery: a click goes through to the country, whose brief gives its figures (UnderReportedBriefSection).
 */

import { useEffect, useState, type MutableRefObject } from 'react'
import { whenStyleUsable } from '@/lib/map-utils'
import { underCrises, underShading, type UnderCrisis } from '@/lib/under-reported-layer'
import { shade, unshade } from './useTradeLayers'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MapRef = MutableRefObject<any>

/** Its ids start with "under-reported-", which the page counts as scenery (lib/map-scenery.ts) */
export const UNDER_IDS = { src: 'under-reported-geo', fill: 'under-reported-fill', line: 'under-reported-border' }

export function useUnderReportedLayer(mapRef: MapRef, mapReady: boolean, on: boolean) {
  const [loading, setLoading] = useState(false)
  const [crises, setCrises] = useState<UnderCrisis[]>([])
  const [generatedAt, setGeneratedAt] = useState<string | null>(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    let cancelled = false
    async function apply() {
      if (!on) { unshade(map, UNDER_IDS); setCrises([]); return }
      setLoading(true)
      try {
        const res = await fetch(`${API_URL}/api/v1/coverage-gap`)
        const json = res.ok ? await res.json() as { success?: boolean; data?: { crises?: unknown; generatedAt?: string } } : null
        if (cancelled) return
        const list = underCrises(json?.success ? json.data?.crises : [])
        setCrises(list)
        setGeneratedAt(typeof json?.data?.generatedAt === 'string' ? json.data.generatedAt : null)
        // the shades carry their own opacity, brighter as the coverage thins (lib/under-reported-layer.ts)
        await shade(map, UNDER_IDS, underShading(list), 1)
      } catch (e) {
        console.warn('[map] Under-reported layer error:', e)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    whenStyleUsable(map, () => { void apply() })
    // The API puts the list together again every 30 minutes
    const timer = on ? setInterval(() => { void apply() }, 30 * 60_000) : null
    return () => { cancelled = true; if (timer) clearInterval(timer) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, mapReady])
  return { loading, count: crises.length, crises, generatedAt }
}
