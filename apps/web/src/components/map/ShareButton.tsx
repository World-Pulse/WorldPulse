'use client'

/**
 * ShareButton.tsx — BAT-15
 * Floating share button (bottom-right of map).
 * - Click → copy permalink to clipboard + toast
 * - Expanded menu: Twitter, Reddit, copy link, QR code
 */

import { useState, useRef, useEffect, useCallback } from 'react'
import { usePathname } from 'next/navigation'
import { buildShareUrl, type MapPermalinkState } from '@/lib/map-permalink'
import { dayPost, mapPost, postText, type Post } from '@/lib/post-text'
import { hourStamp, stampLink, stampUrl } from '@/lib/share-links'
import { copyText } from '@/components/signals/ShareMenu'
import { count } from '@/lib/counts'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'
/** A morning video's own address: its share picture is that day's card (app/map/day/[date]) */
const DAY_PATH = /^\/map\/day\/(\d{4}-\d{2}-\d{2})$/

/**
 * The words to post with the map's share picture (Nov 29, 2026: lib/post-text.ts), read when the menu opens from the
 * picture's own data: the day's counts (GET /api/v1/signals/count, lib/map-card-image.tsx), or on a morning video's
 * address that day's saved card (lib/map-day-card-image.tsx). Null when there are no figures to post.
 */
async function loadPost(pathname: string): Promise<Post | null> {
  const day = DAY_PATH.exec(pathname)?.[1]
  if (day) {
    const res = await fetch(`/uploads/video/world-in-60s-${day}.json`)
    if (!res.ok) return null
    const c = await res.json() as { date?: unknown; reports?: unknown; outlets?: unknown; countries?: unknown }
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0)
    return c.date === day && n(c.reports) > 0 && n(c.outlets) > 0 && n(c.countries) > 0
      ? dayPost({ date: day, reports: n(c.reports), outlets: n(c.outlets) }, `/map/day/${day}`)
      : null
  }
  const res = await fetch(`${API_URL}/api/v1/signals/count`)
  if (!res.ok) return null
  const d = ((await res.json()) as { data?: { verified24h?: unknown; outlets24h?: unknown } }).data
  const verified24h = Number(d?.verified24h) || 0
  const outlets24h = Number(d?.outlets24h) || 0
  return verified24h > 0 || outlets24h > 0 ? mapPost({ verified24h, outlets24h }) : null
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface ShareButtonProps {
  /** Current map state to encode into the permalink. */
  getState: () => MapPermalinkState
  /** The iframe code for the current view; adds "Embed this map" to the menu (G17) */
  getEmbedCode?: () => string
  /** Optional: position override. Defaults to bottom-right. */
  className?: string
}

// ─── QR Code generator (inline, no external canvas dep at runtime) ────────────

/**
 * Generates a minimal QR-code SVG using the `qrcode` npm package loaded
 * dynamically on the client. Falls back to a placeholder if the module
 * is not yet loaded.
 */
