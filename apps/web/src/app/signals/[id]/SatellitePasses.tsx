'use client'

/**
 * "When do imaging satellites pass over here?" on a story's page (Dec 1, 2026; the map roadmap's "Satellite passes
 * over a story's place"): on a click, the next daylight passes of Landsat 8 and 9 and Sentinel-2A, 2B and 2C over the
 * story's place, worked out in the browser (lib/sat-passes.ts). Nothing loads until the reader asks: the orbits and
 * the orbit library come with the click. Counted (lib/counts.ts, daily totals only): the passes opened.
 */

import { useState } from 'react'
import { count } from '@/lib/counts'
import { passesOver, type Pass } from '@/lib/sat-passes'

const MAX_SHOWN = 4

/** "Thu, Dec 3, 10:31 AM" in the reader's own time */
function when(at: Date): string {
  return at.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** "in 5 hours", "in 2 days" */
function inHow(at: Date, now: number): string {
  const h = (at.getTime() - now) / 3_600_000
  if (h < 1) return `in ${Math.max(1, Math.round(h * 60))} minutes`
  if (h < 36) return `in ${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}`
  return `in ${Math.round(h / 24)} days`
}

export function SatellitePasses({ lat, lng }: { lat: number; lng: number }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'failed'>('idle')
  const [passes, setPasses] = useState<Pass[]>([])
  const [at, setAt] = useState(0)

  const open = async () => {
    if (state === 'loading') return
    setState('loading')
    count('story.passes')
    try {
      const { imagingSatellites } = await import('@/lib/sat-passes-load')
      const sats = await imagingSatellites()
      if (!sats.sats.length) throw new Error('no orbits')
      const now = new Date()
      setPasses(passesOver(sats, lat, lng, now).slice(0, MAX_SHOWN))
      setAt(now.getTime())
      setState('done')
    } catch {
      setState('failed')
    }
  }

  return (
    <div className="mt-3" data-sat-passes>
      {state === 'idle' && (
        <button type="button" onClick={open} className="font-mono text-[11px] text-wp-amber hover:underline">
          🛰 When do imaging satellites pass over here?
        </button>
      )}
      {state === 'loading' && <p className="font-mono text-[11px] text-wp-text3" aria-live="polite">Working out the next passes…</p>}
      {state === 'failed' && (
        <p className="font-mono text-[11px] text-wp-text3" aria-live="polite">
          The satellites&apos; orbits could not be loaded just now.{' '}
          <button type="button" onClick={open} className="text-wp-amber hover:underline">Try again</button>
        </p>
      )}
      {state === 'done' && (
        <div aria-live="polite">
          <div className="font-mono text-[10px] tracking-widest uppercase text-wp-text3 mb-1.5">Next imaging satellite passes, in daylight</div>
          {passes.length > 0 ? (
            <ul className="space-y-1">
              {passes.map(p => (
                <li key={`${p.norad}-${p.at.getTime()}`} className="text-[13px] text-wp-text2">
                  <span className="text-wp-text font-semibold">{p.satellite}</span>
                  {' · '}{when(p.at)}<span className="text-wp-text3"> (your time) · {inHow(p.at, at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-wp-text2">No daylight pass by Landsat or Sentinel-2 over this place in the next 5 days.</p>
          )}
          <p className="text-[11px] text-wp-text3 mt-1.5 leading-relaxed">
            Landsat photographs a strip 185 km wide under it, Sentinel-2 one 290 km wide. Whether one takes a picture on a
            pass depends on its plan and on the clouds.
          </p>
        </div>
      )}
    </div>
  )
}
