'use client'

/**
 * "See this place from space, before and after" on a story's page (Dec 7, 2026; the map roadmap's "Before-and-after
 * satellite pictures on a story's page"): on a click, the clearest NASA HLS picture of the story's place from the 60
 * days before its first report and the clearest since (lib/sat-before-after.ts), one over the other with a slider.
 * Nothing loads until the reader asks; the pictures come from NASA, not our server. Counted (lib/counts.ts, daily
 * totals only): the pictures opened.
 */

import { useEffect, useRef, useState } from 'react'
import { count } from '@/lib/counts'
import { findScenes, tilesAround, tileUrl, sceneLabel, sceneCredit, type Scene } from '@/lib/sat-before-after'

const HEIGHT = 300

function Picture({ scene, lat, lng, width }: { scene: Scene; lat: number; lng: number; width: number }) {
  const tiles = tilesAround(lat, lng, width, HEIGHT)
  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      {tiles.map(t => (
        <img
          key={`${t.x}-${t.y}-${t.left}`}
          src={tileUrl(scene, t.x, t.y, 'png')}
          alt=""
          width={256}
          height={256}
          loading="lazy"
          decoding="async"
          draggable={false}
          // NASA's tiles of a layer are png or jpg: the other is tried once, then the tile is left blank
          onError={e => {
            const img = e.currentTarget
            if (img.dataset.tried) { img.style.visibility = 'hidden'; return }
            img.dataset.tried = '1'
            img.src = tileUrl(scene, t.x, t.y, 'jpg')
          }}
          className="absolute max-w-none select-none"
          style={{ left: t.left, top: t.top, width: 256, height: 256 }}
        />
      ))}
    </div>
  )
}

export function SatelliteBeforeAfter({ lat, lng, firstReported }: { lat: number; lng: number; firstReported: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'failed'>('idle')
  const [scenes, setScenes] = useState<{ before: Scene | null; after: Scene | null }>({ before: null, after: null })
  const [split, setSplit] = useState(50)
  const [width, setWidth] = useState(640)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = boxRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(entries => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0)
      if (w > 0) setWidth(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [state])

  const open = async () => {
    if (state === 'loading') return
    setState('loading')
    count('story.sat-compare')
    try {
      const event = new Date(firstReported)
      if (!Number.isFinite(event.getTime())) throw new Error('no date')
      setScenes(await findScenes(lat, lng, event))
      setState('done')
    } catch {
      setState('failed')
    }
  }

  const { before, after } = scenes
  const credits = [...new Set([before, after].filter((s): s is Scene => !!s).map(sceneCredit))]

  return (
    <div className="mt-3" data-sat-compare>
      {state === 'idle' && (
        <button type="button" onClick={open} className="font-mono text-[11px] text-wp-amber hover:underline">
          🛰 See this place from space, before and after
        </button>
      )}
      {state === 'loading' && <p className="font-mono text-[11px] text-wp-text3" aria-live="polite">Finding the clearest satellite pictures…</p>}
      {state === 'failed' && (
        <p className="font-mono text-[11px] text-wp-text3" aria-live="polite">
          NASA&apos;s picture catalogue could not be reached just now.{' '}
          <button type="button" onClick={open} className="text-wp-amber hover:underline">Try again</button>
        </p>
      )}
      {state === 'done' && !before && !after && (
        <p className="text-[13px] text-wp-text2" aria-live="polite">
          No clear satellite picture of this place in the 60 days before the story or since: clouds covered every pass.
        </p>
      )}
      {state === 'done' && (before || after) && (
        <div aria-live="polite">
          <div className="font-mono text-[10px] tracking-widest uppercase text-wp-text3 mb-1.5">
            {before && after ? 'The same place, before and after' : before ? 'The place before the story' : 'The place since the story'}
          </div>
          <div ref={boxRef} className="relative w-full overflow-hidden rounded-md bg-[#0b1220] border border-[rgba(255,255,255,0.08)]" style={{ height: HEIGHT }}>
            {before && <Picture scene={before} lat={lat} lng={lng} width={width} />}
            {after && (
              <div className="absolute inset-0" style={before ? { clipPath: `inset(0 0 0 ${split}%)` } : undefined}>
                <Picture scene={after} lat={lat} lng={lng} width={width} />
              </div>
            )}
            {before && after && (
              <div className="absolute top-0 bottom-0 w-[2px] bg-white/80 pointer-events-none" style={{ left: `calc(${split}% - 1px)` }} />
            )}
            {/* the story's place */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-[#f5a623] pointer-events-none" style={{ boxShadow: '0 0 0 2px rgba(0,0,0,0.45)' }} />
            {before && <span className="absolute left-2 top-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-white">Before · {sceneLabel(before)}</span>}
            {after && <span className="absolute right-2 top-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-white">{before ? 'After' : 'Since'} · {sceneLabel(after)}</span>}
            <span className="absolute left-2 bottom-2 right-2 font-mono text-[9.5px] leading-snug text-white/90" style={{ textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}>
              {credits.join(' · ')}
            </span>
          </div>
          {before && after && (
            <input
              type="range"
              min={0}
              max={100}
              value={split}
              onChange={e => setSplit(Number(e.target.value))}
              aria-label="Slide between the picture before and the picture after"
              className="w-full mt-2 accent-[#f5a623]"
            />
          )}
          <p className="text-[11px] text-wp-text3 mt-1.5 leading-relaxed">
            {after
              ? 'Each pixel is about 30 m: floods, fires, burn scars and large damage show; single buildings don’t. The circle is the story’s place.'
              : 'No clear picture since the story yet: NASA’s pictures arrive two to four days after a satellite passes, and clouds can hide a pass.'}
          </p>
        </div>
      )}
    </div>
  )
}