async function generateQrSvg(url: string): Promise<string> {
  try {
    const QRCode = await import('qrcode')
    return await QRCode.toString(url, {
      type: 'svg',
      margin: 1,
      color: { dark: '#e2e8f0', light: '#06070d' },
      width: 200,
    })
  } catch {
    // Fallback: plain SVG placeholder
    return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
      <rect width="200" height="200" fill="#06070d"/>
      <text x="100" y="105" text-anchor="middle" font-size="12" fill="#8892a4">QR unavailable</text>
    </svg>`
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ShareButton({ getState, getEmbedCode, className = '' }: ShareButtonProps) {
  const [open,     setOpen]     = useState(false)
  const [copied,   setCopied]   = useState(false)
  const [qrSvg,    setQrSvg]    = useState<string | null>(null)
  const [qrOpen,   setQrOpen]   = useState(false)
  const [shareUrl, setShareUrl] = useState('')
  const [embedCode, setEmbedCode] = useState<string | null>(null)
  const [embedCopied, setEmbedCopied] = useState(false)
  const [post, setPost] = useState<Post | null>(null)
  const [postCopied, setPostCopied] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const pathname = usePathname() ?? '/map'

  // The post, read when the menu opens (so its figures are the picture's at that moment)
  useEffect(() => {
    if (!open) return
    let gone = false
    loadPost(pathname).then(p => { if (!gone) setPost(p) }).catch(() => { /* no post: the menu stays as it was */ })
    return () => { gone = true }
  }, [open, pathname])

  // Close menu when clicking outside
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  // The map's picture is the day's figures, so its links carry the hour (Nov 29, 2026, lib/share-links.ts hourStamp):
  // X fetches the picture as it is now. A morning video's day never changes and keeps its plain address.
  const fixed = DAY_PATH.test(pathname)
  const buildUrl = useCallback(() => {
    const url = buildShareUrl(getState())
    return fixed || !url ? url : stampUrl(url, hourStamp(Date.now()))
  }, [getState, fixed])
  const linked = useCallback((p: Post): Post => (fixed ? p : { ...p, link: stampLink(p.link, hourStamp(Date.now())) }), [fixed])

  const handleMainClick = useCallback(async () => {
    const url = buildUrl()
    setShareUrl(url)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard denied — fall through to show menu
    }
    setOpen(v => !v)
  }, [buildUrl])

  const handleCopyLink = useCallback(async () => {
    const url = shareUrl || buildUrl()
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* ignore */ }
  }, [shareUrl, buildUrl])

  const handleCopyPost = useCallback(async () => {
    if (!post) return
    await copyText(postText(linked(post)))
    setPostCopied(true)
    setTimeout(() => setPostCopied(false), 2000)
    // how often post texts are copied (lib/counts.ts: a daily total, nothing else); a day's map is its day
    count(fixed ? 'share.copy.day' : 'share.copy.map')
  }, [post, linked, fixed])

  const handleShareTwitter = useCallback(() => {
    const url = shareUrl || buildUrl()
    // the post's words when they are in, with this view's own address
    const tweet = encodeURIComponent(
      post ? `${post.body}\n\n${url}` : `WorldPulse live intelligence map 🌍 ${url} — real-time signals, wind flow, historical playback`
    )
    window.open(`https://x.com/intent/post?text=${tweet}`, '_blank', 'noopener,noreferrer')
    setOpen(false)
  }, [shareUrl, buildUrl, post])

  const handleShareReddit = useCallback(() => {
    const url = shareUrl || buildUrl()
    const title = encodeURIComponent('WorldPulse — real-time global intelligence map')
    window.open(
      `https://reddit.com/submit?url=${encodeURIComponent(url)}&title=${title}`,
      '_blank', 'noopener,noreferrer'
    )
    setOpen(false)
  }, [shareUrl, buildUrl])

  const handleEmbed = useCallback(() => {
    setEmbedCode(code => (code === null && getEmbedCode ? getEmbedCode() : null))
    setEmbedCopied(false)
  }, [getEmbedCode])

  const handleCopyEmbed = useCallback(async () => {
    if (!embedCode) return
    try {
      await navigator.clipboard.writeText(embedCode)
      setEmbedCopied(true)
      setTimeout(() => setEmbedCopied(false), 2000)
    } catch { /* the code is shown to select by hand */ }
  }, [embedCode])

  const handleShowQr = useCallback(async () => {
    const url = shareUrl || buildUrl()
    if (!qrSvg) {
      const svg = await generateQrSvg(url)
      setQrSvg(svg)
    }
    setQrOpen(v => !v)
  }, [shareUrl, buildUrl, qrSvg])

  return (
    <div
      ref={menuRef}
      className={`absolute bottom-14 right-3 z-30 flex flex-col items-end gap-2 ${className}`}
    >
      {/* QR panel */}
      {qrOpen && qrSvg && (
        <div className="bg-[rgba(6,7,13,0.97)] border border-[rgba(255,255,255,0.12)] rounded-xl p-3 shadow-2xl backdrop-blur-xl">
          <div className="font-mono text-[10px] text-wp-text3 mb-2 text-center">Scan to open</div>
          <div
            className="rounded-lg overflow-hidden"
            style={{ width: 160, height: 160 }}
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
        </div>
      )}

      {/* Embed code (G17) */}
      {embedCode !== null && (
        <div className="w-[280px] max-w-[calc(100vw-24px)] bg-[rgba(6,7,13,0.97)] border border-[rgba(255,255,255,0.12)] rounded-xl p-3 shadow-2xl backdrop-blur-xl">
          <div className="font-mono text-[10px] text-wp-text3 tracking-widest mb-2">EMBED THIS MAP</div>
          <textarea
            readOnly
            value={embedCode}
            rows={5}
            aria-label="Embed code"
            onFocus={e => e.currentTarget.select()}
            className="w-full resize-none rounded-lg bg-black/40 border border-white/10 p-2 font-mono text-[10px] text-wp-text2"
          />
          <button
            type="button"
            onClick={handleCopyEmbed}
            className="mt-2 w-full rounded-lg border border-white/12 px-3 py-1.5 font-mono text-[11px] text-wp-text2 hover:text-white"
          >
            {embedCopied ? 'Copied!' : 'Copy code'}
          </button>
          <div className="mt-2 text-[10px] text-wp-text3">Paste it into a page: it shows this topic, severity and time window, live.</div>
        </div>
      )}

      {/* Share menu */}
      {open && (
        <div className="bg-[rgba(6,7,13,0.97)] border border-[rgba(255,255,255,0.12)] rounded-xl shadow-2xl backdrop-blur-xl overflow-hidden min-w-[180px]">
          <div className="px-3 py-2 border-b border-[rgba(255,255,255,0.07)]">
            <div className="font-mono text-[10px] text-wp-text3 tracking-widest">SHARE THIS VIEW</div>
          </div>

          {post && (
            <div className="px-3 py-2.5 border-b border-[rgba(255,255,255,0.07)] w-[280px] max-w-[calc(100vw-24px)]">
              <p data-post-text className="whitespace-pre-line break-words text-[11px] leading-snug text-wp-text2">{postText(linked(post))}</p>
              <button
                type="button"
                onClick={handleCopyPost}
                className="mt-2 w-full rounded-lg bg-wp-amber hover:bg-wp-amber/90 text-black font-semibold text-[11px] py-1.5 min-h-[32px]"
              >
                {postCopied ? 'Post text copied' : 'Copy post text'}
              </button>
            </div>
          )}

          <button
            onClick={handleCopyLink}
            className="flex items-center gap-2.5 w-full px-3 py-2.5 text-left text-[12px] text-wp-text2 hover:bg-[rgba(255,255,255,0.05)] transition-colors"
          >
            <span className="text-[14px]">{copied ? '✅' : '🔗'}</span>
            <span>{copied ? 'Copied!' : 'Copy link'}</span>
          </button>

          <button
            onClick={handleShareTwitter}
            className="flex items-center gap-2.5 w-full px-3 py-2.5 text-left text-[12px] text-wp-text2 hover:bg-[rgba(255,255,255,0.05)] transition-colors"
          >
            <span className="text-[14px]">𝕏</span>
            <span>Share on X / Twitter</span>
          </button>

          <button
            onClick={handleShareReddit}
            className="flex items-center gap-2.5 w-full px-3 py-2.5 text-left text-[12px] text-wp-text2 hover:bg-[rgba(255,255,255,0.05)] transition-colors"
          >
            <span className="text-[14px]">🔴</span>
            <span>Share on Reddit</span>
          </button>

          {getEmbedCode && (
            <button
              onClick={handleEmbed}
              className="flex items-center gap-2.5 w-full px-3 py-2.5 text-left text-[12px] text-wp-text2 hover:bg-[rgba(255,255,255,0.05)] transition-colors"
            >
              <span className="text-[14px]">&lt;/&gt;</span>
              <span>{embedCode !== null ? 'Hide embed code' : 'Embed this map'}</span>
            </button>
          )}

          <button
            onClick={handleShowQr}
            className="flex items-center gap-2.5 w-full px-3 py-2.5 text-left text-[12px] text-wp-text2 hover:bg-[rgba(255,255,255,0.05)] transition-colors border-t border-[rgba(255,255,255,0.07)]"
          >
            <span className="text-[14px]">📱</span>
            <span>{qrOpen ? 'Hide QR code' : 'Show QR code'}</span>
          </button>
        </div>
      )}

      {/* Main FAB */}
      <button
        onClick={handleMainClick}
        title="Share this map view"
        className={`
          flex items-center gap-1.5 px-3 py-2 rounded-xl
          border font-mono text-[11px] transition-all shadow-lg
          backdrop-blur-xl
          ${copied
            ? 'border-[rgba(34,197,94,0.6)] text-[#4ade80] bg-[rgba(34,197,94,0.12)]'
            : open
              ? 'border-[rgba(251,191,36,0.6)] text-[#fbbf24] bg-[rgba(251,191,36,0.1)]'
              : 'border-[rgba(255,255,255,0.12)] text-wp-text2 bg-[rgba(6,7,13,0.85)] hover:border-[rgba(255,255,255,0.25)] hover:text-white'
          }
        `}
      >
        <span>{copied ? '✅' : '🔗'}</span>
        <span>{copied ? 'COPIED!' : 'SHARE'}</span>
      </button>
    </div>
  )
}

export default ShareButton
