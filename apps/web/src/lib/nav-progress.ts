/**
 * Which clicks start the loading bar (components/nav/NavProgress.tsx, Nov 29, 2026): a plain click on a link to
 * another of the site's pages. Not a click that opens a new tab or window, downloads, or stays on the same page (an
 * anchor further down it), nor a link to another site (the browser shows its own loading there).
 */

export interface ClickLike {
  button: number
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

export interface AnchorLike {
  href: string
  target: string
  hasAttribute(name: string): boolean
}

/** The address's page: its path and query, without the part after # */
export function pageOf(url: URL): string {
  return `${url.pathname}${url.search}`
}

/** Whether a click on this link leads to another of the site's pages */
export function pageChangeFromClick(click: ClickLike, anchor: AnchorLike | null, here: string): boolean {
  // (an SVG link's href is an object, not an address)
  if (!anchor || typeof anchor.href !== 'string') return false
  if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return false
  if (anchor.target && anchor.target !== '_self') return false
  if (anchor.hasAttribute('download') || anchor.hasAttribute('data-no-progress')) return false
  let to: URL
  let from: URL
  try {
    from = new URL(here)
    to = new URL(anchor.href, from)
  } catch {
    return false
  }
  if (to.origin !== from.origin) return false
  if (to.protocol !== 'http:' && to.protocol !== 'https:') return false
  // the API's own addresses (files, feeds) aren't pages
  if (to.pathname.startsWith('/api/')) return false
  return pageOf(to) !== pageOf(from)
}
