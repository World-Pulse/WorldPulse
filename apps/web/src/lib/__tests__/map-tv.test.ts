import { describe, it, expect, vi, afterEach } from 'vitest'
import { TV_CHANNELS, tvEmbedUrl, tvWatchUrl, tvPopupHtml, startTvPlayer, playerNews, tvFailHtml } from '../map-tv'

describe('TV_CHANNELS (live TV news on the map, Dec 7, 2026)', () => {
  it('lists each channel once, with its YouTube channel id and a real place', () => {
    expect(TV_CHANNELS.length).toBeGreaterThanOrEqual(9)
    const ids = TV_CHANNELS.map(c => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    const tubes = TV_CHANNELS.map(c => c.youtube)
    expect(new Set(tubes).size).toBe(tubes.length)
    for (const c of TV_CHANNELS) {
      expect(c.youtube).toMatch(/^UC[\w-]{22}$/)
      expect(c.countryCode).toMatch(/^[A-Z]{2}$/)
      expect(Math.abs(c.lat)).toBeLessThanOrEqual(90)
      expect(Math.abs(c.lng)).toBeLessThanOrEqual(180)
      expect(c.name.trim()).not.toBe('')
      expect(c.city.trim()).not.toBe('')
    }
  })

  it("leaves out the six whose streams wouldn't play on the site (Dec 8, 2026)", () => {
    const ids = new Set(TV_CHANNELS.map(c => c.id))
    for (const id of ['abc-news', 'ntn24', 'sky-news', 'al-jazeera-ar', 'wion', 'abc-australia']) expect(ids.has(id)).toBe(false)
  })

  it("keeps a city's channels apart, so zooming in separates them", () => {
    const spots = TV_CHANNELS.map(c => `${c.lat.toFixed(3)},${c.lng.toFixed(3)}`)
    expect(new Set(spots).size).toBe(spots.length)
  })
})

describe('tvEmbedUrl and tvWatchUrl', () => {
  it("plays the channel's live stream in YouTube's privacy-enhanced player", () => {
    expect(tvEmbedUrl('UCNye-wNBqNL5ZzHSJj3l8Bg')).toBe('https://www.youtube-nocookie.com/embed/live_stream?channel=UCNye-wNBqNL5ZzHSJj3l8Bg&autoplay=1&playsinline=1&rel=0')
    expect(tvWatchUrl('UCNye-wNBqNL5ZzHSJj3l8Bg')).toBe('https://www.youtube.com/channel/UCNye-wNBqNL5ZzHSJj3l8Bg/live')
  })

  it('refuses anything that is not a channel id', () => {
    for (const bad of ['', 'UC123', 'UCNye-wNBqNL5ZzHSJj3l8Bg&x=1', 'javascript:alert(1)', 'UCNye-wNBqNL5ZzHSJj3l8B"']) {
      expect(tvEmbedUrl(bad)).toBeNull()
      expect(tvWatchUrl(bad)).toBeNull()
    }
  })
})

describe('tvPopupHtml', () => {
  const props = { name: 'Al Jazeera English', city: 'Doha', country: 'Qatar', language: 'English', youtube: 'UCNye-wNBqNL5ZzHSJj3l8Bg' }

  it('shows a play button and loads nothing from YouTube until it is pressed', () => {
    const html = tvPopupHtml(props)
    expect(html).toContain('class="wp-tv-play"')
    expect(html).toContain('Watch live')
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('youtube-nocookie')
    expect(html).toContain('href="https://www.youtube.com/channel/UCNye-wNBqNL5ZzHSJj3l8Bg/live"')
    expect(html).toContain('Doha, Qatar · broadcasts from here')
  })

  it('writes names safely', () => {
    const html = tvPopupHtml({ ...props, name: '<img src=x onerror=alert(1)>', city: '"Doha"' })
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img src=x')
    expect(html).toContain('&quot;Doha&quot;')
  })

  it('offers no player for a bad channel id', () => {
    const html = tvPopupHtml({ ...props, youtube: 'nope' })
    expect(html).not.toContain('wp-tv-play')
    expect(html).not.toContain('Watch on YouTube')
    expect(html).toContain("This channel can't be played here")
  })
})

describe('startTvPlayer', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  const fakeRoot = () => {
    const children: unknown[] = []
    const frame = { appendChild: (el: unknown) => { children.push(el) }, children }
    const listeners: Record<string, () => void> = {}
    const button = {
      removed: false,
      addEventListener: (ev: string, fn: () => void) => { listeners[ev] = fn },
      removeEventListener: (ev: string) => { delete listeners[ev] },
      remove() { this.removed = true },
    }
    const root = { querySelector: (sel: string) => ({ '.wp-tv-frame': frame, '.wp-tv-play': button } as Record<string, unknown>)[sel] ?? null }
    return { root: root as unknown as HTMLElement, frame, button, listeners }
  }

  it('starts the stream on the press, once, and takes it out when the pop-up closes', () => {
    const made: Array<Record<string, unknown>> = []
    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        const el: Record<string, unknown> = { tag, style: {}, removed: false, remove() { el.removed = true } }
        made.push(el)
        return el
      },
    })
    const { root, frame, button, listeners } = fakeRoot()
    const onPlay = vi.fn()
    const stop = startTvPlayer(root, 'UCNye-wNBqNL5ZzHSJj3l8Bg', onPlay)
    expect(made.length).toBe(0)

    listeners.click()
    listeners.click?.()
    expect(made.length).toBe(1)
    expect(made[0].tag).toBe('iframe')
    expect(made[0].src).toBe('https://www.youtube-nocookie.com/embed/live_stream?channel=UCNye-wNBqNL5ZzHSJj3l8Bg&autoplay=1&playsinline=1&rel=0')
    expect(made[0].allow).toContain('autoplay')
    expect(made[0].referrerPolicy).toBe('strict-origin-when-cross-origin')
    expect(frame.children).toEqual([made[0]])
    expect(button.removed).toBe(true)
    expect(onPlay).toHaveBeenCalledTimes(1)

    stop()
    expect(made[0].src).toBe('about:blank')
    expect(made[0].removed).toBe(true)
  })

  it('does nothing without its pop-up or a good channel id', () => {
    expect(() => startTvPlayer(null, 'UCNye-wNBqNL5ZzHSJj3l8Bg')()).not.toThrow()
    const { root, listeners } = fakeRoot()
    startTvPlayer(root, 'nope')
    expect(listeners.click).toBeUndefined()
  })
})


