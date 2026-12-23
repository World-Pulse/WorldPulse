'use client'
/**
 * Follow a plane, ship or satellite (Dec 1, 2026; lib/map-follow.ts): its pop-up's Follow button keeps it in the
 * middle of the map, which moves with it once a second, flat or tilted, at whatever zoom the reader picks; its
 * pop-up rides along. Dragging the map, pressing Stop or losing it for 20 seconds ends the follow.
 */

import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { FOLLOW_LOST_S, FOLLOW_MIN_ZOOM, FOLLOW_RING_COLOR, followOf, planeFacts, satFacts, shipFacts } from '@/lib/map-follow'
import { placeNow } from '@/lib/map-aircraft'
import { satelliteAt } from '@/lib/map-satellites'
import { onTraffic, publishTraffic, traffic, type Followed } from '@/lib/traffic-store'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMap = any

const STEP_MS = 1_000

/** The ring round what is followed (Dec 9, 2026) */
export const FOLLOW_RING_IDS = { src: 'wp-follow-ring', halo: 'wp-follow-ring-halo', ring: 'wp-follow-ring-line' }

/**
 * What the pill says about what is followed now: its route or destination (the note its pop-up left, for it only),
 * then its height and speed
 */
export function followFacts(f: Followed, now = Date.now()): string[] {
  const note = traffic.noteOf === f.id && traffic.note ? [traffic.note] : []
  if (f.kind === 'plane') {
    const p = traffic.planes.find(x => x.hex === f.id)
    return [...note, ...(p ? planeFacts(p) : [])]
  }
  if (f.kind === 'ship') {
    const s = traffic.ships.find(x => x.mmsi === f.id)
    return [...note, ...(s ? shipFacts(s) : [])]
  }
  const at = traffic.sats ? satelliteAt(traffic.sats, Number(f.id), new Date(now)) : null
  return satFacts(at ? at[2] : null)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ringAt(map: any, at: [number, number] | null): void {
  try {
    const data = { type: 'FeatureCollection', features: at ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: at } }] : [] }
    const src = map.getSource(FOLLOW_RING_IDS.src)
    if (src) { src.setData(data); return }
    if (!at) return
    map.addSource(FOLLOW_RING_IDS.src, { type: 'geojson', data })
    // a soft glow and a clear ring, drawn above everything else, the same size at every zoom
    map.addLayer({
      id: FOLLOW_RING_IDS.halo, type: 'circle', source: FOLLOW_RING_IDS.src,
      paint: { 'circle-radius': 22, 'circle-color': FOLLOW_RING_COLOR, 'circle-opacity': 0.12, 'circle-blur': 0.6, 'circle-pitch-alignment': 'map' },
    })
    map.addLayer({
      id: FOLLOW_RING_IDS.ring, type: 'circle', source: FOLLOW_RING_IDS.src,
      paint: {
        'circle-radius': 17, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': FOLLOW_RING_COLOR, 'circle-stroke-width': 2.5,
        'circle-stroke-opacity': 0.95, 'circle-pitch-alignment': 'map',
      },
    })
  } catch { /* the style is changing: the next step adds it again */ }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ringOff(map: any): void {
  try {
    for (const id of [FOLLOW_RING_IDS.ring, FOLLOW_RING_IDS.halo]) if (map.getLayer(id)) map.removeLayer(id)
    if (map.getSource(FOLLOW_RING_IDS.src)) map.removeSource(FOLLOW_RING_IDS.src)
  } catch { /* gone with the style */ }
}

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
  const [facts, setFacts] = useState<string[]>([])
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
    let first = true
    const stop = () => publishTraffic({ follow: null })
    const step = () => {
      if (document.visibilityState !== 'visible') return
      const at = followedAt(following)
      if (!at) { if (++lost * STEP_MS >= FOLLOW_LOST_S * 1_000) stop(); return }
      lost = 0
      ringAt(map, at)
      // (the page draws again only when what the pill says changes: the planes are read once a minute)
      const said = followFacts(following)
      setFacts(was => (was.join('|') === said.join('|') ? was : said))
      // the first step zooms in to it when the map is far out (a plane among the others, a ship along its coast); then
      // it glides there each second, keeping the reader's zoom, tilt and turn
      const zoomIn = first && map.getZoom() < FOLLOW_MIN_ZOOM[following.kind]
      first = false
      if (zoomIn) map.easeTo({ center: at, zoom: FOLLOW_MIN_ZOOM[following.kind], duration: 1_200, essential: true })
      else map.easeTo({ center: at, duration: STEP_MS - 50, easing: (t: number) => t, essential: true })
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
      ringOff(map)
      setFacts([])
      map.off('dragstart', stop)
      box.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [following, mapRef, mapReady])

  return { following, facts, stop: () => publishTraffic({ follow: null }) }
}
