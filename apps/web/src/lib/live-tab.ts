/**
 * The tab's live badge (Nov 29, 2026; Devon on the favicon: "if we can make it cooler than this and maybe
 * interactive do that too"). When a breaking story the banner would show comes in while WorldPulse sits in a
 * background tab, the tab's icon gets a red count and its title a "(2)" in front; both clear when the reader comes
 * back. The stories are the banner's own (components/alerts/BreakingAlertBanner.tsx: two outlets or more, the last
 * few hours, none the reader closed), so the badge is as accurate as the banner, and it asks the API nothing more.
 *
 * The icon is drawn here: the same pulse mark as app/favicon.ico (its 32 and 48 px), its red dot grown into the count.
 */

/** How many of the stories shown now the reader hasn't had the chance to see (none shown while the tab was in front) */
export function unseen(seen: ReadonlySet<string>, shown: readonly string[]): number {
  return new Set(shown.filter(id => !seen.has(id))).size
}

/** The badge's text: 1 to 9, then 9+ */
export function badgeText(n: number): string {
  return n > 9 ? '9+' : String(n)
}

const COUNT_PREFIX = /^\(\d\+?\) /

/** The page's title with the count in front, or without one for 0 */
export function titleWithCount(title: string, n: number): string {
  const bare = title.replace(COUNT_PREFIX, '')
  return n > 0 ? `(${badgeText(n)}) ${bare}` : bare
}

const SIZE = 64
/** The pulse, in 0..1 of the icon, as in favicon.ico */
const PULSE: ReadonlyArray<readonly [number, number]> = [
  [0.15, 0.5625], [0.36, 0.5625], [0.46, 0.2], [0.58, 0.82], [0.67, 0.38], [0.73, 0.5625], [0.86, 0.5625],
]

interface CanvasLike {
  width: number
  height: number
  getContext(kind: '2d'): CanvasRenderingContext2D | null
  toDataURL(type: string): string
}

/** The icon with its count, as a PNG data address; null where a canvas can't be drawn */
export function drawBadgedIcon(n: number, doc: Pick<Document, 'createElement'> = document): string | null {
  const canvas = doc.createElement('canvas') as unknown as CanvasLike
  canvas.width = SIZE
  canvas.height = SIZE
  const c = canvas.getContext('2d')
  if (!c) return null
  // the dark disc and the pulse
  c.fillStyle = '#0d0f18'
  c.beginPath()
  c.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2)
  c.fill()
  c.strokeStyle = '#f5a623'
  c.lineWidth = 6
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.beginPath()
  PULSE.forEach(([x, y], i) => (i === 0 ? c.moveTo(x * SIZE, y * SIZE) : c.lineTo(x * SIZE, y * SIZE)))
  c.stroke()
  // the red dot, grown into the count, with a dark edge between it and the pulse
  const text = badgeText(n)
  const r = text.length > 1 ? 20 : 17
  const cx = SIZE - r
  const cy = r
  c.fillStyle = '#0d0f18'
  c.beginPath()
  c.arc(cx, cy, r + 3, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#ff3b5c'
  c.beginPath()
  c.arc(cx, cy, r, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#ffffff'
  c.font = `bold ${text.length > 1 ? 21 : 27}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(text, cx, cy + 1)
  try {
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

const ICON_LINKS = 'link[rel~="icon"]'

/**
 * Puts an icon in the tab, or with null puts the page's own icons back. Every icon link (not the iPhone's) points to
 * it, its own address and type kept on the link (data-wp-href, data-wp-type) to be put back. The links are changed,
 * never removed: the page's head is React's.
 */
export function setTabIcon(href: string | null, doc: Pick<Document, 'querySelectorAll'> = document): void {
  for (const link of Array.from(doc.querySelectorAll<HTMLLinkElement>(ICON_LINKS))) {
    if (href) {
      if (link.dataset.wpHref === undefined) {
        link.dataset.wpHref = link.getAttribute('href') ?? ''
        link.dataset.wpType = link.getAttribute('type') ?? ''
      }
      link.setAttribute('type', 'image/png')
      link.setAttribute('href', href)
    } else if (link.dataset.wpHref !== undefined) {
      link.setAttribute('href', link.dataset.wpHref)
      if (link.dataset.wpType) link.setAttribute('type', link.dataset.wpType)
      else link.removeAttribute('type')
      delete link.dataset.wpHref
      delete link.dataset.wpType
    }
  }
}
