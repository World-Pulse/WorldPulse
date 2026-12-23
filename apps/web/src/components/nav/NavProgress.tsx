'use client'

/**
 * A thin bar along the top while the next page loads (Nov 29, 2026; Devon asked why: most pages switch in under
 * half a second, but some take several, and a weak phone signal slows every click; with nothing on screen moving, a
 * tap looks like it did nothing and people tap again). It starts on a click on a link to another of the site's
 * pages (lib/nav-progress.ts) or on the browser's back and forward, shows only once the page takes longer than a
 * moment (SHOW_AFTER_MS, so quick clicks stay clean), creeps along while it waits and finishes when the page changes.
 * A click that leads nowhere lets it go after GIVE_UP_MS. Readers who turn motion off get a still bar.
 */

import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { pageChangeFromClick } from '@/lib/nav-progress'

const SHOW_AFTER_MS = 250
const GIVE_UP_MS = 10_000
/** How far the bar creeps while it waits, and how long it takes */
const CREEP_TO = 0.85
const CREEP_MS = 6_000

type Phase = 'idle' | 'loading' | 'done'

function Bar() {
  const pathname = usePathname()
  const search = useSearchParams()
  const query = search.toString()
  const page = query ? `${pathname}?${query}` : pathname
  const [phase, setPhase] = useState<Phase>('idle')
  const [shown, setShown] = useState(false)
  const pending = useRef(false)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const pageRef = useRef(page)

  const clear = () => {
    for (const t of timers.current) clearTimeout(t)
    timers.current = []
  }

  const finish = useCallback(() => {
    if (!pending.current) return
    pending.current = false
    clear()
    setPhase(p => (p === 'loading' ? 'done' : 'idle'))
    // the full bar, then it fades, then it goes back to the start unseen
    timers.current.push(setTimeout(() => setShown(false), 300))
    timers.current.push(setTimeout(() => setPhase('idle'), 600))
  }, [])

  const start = useCallback(() => {
    clear()
    pending.current = true
    setPhase('idle')
    timers.current.push(setTimeout(() => {
      if (!pending.current) return
      setShown(true)
      // a frame at the start, then the creep (so the bar grows from the left)
      requestAnimationFrame(() => requestAnimationFrame(() => { if (pending.current) setPhase('loading') }))
    }, SHOW_AFTER_MS))
    timers.current.push(setTimeout(finish, GIVE_UP_MS))
  }, [finish])

  // the page changed: the click got there
  useEffect(() => {
    pageRef.current = page
    finish()
  }, [page, finish])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const anchor = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (pageChangeFromClick(e, anchor, window.location.href)) start()
    }
    const onPop = () => {
      // back and forward, unless only the part after # changed
      if (`${window.location.pathname}${window.location.search}` !== pageRef.current) start()
    }
    // the capture phase: before a link's own handler, which may stop the click going further
    document.addEventListener('click', onClick, true)
    window.addEventListener('popstate', onPop)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('popstate', onPop)
      clear()
    }
  }, [start])

  const scale = phase === 'done' ? 1 : phase === 'loading' ? CREEP_TO : 0
  const duration = phase === 'done' ? 200 : phase === 'loading' ? CREEP_MS : 0
  return (
    <div
      aria-hidden="true"
      className="fixed left-0 right-0 h-[3px] z-[1200] pointer-events-none transition-opacity duration-200"
      style={{ top: 'env(safe-area-inset-top, 0px)', opacity: shown ? 1 : 0 }}
      data-nav-progress={phase}
    >
      <div
        className="h-full w-full origin-left bg-wp-amber shadow-[0_0_8px_rgba(245,166,35,0.7)] motion-reduce:!transition-none motion-reduce:!transform-none"
        style={{ transform: `scaleX(${scale})`, transition: `transform ${duration}ms cubic-bezier(0.1, 0.6, 0.3, 1)` }}
      />
    </div>
  )
}

export function NavProgress() {
  return (
    <Suspense fallback={null}>
      <Bar />
    </Suspense>
  )
}

