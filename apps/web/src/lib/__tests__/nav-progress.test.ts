/**
 * The loading bar starts on a plain click on a link to another of the site's pages (Nov 29, 2026), and on nothing
 * else: new tabs, downloads, other sites and links within the same page are left to the browser.
 */
import { describe, it, expect } from 'vitest'
import { pageChangeFromClick, type AnchorLike, type ClickLike } from '../nav-progress'

const HERE = 'https://world-pulse.io/week?w=2026-W48'
const plain: ClickLike = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }
const link = (href: string, target = '', attrs: string[] = []): AnchorLike => ({ href, target, hasAttribute: n => attrs.includes(n) })

describe('which clicks start the loading bar', () => {
  it('starts for another of the site’s pages, with a new query too', () => {
    expect(pageChangeFromClick(plain, link('https://world-pulse.io/map'), HERE)).toBe(true)
    expect(pageChangeFromClick(plain, link('/countries/SD'), HERE)).toBe(true)
    expect(pageChangeFromClick(plain, link('/week?w=2026-W47'), HERE)).toBe(true)
  })

  it('leaves the same page and its anchors alone', () => {
    expect(pageChangeFromClick(plain, link('/week?w=2026-W48'), HERE)).toBe(false)
    expect(pageChangeFromClick(plain, link('/week?w=2026-W48#sudan'), HERE)).toBe(false)
  })

  it('leaves new tabs, downloads, other sites and the API to the browser', () => {
    expect(pageChangeFromClick({ ...plain, metaKey: true }, link('/map'), HERE)).toBe(false)
    expect(pageChangeFromClick({ ...plain, ctrlKey: true }, link('/map'), HERE)).toBe(false)
    expect(pageChangeFromClick({ ...plain, button: 1 }, link('/map'), HERE)).toBe(false)
    expect(pageChangeFromClick(plain, link('/map', '_blank'), HERE)).toBe(false)
    expect(pageChangeFromClick(plain, link('/map', '_self'), HERE)).toBe(true)
    expect(pageChangeFromClick(plain, link('/report.csv', '', ['download']), HERE)).toBe(false)
    expect(pageChangeFromClick(plain, link('https://www.reuters.com/world/'), HERE)).toBe(false)
    expect(pageChangeFromClick(plain, link('mailto:support@world-pulse.io'), HERE)).toBe(false)
    expect(pageChangeFromClick(plain, link('/api/v1/feed.rss'), HERE)).toBe(false)
    expect(pageChangeFromClick(plain, link('/map', '', ['data-no-progress']), HERE)).toBe(false)
    expect(pageChangeFromClick(plain, null, HERE)).toBe(false)
    expect(pageChangeFromClick(plain, { href: { baseVal: '/map' }, target: '', hasAttribute: () => false } as never, HERE)).toBe(false)
  })
})
