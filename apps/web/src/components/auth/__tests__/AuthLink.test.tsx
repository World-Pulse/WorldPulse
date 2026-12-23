/**
 * The shared Sign in / Join link (Dec 5, 2026): one sign-in address on every page for crawlers, while a
 * reader's click or press still carries the page to come back to.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/signals/abc' }))

const { AuthLink } = await import('../AuthLink')

type Handlers = {
  onClick: (e: unknown) => void
  onPointerDown: (e: unknown) => void
  onFocus: (e: unknown) => void
}
// AuthLink's own element: a plain link whose handlers can be called directly
const linkOf = (props: Parameters<typeof AuthLink>[0]) => (AuthLink(props) as ReactElement<Handlers>).props

const click = (over: Record<string, unknown> = {}) => ({
  button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false,
  preventDefault: vi.fn(), ...over,
})

describe('AuthLink', () => {
  beforeEach(() => push.mockClear())

  it('writes the same bare sign-in address on every page, marked nofollow', () => {
    const html = renderToStaticMarkup(<AuthLink kind="login" next="/signals/abc" className="b">Sign in</AuthLink>)
    expect(html).toContain('href="/auth/login"')
    expect(html).toContain('rel="nofollow"')
    expect(html).toContain('class="b"')
    expect(html).not.toContain('next=')
    const join = renderToStaticMarkup(<AuthLink kind="register" next="/entities/x" source="map-layer">Join</AuthLink>)
    expect(join).toContain('href="/auth/register?utm_source=map-layer"')
  })

  it('a click takes the reader to sign in and back to their page', () => {
    const e = click()
    linkOf({ kind: 'login', next: '/signals/abc', children: 'Sign in' }).onClick(e)
    expect(e.preventDefault).toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith('/auth/login?next=%2Fsignals%2Fabc')
  })

  it('leaves new tabs and other buttons to the browser', () => {
    for (const over of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }, { defaultPrevented: true }]) {
      const e = click(over)
      linkOf({ kind: 'login', next: '/signals/abc', children: 'Sign in' }).onClick(e)
      expect(e.preventDefault).not.toHaveBeenCalled()
    }
    expect(push).not.toHaveBeenCalled()
  })

  it('from the home page, goes to the plain sign-in page within the site', () => {
    const home = click()
    linkOf({ kind: 'register', next: '/', children: 'Join' }).onClick(home)
    expect(home.preventDefault).toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith('/auth/register')
  })

  it('pressing or tabbing onto the link puts the page in its address (new tab, middle click, copy link)', () => {
    const props = linkOf({ kind: 'register', next: '/signals/abc', children: 'Join' })
    for (const handler of [props.onPointerDown, props.onFocus]) {
      const setAttribute = vi.fn()
      handler({ currentTarget: { setAttribute } })
      expect(setAttribute).toHaveBeenCalledWith('href', '/auth/register?next=%2Fsignals%2Fabc')
    }
  })

  it('never carries another site', () => {
    const e = click()
    linkOf({ kind: 'login', next: '//evil.example', children: 'Sign in' }).onClick(e)
    expect(push).toHaveBeenCalledWith('/auth/login')
  })
})

describe('sign-in links on every page', () => {
  const read = (...p: string[]) => readFileSync(join(__dirname, '..', '..', '..', ...p), 'utf8')

  it('the menu, the comments and the follow buttons all use it', () => {
    for (const file of [['components', 'nav', 'TopNav.tsx'], ['app', 'signals', '[id]', 'DiscussionThread.tsx'],
      ['components', 'signals', 'FollowStory.tsx'], ['components', 'entities', 'FollowEntity.tsx']]) {
      const src = read(...file)
      expect(src, file.join('/')).toContain('<AuthLink')
      expect(src, file.join('/')).not.toMatch(/href=\{[^}]*auth\/(login|register)|authHref\('(login|register)', (pathname|`)/)
    }
  })

  it('crawlers holding the old addresses are sent to the page itself (nginx)', () => {
    const conf = readFileSync(join(__dirname, '..', '..', '..', '..', '..', '..', 'nginx', 'conf.d', 'worldpulse.conf'), 'utf8')
    expect(conf).toContain('map "$page_crawler|$uri|$next_page" $crawler_back')
    expect(conf).toContain('if ($crawler_back) { return 301 $crawler_back; }')
  })
})