describe('the channels added Dec 9, 2026, and a player that says when it will not play', () => {
  it('has the five channels, each with its own YouTube id', () => {
    const byId = new Map(TV_CHANNELS.map(c => [c.id, c]))
    for (const [id, yt] of [
      ['cna', 'UC83jt4dlz1Gjl58fzQrrKZg'], ['tvp-world', 'UCBjUPsHj7bXt24SUWNoZ0zA'], ['al-arabiya', 'UCahpxixMCwoANAftn6IxkTg'],
      ['sky-news-arabia', 'UCIJXOvggjKtCagMfxvcCzAA'], ['france-24-es', 'UCUdOoVWuWmgo1wByzcsyKDQ'],
    ]) expect(byId.get(id!)?.youtube).toBe(yt)
    expect(new Set(TV_CHANNELS.map(c => c.youtube)).size).toBe(TV_CHANNELS.length)
  })

  it("asks the player for its news only from the page's own origin", () => {
    expect(tvEmbedUrl('UCNye-wNBqNL5ZzHSJj3l8Bg', 'https://world-pulse.io')).toBe(
      'https://www.youtube-nocookie.com/embed/live_stream?channel=UCNye-wNBqNL5ZzHSJj3l8Bg&autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=https%3A%2F%2Fworld-pulse.io')
    expect(tvEmbedUrl('UCNye-wNBqNL5ZzHSJj3l8Bg', 'javascript:alert(1)')).not.toContain('origin=')
  })

  it("reads the player's errors and its playing, from YouTube only", () => {
    const yt = 'https://www.youtube-nocookie.com'
    expect(playerNews(yt, '{"event":"onError","info":150,"id":"wp-tv"}')).toEqual({ kind: 'fail', code: 150 })
    expect(playerNews(yt, { event: 'onError', info: 101 })).toEqual({ kind: 'fail', code: 101 })
    expect(playerNews(yt, '{"event":"onStateChange","info":1}')).toEqual({ kind: 'playing' })
    expect(playerNews(yt, '{"event":"infoDelivery","info":{"playerState":1}}')).toEqual({ kind: 'playing' })
    expect(playerNews(yt, '{"event":"infoDelivery","info":{"currentTime":3}}')).toBeNull()
    expect(playerNews('https://evil.example', '{"event":"onError","info":150}')).toBeNull()
    expect(playerNews(yt, 'not json')).toBeNull()
  })

  it('swaps a player that will not play for the YouTube link, and counts it', () => {
    const made: Array<Record<string, unknown>> = []
    const loadFns: Array<() => void> = []
    const posted: string[] = []
    const contentWindow = { postMessage: (m: string) => { posted.push(m) } }
    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        const el: Record<string, unknown> = { tag, style: {}, removed: false, remove() { el.removed = true }, contentWindow,
          addEventListener: (ev: string, fn: () => void) => { if (ev === 'load') loadFns.push(fn) } }
        made.push(el)
        return el
      },
    })
    let onMessage: ((e: unknown) => void) | null = null
    vi.stubGlobal('window', {
      location: { origin: 'https://world-pulse.io' },
      addEventListener: (ev: string, fn: (e: unknown) => void) => { if (ev === 'message') onMessage = fn },
      removeEventListener: () => {},
    })
    vi.useFakeTimers()
    const inserted: string[] = []
    const listeners: Record<string, () => void> = {}
    const frame = { appendChild: () => {}, insertAdjacentHTML: (_w: string, html: string) => { inserted.push(html) } }
    const button = { addEventListener: (ev: string, fn: () => void) => { listeners[ev] = fn }, removeEventListener: () => {}, remove() {} }
    const root = { querySelector: (sel: string) => ({ '.wp-tv-frame': frame, '.wp-tv-play': button } as Record<string, unknown>)[sel] ?? null } as unknown as HTMLElement
    const onFail = vi.fn()
    const stop = startTvPlayer(root, 'UCBjUPsHj7bXt24SUWNoZ0zA', undefined, onFail)
    listeners.click!()
    expect(String(made[0]!.src)).toContain('enablejsapi=1')
    loadFns[0]!()
    expect(posted.some(m => JSON.parse(m).event === 'listening')).toBe(true)
    // a message from another frame is not this player's
    onMessage!({ source: {}, origin: 'https://www.youtube-nocookie.com', data: '{"event":"onError","info":150}' })
    expect(onFail).not.toHaveBeenCalled()
    onMessage!({ source: contentWindow, origin: 'https://www.youtube-nocookie.com', data: '{"event":"onError","info":150}' })
    expect(onFail).toHaveBeenCalledWith(150)
    expect(made[0]!.removed).toBe(true)
    expect(inserted[0]).toContain('https://www.youtube.com/channel/UCBjUPsHj7bXt24SUWNoZ0zA/live')
    stop()
    vi.useRealTimers()
  })

  it('writes the link safely', () => {
    expect(tvFailHtml('https://www.youtube.com/channel/x/live"><script>')).not.toContain('<script>')
    expect(tvFailHtml(null)).not.toContain('<a ')
  })
})
