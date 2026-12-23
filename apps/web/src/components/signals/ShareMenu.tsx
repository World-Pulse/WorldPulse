'use client'

/**
 * The story page's Share button (plan G3): X, LinkedIn, Telegram, Bluesky,
 * WhatsApp, the phone's own share sheet where there is one, and Copy link.
 * It used to copy the address only. Also on entity pages and /entities
 * (Oct 13, 2026), with their own utm campaign. On a story's page only, it
 * also offers "Embed this card" (plan G20): the code for the story's
 * "Verified · N outlets" card, light or dark, with a preview.
 *
 * With a post (Nov 29, 2026, the map roadmap's first upgrade, lib/post-text.ts): the page's share picture and the
 * words to post with it, built from the picture's own data, and "Copy post text"; the networks' post boxes start
 * with those words too. "Save picture" (Nov 29, 2026, Devon: "Yes it seems to make sense") saves that same picture,
 * so it can be posted as a picture rather than a link preview: LinkedIn shows link-preview posts to fewer people.
 * On a phone it opens the phone's share sheet (Save Image, or an app, with the post's words).
 *
 * Unless the page's picture never changes (`fixed`: a finished week), its links carry the hour of its figures
 * (Nov 29, 2026, lib/share-links.ts hourStamp): X keeps a link's picture for about a week, and a new address makes it
 * fetch the picture as it is now.
 */

import { useEffect, useRef, useState } from 'react'
import { hourStamp, shareLinks, stampLink, stampUrl, withUtm } from '@/lib/share-links'
import { CARD_HEIGHT, cardUrl, storyEmbedCode, type CardTheme } from '@/lib/embed-card'
import { PAGE_FRESH_MINUTES, pictureName, postFreshness, postText, POST_FRESH_HOURS, type Post } from '@/lib/post-text'
import { count, sharePage } from '@/lib/counts'

/** Copies text, keeping its lines (a textarea where the clipboard can't be used: an input drops line breaks) */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    document.body.removeChild(area)
  }
}

/** The page's own share picture, as the networks are told of it */
function sharePicture(): string | null {
  const meta = document.querySelector('meta[property="og:image"]') ?? document.querySelector('meta[name="twitter:image"]')
  return meta?.getAttribute('content') || null
}

