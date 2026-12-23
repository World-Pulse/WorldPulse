/**
 * Share links for a story (plan G3, Oct 11, 2026). The story page only
 * copied its address. Each network's link carries utm tags, so the reader
 * count by channel (plan G1) shows which network brought a reader back even
 * when the app hides where a click came from.
 */

export type ShareNetwork = 'x' | 'linkedin' | 'telegram' | 'bluesky' | 'whatsapp'

export interface ShareLink { network: ShareNetwork; label: string; href: string }

/** The X account shares mention ("via @WorldPulse_io") */
export const X_HANDLE = 'WorldPulse_io'

/**
 * The hour a share link carries for a page whose picture changes (Nov 29, 2026; Devon: "Yes it seems to make
 * sense"). X reads a link's picture again only about once a week and keeps pictures by their address, so a post
 * linking the live list could show a picture days older than its words. A new hour is a new address: X fetches the
 * page and its picture afresh. "2026-11-29T23", in UTC.
 */
export function hourStamp(ms: number): string {
  return new Date(ms).toISOString().slice(0, 13)
}

/** A page address with the hour (`at`): "https://world-pulse.io/under-reported?at=2026-11-29T23" */
export function stampUrl(url: string, at: string): string {
  const u = new URL(url)
  u.searchParams.set('at', at)
  return u.toString()
}

/** A post's printed address with the hour: "world-pulse.io/under-reported?at=2026-11-29T23" */
export const stampLink = (link: string, at: string): string => `${link}${link.includes('?') ? '&' : '?'}at=${at}`

/** A page address with utm tags for one network (any tags already there are replaced) */
export function withUtm(url: string, source: string, campaign = 'story'): string {
  const u = new URL(url)
  u.searchParams.set('utm_source', source)
  u.searchParams.set('utm_medium', 'share')
  u.searchParams.set('utm_campaign', campaign)
  return u.toString()
}

/**
 * One link per network, each opening that network's own post box. `campaign`
 * names the kind of page in the utm tags: story, entity (Oct 13, 2026), entities.
 */
export function shareLinks(url: string, title: string, campaign = 'story', longText?: string): ShareLink[] {
  // a post's paragraphs keep their line breaks (lib/post-text.ts, Nov 29, 2026); other runs of space become one
  const tidy = (text: string) => text.replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  // X and Bluesky count characters: they get the short words; Telegram and WhatsApp the whole post when there is one
  const t = tidy(title)
  const long = longText ? tidy(longText) : t
  const q = encodeURIComponent
  const tagged = (source: string) => withUtm(url, source, campaign)
  return [
    { network: 'x', label: 'X', href: `https://x.com/intent/post?text=${q(t)}&url=${q(tagged('x'))}&via=${X_HANDLE}` },
    { network: 'linkedin', label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${q(tagged('linkedin'))}` },
    { network: 'telegram', label: 'Telegram', href: `https://t.me/share/url?url=${q(tagged('telegram'))}&text=${q(long)}` },
    { network: 'bluesky', label: 'Bluesky', href: `https://bsky.app/intent/compose?text=${q(`${t} ${tagged('bluesky')}`)}` },
    { network: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/?text=${q(`${long} ${tagged('whatsapp')}`)}` },
  ]
}
