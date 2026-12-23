'use client'
/**
 * 3D planes and ships when the map is tilted (Dec 1, 2026; components/map/traffic3d.ts, lib/traffic-3d.ts): tilt the
 * map past 25° with the Aircraft or Ships layer on and the flat icons give way to planes at their altitude and ships on
 * the water; level it below 20° and the flat icons come back. The drawing library loads only then, so the flat map
 * stays as quick as before. A click on a 3D plane or ship opens the same pop-up as the flat icon.
 *
 * Satellites (Dec 8, 2026; Devon: they should float above the Earth): with the Satellites layer on they are always
 * drawn at their real height, tilted or not, so the globe shows them as a shell around the Earth. The 3D drawing is
 * then on while the map is level too, with the planes and ships still flat icons.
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

/**
 * What the 3D drawing is on for: planes and ships only while the map is tilted, satellites whenever their layer is on.
 * `overlay`: whether the drawing is needed at all; `traffic`: whether planes and ships are drawn in it (else flat)
 */
export function drawn3D(on: { planes: boolean; ships: boolean; sats: boolean }, tilted: boolean): { overlay: boolean; traffic: boolean } {
  const traffic = tilted && (on.planes || on.ships)
  return { overlay: on.sats || traffic, traffic }
}

function setVisible(map: AnyMap, ids: readonly string[], visible: boolean) {
  for (const id of ids) {
    try { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none') } catch { /* not there */ }
  }
}

const FLAT_TRAFFIC = [PLANE_IDS.layer, PLANE_IDS.dots, PLANE_IDS.sos, SHIP_IDS.layer, SHIP_IDS.dots]
const FLAT_SATS = [overlayLayerId('satellites')]

export function useTraffic3D({ mapRef, mapReady, planesOn, shipsOn, satsOn = false }: { mapRef: MutableRefObject<AnyMap>; mapReady: boolean; planesOn: boolean; shipsOn: boolean; satsOn?: boolean }) {
  /** The map tilted with its traffic in 3D (what the page calls 3D: its pill, and the visits that tilt it) */
  const [active, setActive] = useState(false)
  const [note, setNote] = useState('')
  const view = useRef<Traffic3D | null>(null)

  useEffect(() => {
    const map: AnyMap = mapRef.current
    if (!map) return
    const on = { planes: planesOn, ships: shipsOn, sats: satsOn }
    let disposed = false
    let loading = false
    let tilted = false
    // the pill's words: the planes' height scale; satellites alone are always at their real height
    const noteFor = (zoom: number) => (planesOn ? heightNote(zoom) : satsOn ? 'Satellites at their real height' : '')
    let glide: ReturnType<typeof setInterval> | null = null

    /** The flat layers as they should be now (they are added again after the basemap changes) */
    const flat = () => {
      const d = drawn3D(on, tilted)
      setVisible(map, FLAT_TRAFFIC, !(view.current && d.traffic))
      setVisible(map, FLAT_SATS, !(view.current && satsOn))
    }

    const feed = () => {
      const v = view.current
      if (!v) return
      const d = drawn3D(on, tilted)
      v.update({
        planes: planesOn && d.traffic ? traffic.planes : [], readAt: traffic.readAt, ships: shipsOn && d.traffic ? traffic.ships : [],
        trail: traffic.trail, trailOf: traffic.trailOf,
        sats: satsOn ? traffic.sats : null, satPicked: traffic.satPicked,
      })
      flat()
    }

    const leave = () => {
      if (glide) { clearInterval(glide); glide = null }
      view.current?.destroy()
      view.current = null
      traffic.hit3D = null
      tilted = false
      flat()
      setActive(false)
    }

    const enter = async () => {
      if (view.current || loading) return
      loading = true
      try {
        const { createTraffic3D } = await import('./traffic3d')
        if (disposed || view.current || !drawn3D(on, tilted).overlay) return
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
        setActive(tilted)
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
      const was = tilted
      tilted = (planesOn || shipsOn || satsOn) && wants3D(map.getPitch(), tilted)
      const want = drawn3D(on, tilted).overlay
      if (want && !view.current) void enter()
      else if (!want && view.current) leave()
      if (view.current) {
        setActive(tilted)
        setNote(noteFor(map.getZoom()))
        // tilting in or out moves the planes and ships between the flat icons and the 3D drawing
        if (was !== tilted) feed()
      }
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