export function ShareMenu({ title, campaign = 'story', label = 'Share this story', embedId, post, fixed = false }: {
  title: string
  campaign?: string
  label?: string
  /** A story page's report id: adds "Embed this card" */
  embedId?: string
  /** The words to post with the page's share picture (lib/post-text.ts) */
  post?: Post
  /** The page's picture never changes (a finished week): its links carry no hour */
  fixed?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [postCopied, setPostCopied] = useState(false)
  // the share picture, fetched once when the menu opens: shown from these bytes and saved from them
  const [picture, setPicture] = useState<{ url: string; file: File } | null>(null)
  const [pictureSaved, setPictureSaved] = useState<'saved' | 'failed' | null>(null)
  // when the page got its figures, and when the menu was opened: the post's figures are judged against them
  const [loadedAt] = useState(() => Date.now())
  const [openedAt, setOpenedAt] = useState(0)
  const [embedding, setEmbedding] = useState(false)
  const [theme, setTheme] = useState<CardTheme>('light')
  const [codeCopied, setCodeCopied] = useState(false)
  const [canNativeShare, setCanNativeShare] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => { setCanNativeShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function') }, [])
  // the picture is looked up when the menu opens, so it loads only for people who share
  const hasPost = !!post
  useEffect(() => {
    if (!open || !hasPost) return
    const src = sharePicture()
    if (!src) return
    let gone = false
    let objectUrl: string | null = null
    fetch(src)
      .then(r => (r.ok ? r.blob() : Promise.reject(new Error(`picture ${r.status}`))))
      .then(blob => {
        if (gone) return
        objectUrl = URL.createObjectURL(blob)
        setPicture({ url: objectUrl, file: new File([blob], pictureName(window.location.pathname, new Date()), { type: blob.type || 'image/png' }) })
      })
      .catch(() => { if (!gone) setPicture(null) })
    return () => { gone = true; if (objectUrl) URL.revokeObjectURL(objectUrl); setPicture(null) }
  }, [open, hasPost])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  // the hour the links carry: that of the post's figures when they change, else of opening the menu
  const asOf = post?.asOf ? Date.parse(post.asOf) : NaN
  const at = fixed ? null : hourStamp(Number.isFinite(asOf) ? asOf : openedAt || Date.now())
  const pageUrl = () => {
    const url = window.location.origin + window.location.pathname
    return at ? stampUrl(url, at) : url
  }
  /** The post as copied and shared: its address with the hour */
  const linked = (p: Post): Post => (at ? { ...p, link: stampLink(p.link, at) } : p)

  // how old the post's figures are, when they change, as of opening the menu (the reader's clock)
  const fresh = open && post ? postFreshness(post.asOf, openedAt, loadedAt) : null
  const usable = post && !fresh?.stale ? post : undefined

  async function copy() {
    await copyText(pageUrl())
    setCopied(true)
    setTimeout(() => { setCopied(false); setOpen(false) }, 1500)
  }

  async function copyPost() {
    if (!usable) return
    await copyText(postText(linked(usable)))
    setPostCopied(true)
    setTimeout(() => setPostCopied(false), 2000)
    // how often post texts are copied, by page (lib/counts.ts: a daily total, nothing else)
    count(`share.copy.${sharePage(window.location.pathname)}`)
  }

  // a phone's share sheet takes the picture (Save Image, or an app with the words); a computer saves it as a file.
  // Nothing is awaited before the share sheet opens: a phone opens it only straight from the tap.
  function savePicture() {
    if (!picture) return
    const done = (result: 'saved' | 'failed') => {
      setPictureSaved(result)
      setTimeout(() => setPictureSaved(null), 2500)
      if (result === 'saved') count(`share.picture.${sharePage(window.location.pathname)}`)
    }
    const phone = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
    if (phone && typeof navigator.canShare === 'function' && navigator.canShare({ files: [picture.file] })) {
      navigator.share({ files: [picture.file], ...(usable ? { text: postText(linked(usable)) } : {}) })
        .then(() => done('saved'))
        .catch((e: unknown) => { if ((e as Error)?.name !== 'AbortError') done('failed') })
      return
    }
    const a = document.createElement('a')
    a.href = picture.url
    a.download = picture.file.name
    document.body.appendChild(a)
    a.click()
    a.remove()
    done('saved')
  }

  const saveButton = picture && (
    <button type="button" onClick={savePicture} data-save-picture className="mt-2 w-full rounded-lg border border-wp-amber/60 text-wp-amber hover:bg-wp-amber/10 font-semibold text-[12px] py-2 min-h-[40px]">
      {pictureSaved === 'saved' ? 'Picture saved' : pictureSaved === 'failed' ? "Couldn't save it" : 'Save picture'}
    </button>
  )

  const embedCode = () => (embedId ? storyEmbedCode(window.location.origin, embedId, title, theme) : '')

  async function copyCode() {
    const code = embedCode()
    try {
      await navigator.clipboard.writeText(code)
      setCodeCopied(true)
      setTimeout(() => setCodeCopied(false), 2000)
    } catch { /* the code stays selectable in the box */ }
  }

  async function nativeShare() {
    try {
      await navigator.share({ title, ...(usable ? { text: usable.body } : {}), url: withUtm(pageUrl(), 'device', campaign) })
      setOpen(false)
    } catch { /* closed without sharing */ }
  }

  const item = 'flex items-center w-full px-3 py-2.5 rounded-lg font-mono text-[11px] text-wp-text2 hover:bg-white/5 hover:text-wp-text transition-colors min-h-[40px] text-left'

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => { setEmbedding(false); setCodeCopied(false); setOpenedAt(Date.now()); setOpen(o => !o) }}
        className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-full border border-white/10 font-mono text-[10px] text-wp-text3 hover:border-white/20 hover:text-wp-text2 transition-all min-h-[44px]"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
        Share
      </button>
      {open && embedding && embedId && (
        <EmbedCardPanel
          code={embedCode()}
          previewSrc={cardUrl(window.location.origin, embedId, theme)}
          theme={theme}
          copied={codeCopied}
          onTheme={t => { setTheme(t); setCodeCopied(false) }}
          onCopy={copyCode}
        />
      )}
      {open && !embedding && (
        <div className={`absolute right-0 top-full mt-2 z-40 ${post ? 'w-80 max-w-[calc(100vw-24px)]' : 'w-48'} p-1.5 rounded-xl border border-white/10 bg-wp-s2 shadow-2xl`}>
          {post && (
            <div className="px-1.5 pt-1.5 pb-2.5 mb-1 border-b border-white/10">
              <p className="font-mono text-[10px] tracking-widest text-wp-text3 mb-2">POST IT</p>
              {picture && (
                // the picture X, LinkedIn and the rest show with the link
                // eslint-disable-next-line @next/next/no-img-element
                <img src={picture.url} alt="The picture this page shows when it is posted" width={1200} height={630} onError={() => setPicture(null)} className="w-full h-auto rounded-lg border border-white/10 bg-black/30" />
              )}
              {usable ? (
                <>
                  <p data-post-text className="mt-2 max-h-44 overflow-y-auto whitespace-pre-line break-words text-[12px] leading-snug text-wp-text2">{postText(linked(usable))}</p>
                  {fresh && <p data-post-age className="mt-1 font-mono text-[10px] text-wp-text3">{fresh.label}</p>}
                  {/* post the picture itself with the words, rather than a link preview: see the note at the top */}
                  <div className={picture ? 'grid grid-cols-2 gap-2' : ''}>
                    <button type="button" onClick={copyPost} className="mt-2 w-full rounded-lg bg-wp-amber hover:bg-wp-amber/90 text-black font-semibold text-[12px] py-2 min-h-[40px]">
                      {postCopied ? 'Post text copied' : 'Copy post text'}
                    </button>
                    {saveButton}
                  </div>
                </>
              ) : (
                // figures too old to post, or a page open so long its picture may already say something newer
                <>
                  <p data-post-stale={fresh?.stale || undefined} className="mt-2 text-[12px] leading-snug text-wp-text3">
                    {fresh?.stale === 'page'
                      ? `This page has been open more than ${PAGE_FRESH_MINUTES} minutes, so its figures may have moved on. Reload it for a ready post.`
                      : `These figures are more than ${POST_FRESH_HOURS} hours old, so there is no ready post until they refresh.`}
                  </p>
                  {/* the picture is drawn now, so it can still be saved on its own */}
                  {saveButton}
                </>
              )}
            </div>
          )}
          <div role="menu" aria-label={label}>
            {shareLinks(pageUrl(), usable ? (usable.short ?? usable.body) : title, campaign, usable?.body).map(l => (
              <a key={l.network} role="menuitem" href={l.href} target="_blank" rel="noopener noreferrer" className={item} onClick={() => setOpen(false)}>
                {l.label}
              </a>
            ))}
            {canNativeShare && (
              <button role="menuitem" onClick={nativeShare} className={item}>More…</button>
            )}
            <button role="menuitem" onClick={copy} className={item}>
              {copied ? <span style={{ color: '#00e676' }}>Link copied</span> : 'Copy link'}
            </button>
            {embedId && (
              <button role="menuitem" onClick={() => setEmbedding(true)} className={item}>Embed this card</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** "Embed this card" (plan G20): light or dark, a preview, the code and a copy button */
export function EmbedCardPanel({ code, previewSrc, theme, copied, onTheme, onCopy }: {
  code: string
  previewSrc: string
  theme: CardTheme
  copied: boolean
  onTheme: (theme: CardTheme) => void
  onCopy: () => void
}) {
  return (
    <div role="dialog" aria-label="Embed this card" className="absolute right-0 top-full mt-2 z-40 w-[320px] max-w-[calc(100vw-24px)] p-3 rounded-xl border border-white/10 bg-wp-s2 shadow-2xl">
      <div className="flex items-center justify-between mb-2">
        <span className="font-mono text-[10px] text-wp-text3 tracking-widest">EMBED THIS CARD</span>
        <span className="flex gap-1" role="group" aria-label="Card colours">
          {(['light', 'dark'] as const).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => onTheme(t)}
              aria-pressed={theme === t}
              className={`px-2 py-1 rounded-md font-mono text-[10px] border ${theme === t ? 'border-wp-amber text-wp-amber' : 'border-white/10 text-wp-text3 hover:text-wp-text2'}`}
            >
              {t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </span>
      </div>
      <iframe
        key={previewSrc}
        src={previewSrc}
        title="Preview of the card"
        height={CARD_HEIGHT}
        loading="lazy"
        className="w-full rounded-xl border-0 bg-transparent"
      />
      <textarea
        readOnly
        value={code}
        rows={4}
        aria-label="Embed code"
        onFocus={e => e.currentTarget.select()}
        className="mt-2 w-full resize-none rounded-lg bg-black/40 border border-white/10 p-2 font-mono text-[10px] text-wp-text2"
      />
      <button
        type="button"
        onClick={onCopy}
        className="mt-2 w-full rounded-lg border border-white/12 px-3 py-1.5 font-mono text-[11px] text-wp-text2 hover:text-white min-h-[36px]"
      >
        {copied ? 'Copied!' : 'Copy code'}
      </button>
      <p className="mt-2 text-[10px] text-wp-text3 leading-relaxed">Paste it into a page: it shows this story&apos;s outlet count, kept up to date, and links back here.</p>
    </div>
  )
}
