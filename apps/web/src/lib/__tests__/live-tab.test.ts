/**
 * The tab's live badge (Nov 29, 2026): new breaking stories, counted on the tab's icon and in its title while the
 * tab is in the background, and the page's own icons put back after.
 */
import { describe, it, expect } from 'vitest'
import { badgeText, drawBadgedIcon, setTabIcon, titleWithCount, unseen } from '../live-tab'

/** A <link> with the bits setTabIcon uses */
function fakeLink(attrs: Record<string, string>) {
  const a = { ...attrs }
  return {
    dataset: {} as Record<string, string | undefined>,
    getAttribute: (k: string) => a[k] ?? null,
    setAttribute: (k: string, v: string) => { a[k] = v },
    removeAttribute: (k: string) => { delete a[k] },
    attrs: a,
  }
}

describe('the tab’s live badge', () => {
  it('counts only the stories the reader hasn’t had the chance to see', () => {
    expect(unseen(new Set(['a', 'b']), ['a', 'b'])).toBe(0)
    expect(unseen(new Set(['a', 'b']), ['c', 'a', 'd', 'c'])).toBe(2)
    expect(unseen(new Set(), [])).toBe(0)
  })

  it('puts the count in front of the title, once, and takes it away', () => {
    const title = 'Live World Map — WorldPulse'
    expect(titleWithCount(title, 2)).toBe('(2) Live World Map — WorldPulse')
    expect(titleWithCount('(2) Live World Map — WorldPulse', 3)).toBe('(3) Live World Map — WorldPulse')
    expect(titleWithCount('(9+) Live World Map — WorldPulse', 0)).toBe(title)
    expect(titleWithCount(title, 14)).toBe('(9+) Live World Map — WorldPulse')
    // a title that starts with a year in brackets keeps it
    expect(titleWithCount('(2026) Review — WorldPulse', 0)).toBe('(2026) Review — WorldPulse')
    expect(badgeText(1)).toBe('1')
    expect(badgeText(10)).toBe('9+')
  })

  it('points every icon link at the badge and puts the page’s own back', () => {
    const ico = fakeLink({ rel: 'icon', href: '/favicon.ico', type: 'image/x-icon' })
    const png = fakeLink({ rel: 'icon', href: '/icon.png?abc', type: 'image/png' })
    const bare = fakeLink({ rel: 'icon', href: '/x.png' })
    const doc = { querySelectorAll: (sel: string) => (sel === 'link[rel~="icon"]' ? [ico, png, bare] : []) }
    setTabIcon('data:image/png;base64,AAA', doc as never)
    for (const l of [ico, png, bare]) expect(l.attrs).toMatchObject({ href: 'data:image/png;base64,AAA', type: 'image/png' })
    // a second count keeps the page's own addresses, not the first badge's
    setTabIcon('data:image/png;base64,BBB', doc as never)
    expect(ico.dataset.wpHref).toBe('/favicon.ico')
    setTabIcon(null, doc as never)
    expect(ico.attrs).toEqual({ rel: 'icon', href: '/favicon.ico', type: 'image/x-icon' })
    expect(png.attrs).toEqual({ rel: 'icon', href: '/icon.png?abc', type: 'image/png' })
    expect(bare.attrs).toEqual({ rel: 'icon', href: '/x.png' })
    expect(ico.dataset.wpHref).toBeUndefined()
  })

  it('draws the pulse and the count, or nothing where there is no canvas', () => {
    const calls: string[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, k) => (typeof k === 'string' && ['beginPath', 'arc', 'fill', 'moveTo', 'lineTo', 'stroke', 'fillText'].includes(k)
        ? (...args: unknown[]) => { calls.push(`${k}${k === 'fillText' ? `:${String(args[0])}` : ''}`) }
        : undefined),
      set: () => true,
    })
    const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => 'data:image/png;base64,ICON' }
    expect(drawBadgedIcon(3, { createElement: () => canvas } as never)).toBe('data:image/png;base64,ICON')
    expect(canvas.width).toBe(64)
    expect(calls).toContain('fillText:3')
    expect(calls.filter(c => c === 'lineTo')).toHaveLength(6)
    const none = { width: 0, height: 0, getContext: () => null, toDataURL: () => '' }
    expect(drawBadgedIcon(3, { createElement: () => none } as never)).toBeNull()
  })
})
