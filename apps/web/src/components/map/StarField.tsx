'use client'

/**
 * Stars behind the globe (Dec 8, 2026): lib/map-stars.ts's sky, drawn once on a canvas under the map and again when
 * its size changes. The map draws nothing in the space around the globe, so the stars show there; the globe and its
 * glow cover them. Shown only with the globe (the flat map covers the whole area).
 */

import { useEffect, useRef } from 'react'
import { starField } from '@/lib/map-stars'

export function StarField() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const draw = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight
      const ctx = canvas.getContext('2d')
      if (!ctx || !w || !h) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      for (const s of starField(w, h)) {
        if (s.glow) {
          const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 4)
          g.addColorStop(0, s.color)
          g.addColorStop(1, 'rgba(255,255,255,0)')
          ctx.globalAlpha = s.a * 0.22
          ctx.fillStyle = g
          ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 4, 0, Math.PI * 2); ctx.fill()
        }
        ctx.globalAlpha = s.a
        ctx.fillStyle = s.color
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill()
      }
      ctx.globalAlpha = 1
    }
    draw()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(draw)
    ro?.observe(canvas)
    return () => ro?.disconnect()
  }, [])
  return <canvas ref={ref} aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none" />
}
