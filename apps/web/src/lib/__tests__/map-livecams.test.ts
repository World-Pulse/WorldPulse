import { describe, it, expect, vi, afterEach } from 'vitest'
import { LIVE_CAMS, LIVE_CAM_FAIL, liveCamEmbedUrl, liveCamWatchUrl, liveCamPopupHtml } from '../map-livecams'
import { startYoutubePlayer, tvFailHtml } from '../map-tv'

describe('LIVE_CAMS (live video cameras on the map, Dec 9, 2026)', () => {
  it('lists each camera once, with its stream and a real place', () => {
    expect(LIVE_CAMS.length).toBe(13)
    expect(new Set(LIVE_CAMS.map(c => c.id)).size).toBe(LIVE_CAMS.length)
    expect(new Set(LIVE_CAMS.map(c => c.video)).size).toBe(LIVE_CAMS.length)
    for (const c of LIVE_CAMS) {
      expect(c.id).toMatch(/^cam-[a-z-]+$/)
      expect(c.video).toMatch(/^[\w-]{11}$/)
      expect(c.name.length).toBeGreaterThan(2)
      expect(c.operator.length).toBeGreaterThan(1)
      expect(Math.abs(c.lat)).toBeLessThanOrEqual(90)
      expect(Math.abs(c.lng)).toBeLessThanOrEqual(180)
    }
  })

  it('has the places Devon asked about and the famous ones, one camera a place', () => {
    const names = LIVE_CAMS.map(c => c.name)
    for (const n of ['Times Square', 'Shibuya Crossing', 'Western Wall', 'Masjid al-Haram', 'Grand Canal', 'Sydney Harbour']) expect(names).toContain(n)
    expect(new Set(names).size).toBe(names.length)
  })

  it("keeps out See Jackson Hole's stream, which doesn't play inside other sites", () => {
    expect(LIVE_CAMS.some(c => c.video === 'J05gAbj2eBQ')).toBe(false)
  })
})

describe('liveCamEmbedUrl and liveCamWatchUrl', () => {
  it("plays the camera's stream in YouTube's privacy-enhanced player, and asks for its news only from a page's origin", () => {
    expect(liveCamEmbedUrl('ZxCeWQ3Lcig')).toBe('https://www.youtube-nocookie.com/embed/ZxCeWQ3Lcig?autoplay=1&playsinline=1&rel=0')
    expect(liveCamEmbedUrl('ZxCeWQ3Lcig', 'https://world-pulse.io')).toBe(
      'https://www.youtube-nocookie.com/embed/ZxCeWQ3Lcig?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=https%3A%2F%2Fworld-pulse.io')
    expect(liveCamEmbedUrl('ZxCeWQ3Lcig', 'javascript:alert(1)')).not.toContain('origin=')
    expect(liveCamWatchUrl('ZxCeWQ3Lcig')).toBe('https://www.youtube.com/watch?v=ZxCeWQ3Lcig')
  })

  it('refuses anything that is not a video id', () => {
    for (const bad of ['', 'short', 'ZxCeWQ3Lcig"><', '../../etc', 'ZxCeWQ3Lcig1']) {
      expect(liveCamEmbedUrl(bad)).toBeNull()
      expect(liveCamWatchUrl(bad)).toBeNull()
    }
  })
})

describe('liveCamPopupHtml', () => {
  const times = { id: 'cam-times-square', name: 'Times Square', city: 'New York', country: 'United States', video: 'ZxCeWQ3Lcig', operator: 'EarthCam' }

  it('shows a play button, the place and whose camera it is, and loads nothing from YouTube until play is pressed', () => {
    const html = liveCamPopupHtml(times)
    expect(html).toContain('LIVE CAMERA')
    expect(html).toContain('wp-tv-play')
    expect(html).toContain('Times Square')
    expect(html).toContain("New York, United States · EarthCam's camera")
    expect(html).toContain('https://www.youtube.com/watch?v=ZxCeWQ3Lcig')
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('youtube-nocookie')
  })

  it("leaves out a place it doesn't name (Jerusalem's camera has no country; Niagara Falls none at all)", () => {
    expect(liveCamPopupHtml({ ...times, name: 'Western Wall', city: 'Jerusalem', country: '' })).toContain("Jerusalem · EarthCam's camera")
    const niagara = liveCamPopupHtml({ ...times, name: 'Niagara Falls', city: '', country: '' })
    expect(niagara).toContain(">EarthCam's camera<")
    expect(niagara).not.toContain(' · EarthCam')
  })

  it('writes names safely, and offers no player for a bad video id', () => {
    const html = liveCamPopupHtml({ ...times, name: '<img src=x onerror=alert(1)>', operator: '"><script>' })
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<script>')
    const bad = liveCamPopupHtml({ ...times, video: 'nope' })
    expect(bad).not.toContain('wp-tv-play')
    expect(bad).toContain("This camera can't be played here")
  })
})

describe('startYoutubePlayer (a live camera in its pop-up)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('plays the stream on the press, and swaps one that will not play for its own words and the YouTube link', () => {
    const made: Array<Record<string, unknown>> = []
    const loadFns: Array<() => void> = []
    const contentWindow = { postMessage: () => {} }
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
    const onPlay = vi.fn()
    const onFail = vi.fn()
    const stop = startYoutubePlayer(root, liveCamEmbedUrl('qx7gry390YA', 'https://world-pulse.io'), liveCamWatchUrl('qx7gry390YA'), onPlay, onFail, LIVE_CAM_FAIL)
    expect(made.length).toBe(0)
    listeners.click!()
    expect(String(made[0]!.src)).toBe('https://www.youtube-nocookie.com/embed/qx7gry390YA?autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=https%3A%2F%2Fworld-pulse.io')
    expect(onPlay).toHaveBeenCalledTimes(1)
    loadFns[0]!()
    // the stream's id changed when its operator restarted it: YouTube's "not found"
    onMessage!({ source: contentWindow, origin: 'https://www.youtube-nocookie.com', data: '{"event":"onError","info":100}' })
    expect(onFail).toHaveBeenCalledWith(100)
    expect(inserted[0]).toContain("This camera isn&#39;t playing here right now.")
    expect(inserted[0]).toContain('https://www.youtube.com/watch?v=qx7gry390YA')
    stop()
  })

  it("keeps the TV channels' own words when none are given", () => {
    expect(tvFailHtml(null)).toContain("This channel won&#39;t play inside other sites right now.")
  })
})
