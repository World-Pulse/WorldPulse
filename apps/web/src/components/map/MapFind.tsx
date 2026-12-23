'use client'
/**
 * The map's search box (Dec 9, 2026; lib/map-find.ts): find a flight, ship or satellite anywhere on the map. A Find
 * button in the map's toolbar opens a box; typing asks the API (planes and ships everywhere, not only on screen) and
 * looks through the Satellites layer's satellites; picking one hands it to the page (onPick), which flies there, turns
 * its layer on and opens its pop-up.
 */

import { useEffect, useRef, useState } from 'react'
import { Search, Plane, Ship, Satellite, X, Loader2 } from 'lucide-react'
import { findEverything, findQuery, type Found } from '@/lib/map-find'
import { onTraffic, traffic } from '@/lib/traffic-store'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'
/** Asked this long after the reader stops typing */
const TYPE_PAUSE_MS = 350

const KIND_ICON = { plane: Plane, ship: Ship, sat: Satellite } as const
const KIND_LABEL = { plane: 'Plane', ship: 'Ship', sat: 'Satellite' } as const

export function MapFind({ onPick, status, onWantSats }: {
  onPick: (found: Found) => void
  /** Turns the Satellites layer on, so satellites can be searched too (their list comes with the layer) */
  onWantSats?: () => void
  /** What the page says about the last pick ("Finding BAW117…", "BAW117 isn't flying now") */
  status?: string | null
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [found, setFound] = useState<Found[] | null>(null)
  const [busy, setBusy] = useState(false)
  // the satellites' list, once the Satellites layer has it: searching again when it comes
  const [satsReady, setSatsReady] = useState(() => !!traffic.sats)
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => { if (open) input.current?.focus() }, [open])
  useEffect(() => onTraffic(() => setSatsReady(!!traffic.sats)), [])

  // ask as the reader types, the last question only
  useEffect(() => {
    if (!open) return
    if (!findQuery(text)) { setFound(null); setBusy(false); return }
    const asking = new AbortController()
    setBusy(true)
    const timer = setTimeout(() => {
      findEverything(text, { apiUrl: API_URL, sats: traffic.sats?.sats ?? null, signal: asking.signal })
        .then(list => { if (!asking.signal.aborted) { setFound(list); setBusy(false) } })
        .catch(() => { if (!asking.signal.aborted) { setFound([]); setBusy(false) } })
    }, TYPE_PAUSE_MS)
    return () => { clearTimeout(timer); asking.abort() }
  }, [text, open, satsReady])

  // a click outside or Escape closes it
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])

  const pick = (f: Found) => {
    setOpen(false)
    onPick(f)
  }

  return (
    <div ref={box} className="relative flex-shrink-0" data-map-find>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-label="Find a flight, ship or satellite"
        title="Find a flight, ship or satellite"
        className={`flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[12px] font-medium transition-colors
          ${open ? 'border-[rgba(0,212,255,0.45)] text-[#4dd8ff] bg-[rgba(0,212,255,0.08)]' : 'border-white/10 text-wp-text2 hover:text-wp-text hover:border-white/20'}`}
      >
        <Search size={15} />
        <span className="hidden sm:inline">Find</span>
      </button>
      {!open && status && (
        <div role="status" className="absolute right-0 top-10 z-40 w-max max-w-[80vw] rounded-lg border border-white/10 bg-[#0b1220]/95 px-3 py-1.5 text-[12px] text-slate-200 shadow-lg">
          {status}
        </div>
      )}
      {open && (
        <div role="dialog" aria-label="Find a flight, ship or satellite" className="absolute right-0 top-10 z-40 w-[min(360px,88vw)] rounded-xl border border-white/10 bg-[#0b1220]/95 p-2 shadow-2xl backdrop-blur">
          <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2">
            <Search size={14} className="text-slate-400" aria-hidden />
            <input
              ref={input}
              value={text}
              onChange={e => setText(e.target.value.slice(0, 40))}
              onKeyDown={e => { if (e.key === 'Enter' && found?.[0]) pick(found[0]) }}
              placeholder="Flight (BA117), ship or satellite"
              aria-label="Flight number, ship or satellite"
              className="h-9 flex-1 min-w-0 bg-transparent text-[13px] text-slate-100 placeholder:text-slate-500 outline-none"
              autoComplete="off"
              spellCheck={false}
            />
            {busy && <Loader2 size={14} className="animate-spin text-slate-400" aria-label="Searching" />}
            {text && !busy && (
              <button type="button" onClick={() => { setText(''); input.current?.focus() }} aria-label="Clear" className="text-slate-400 hover:text-slate-200">
                <X size={14} />
              </button>
            )}
          </div>
          {found && found.length > 0 && (
            <ul className="mt-1.5 max-h-[50vh] overflow-y-auto" role="listbox" aria-label="Found">
              {found.map(f => {
                const Icon = KIND_ICON[f.kind]
                return (
                  <li key={`${f.kind}:${f.id}`} role="option" aria-selected={false}>
                    <button type="button" onClick={() => pick(f)} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white/5 focus:bg-white/5 outline-none">
                      <Icon size={14} className="mt-0.5 flex-shrink-0 text-cyan-300" aria-label={KIND_LABEL[f.kind]} />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-slate-100">{f.name}</span>
                        <span className="block truncate text-[11px] text-slate-400">{f.detail}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {found && found.length === 0 && !busy && (
            <p className="px-2 py-2 text-[12px] text-slate-400">Nothing flying or sailing by that name now.</p>
          )}
          {found && !busy && !satsReady && onWantSats && (
            <button type="button" onClick={onWantSats} className="mx-2 mb-1 mt-0.5 inline-flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-400/5 px-2.5 py-1 text-[11px] text-cyan-200 hover:bg-cyan-400/10">
              <Satellite size={12} aria-hidden /> Search satellites too
            </button>
          )}
          {!found && (
            <p className="px-2 pt-1.5 pb-1 text-[11px] leading-snug text-slate-500">
              A flight number (BA117 or BAW117), a plane&apos;s registration, a ship&apos;s name or IMO number, or a satellite (ISS).
            </p>
          )}
        </div>
      )}
    </div>
  )
}
