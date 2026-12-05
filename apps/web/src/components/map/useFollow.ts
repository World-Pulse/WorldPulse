'use client'
/**
 * Follow a plane, ship or satellite (Dec 1, 2026; lib/map-follow.ts): its pop-up's Follow button keeps it in the
 * middle of the map, which moves with it once a second, flat or tilted, at whatever zoom the reader picks; its
 * pop-up rides along. Dragging the map, pressing Stop or losing it for 20 seconds ends the follow.
 */

import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { FOLLOW_LOST_S, followOf } from '@/lib/map-follow'
import { placeNow } from '@/lib/map-aircraft'
import { satelliteAt } from '@/lib/map-satellites'
import { onTraffic, publishTraffic, traffic, type Followed } from '@/lib/traffic-store'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMap = any

const STEP_MS = 1_000

/** Where the followed plane, ship or satellite is now, from what the map has (null: not there) */
export function followedAt(f: Followed, now = Date.now()): [number, number] | null {
  if (f.kind === 'plane') {
    const p = traffic.planes.find(x => x.hex === f.id)
    return p ? placeNow(p, traffic.readAt, now) : null
  }
  if (f.kind === 'ship') {
    const s = traffic.ships.find(x => x.mmsi === f.id)
    return s ? [s.lng, s.lat] : null
  }
  const at = traffic.sats ? satelliteAt(traffic.sats, Number(f.id), new Date(now)) : null
  return at ? [at[0], at[1]] : null
}

export function useFollow({ mapRef, mapReady, popupRef }: { mapRef: MutableRefObject<AnyMap>; mapReady: boolean; popupRef?: MutableRefObject<AnyMap> }) {
  const [following, setFollowing] = useState<Followed | null>(null)
  const riding = useRef<AnyMap>(null)

  // the store says what is followed; a Follow button in any pop-up sets it
  useEffect(() => onTraffic(() => setFollowing(f => (f === traffic.follow ? f : traffic.follow))), [])
  useEffect(() => {
    const map: AnyMap = mapRef.current
    if (!map || !mapReady) return
    const box: HTMLElement = map.getContainer()
    const onClick = (e: MouseEvent) => {
      const f = followOf(e.target as Element)
      if (!f) return
      e.preventDefault()
      e.stopPropagation()
      // the pop-up the button was in rides along with what it follows (while it is still the one open); tilted, a
      // plane or satellite is drawn above its place, just where its pop-up would sit over it: then the pop-up goes,
      // and the pill below says what is followed
      riding.current = popupRef?.current ?? null
      if (traffic.hit3D && f.kind !== 'ship' && riding.current) {
        try { riding.current.remove() } catch { /* gone */ }
        if (popupRef) popupRef.current = null
        riding.current = null
      }
      publishTraffic({ follow: f })
    }
    box.addEventListener('click', onClick)
    return () => box.removeEventListener('click', onClick)
  }, [mapRef, mapReady, popupRef])

  useEffect(() => {
    const map: AnyMap = mapRef.current
    if (!map || !mapReady || !following) return
    let lost = 0
    const stop = () => publishTraffic({ follow: null })
    const step = () => {
      if (document.visibilityState !== 'visible') return
      const at = followedAt(following)
      if (!at) { if (++lost * STEP_MS >= FOLLOW_LOST_S * 1_000) stop(); return }
      lost = 0
      // glide there over the next second, keeping the reader's zoom, tilt and turn
      map.easeTo({ center: at, duration: STEP_MS - 50, easing: (t: number) => t, essential: true })
      const popup = riding.current
      if (popup && popup === popupRef?.current && typeof popup.setLngLat === 'function') { try { popup.setLngLat(at) } catch { /* closed */ } }
    }
    step()
    const timer = setInterval(step, STEP_MS)
    // a drag by the reader takes the map back (a zoom doesn't: zoom in while following, with the wheel, the buttons or
    // two fingers): MapLibre's dragstart, and the pointer itself, one pointer pressed on the map and moved 6 pixels
    const box: HTMLElement = map.getCanvasContainer()
    // (the pointers down, by id: a mouse is always the same one, so a lost "up" can't leave two pressed)
    const down = new Map<number, { x: number; y: number }>()
    const onDown = (e: PointerEvent) => { down.set(e.pointerId, { x: e.clientX, y: e.clientY }) }
    const onMove = (e: PointerEvent) => {
      const p = down.get(e.pointerId)
      if (p && down.size === 1 && Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 6) stop()
    }
    const onUp = (e: PointerEvent) => { down.delete(e.pointerId) }
    box.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    map.on('dragstart', stop)
    return () => {
      clearInterval(timer)
      map.off('dragstart', stop)
      box.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [following, mapRef, mapReady])

  return { following, stop: () => publishTraffic({ follow: null }) }
}
