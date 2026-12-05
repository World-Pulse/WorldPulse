'use client'
/**
 * 3D planes and ships when the map is tilted (Dec 1, 2026; components/map/traffic3d.ts, lib/traffic-3d.ts): tilt the
 * map past 25° with the Aircraft, Ships or Satellites layer on and the flat icons give way to planes at their altitude,
 * ships on the water and satellites at their real height; level it below 20° and the flat icons come back. The drawing library loads only then, so the flat map
 * stays as quick as before. A click on a 3D plane or ship opens the same pop-up as the flat icon.
 */

import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { RELEASE_PITCH, TILT_3D, heightNote } from '@/lib/traffic-3d'
import { onTraffic, traffic } from '@/lib/traffic-store'
import { PLANE_IDS } from './useLivePlanes'
import { SHIP_IDS } from './useLiveShips'
import { overlayLayerId } from './OverlayLayers'
import type { Traffic3D } from './traffic3d'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMap = any

/** Planes glide along their tracks between reads, redrawn this often in 3D */
const GLIDE_3D_MS = 1_000

/** Whether the map should be in 3D: in past TILT_3D, out below RELEASE_PITCH (between, as it was) */
export function wants3D(pitch: number, was: boolean): boolean {
  return was ? pitch >= RELEASE_PITCH : pitch >= TILT_3D
}

function setFlat(map: AnyMap, visible: boolean) {
  for (const id of [PLANE_IDS.layer, SHIP_IDS.layer, overlayLayerId('satellites')]) {
    try { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none') } catch { /* not there */ }
  }
}

export function useTraffic3D({ mapRef, mapReady, planesOn, shipsOn, satsOn = false }: { mapRef: MutableRefObject<AnyMap>; mapReady: boolean; planesOn: boolean; shipsOn: boolean; satsOn?: boolean }) {
  const [active, setActive] = useState(false)
  const [note, setNote] = useState('')
  const view = useRef<Traffic3D | null>(null)

  useEffect(() => {
    const map: AnyMap = mapRef.current
    if (!map) return
    const anyOn = planesOn || shipsOn || satsOn
    let disposed = false
    let loading = false
    // the pill's words: the planes' height scale; satellites alone are always at their real height
    const noteFor = (zoom: number) => (planesOn ? heightNote(zoom) : satsOn ? 'Satellites at their real height' : '')
    let glide: ReturnType<typeof setInterval> | null = null

    const feed = () => {
      const v = view.current
      if (!v) return
      v.update({
        planes: planesOn ? traffic.planes : [], readAt: traffic.readAt, ships: shipsOn ? traffic.ships : [],
        trail: traffic.trail, trailOf: traffic.trailOf,
        sats: satsOn ? traffic.sats : null, satPicked: traffic.satPicked,
      })
      // the flat layers are added again after the basemap changes: keep them hidden while 3D is on
      setFlat(map, false)
    }

    const leave = () => {
      if (glide) { clearInterval(glide); glide = null }
      view.current?.destroy()
      view.current = null
      traffic.hit3D = null
      setFlat(map, true)
      setActive(false)
    }

    const enter = async () => {
      if (view.current || loading) return
      loading = true
      try {
        const { createTraffic3D } = await import('./traffic3d')
        if (disposed || view.current || !wants3D(map.getPitch(), true) || !anyOn) return
        view.current = createTraffic3D(map, (kind, id, point) => {
          traffic.picked3DAt = Date.now()
          const at = map.unproject([point.x, point.y])
          const lngLat: [number, number] = [at.lng, at.lat]
          if (kind === 'plane') traffic.openPlane?.(id, lngLat)
          else if (kind === 'ship') traffic.openShip?.(id, lngLat)
          else {
            // a satellite: its orbit is drawn while it's the one picked
            traffic.satPicked = Number(id)
            traffic.openSat?.(Number(id), lngLat)
            feed()
          }
        })
        traffic.hit3D = (x, y) => view.current?.hits(x, y) ?? false
        setActive(true)
        setNote(noteFor(map.getZoom()))
        feed()
        glide = setInterval(() => { if (document.visibilityState === 'visible') view.current?.redraw() }, GLIDE_3D_MS)
      } catch (e) {
        console.warn('[map] 3D view could not start:', e)
      } finally {
        loading = false
      }
    }

    const check = () => {
      if (disposed) return
      const want = anyOn && wants3D(map.getPitch(), !!view.current)
      if (want && !view.current) void enter()
      else if (!want && view.current) leave()
      if (view.current) setNote(noteFor(map.getZoom()))
    }

    const off = onTraffic(feed)
    map.on('pitchend', check)
    map.on('zoomend', check)
    check()

    return () => {
      disposed = true
      off()
      map.off('pitchend', check)
      map.off('zoomend', check)
      leave()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, planesOn, shipsOn, satsOn])

  return { active, note }
}
