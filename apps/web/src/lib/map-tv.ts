/**
 * Live TV news channels on the map (Dec 7, 2026; the map roadmap's "Live TV news channels on the map", which Devon
 * OK'd that morning): official round-the-clock news streams, each pinned at its channel's home city.
 *
 * A stream loads only when the reader presses play, in YouTube's privacy-enhanced player (youtube-nocookie.com, which
 * the site's frame-src allows): until then the pop-up is our own HTML, so the map stays as fast as it was and YouTube
 * sets nothing in the reader's browser. Closing the pop-up stops the stream. Each channel's id is its YouTube channel's
 * own (UC…), read from the channel's page; the player shows whatever that channel is streaming live.
 */

import { escapeHtml } from './map-utils'

export interface TvChannel {
  /** Our key for the channel */
  id:          string
  name:        string
  city:        string
  country:     string
  countryCode: string
  lat:         number
  lng:         number
  language:    string
  /** The channel's YouTube id (UC + 22 characters) */
  youtube:     string
}

/**
 * The channels, by region. Each stream's home city is where the channel broadcasts from (New York's each at its own
 * newsroom, so they come apart when zoomed in). Channel ids checked on each channel's YouTube page, Dec 7.
 *
 * Dec 8, 2026 (Devon: "The live TVs also were not working"): each channel's player loaded from world-pulse.io in a
 * browser in the US. Six didn't play and are off the map until replacements are checked: ABC News Live, Sky News,
 * Al Jazeera Arabic, WION and ABC News (Australia) said "This video is unavailable" (their live streams don't play
 * inside other sites), and NTN24 "has not made this video available in your country".
 */
export const TV_CHANNELS: readonly TvChannel[] = [
  // Dec 9, 2026: five more, each channel's id read from Wikidata (CNA, TVP World, Al Arabiya, Sky News Arabia, FRANCE 24
  // Español); a player that won't play now says so with the YouTube link, and counts it (live.fail.<id>)
  // Americas
  { id: 'nbc-news',      name: 'NBC News NOW',      city: 'New York',     country: 'United States',     countryCode: 'US', lat: 40.7587,  lng: -73.9787, language: 'English', youtube: 'UCeY0bbntWzzVIaj2z3QigXg' },
  { id: 'cbs-news',      name: 'CBS News 24/7',     city: 'New York',     country: 'United States',     countryCode: 'US', lat: 40.7699,  lng: -73.9917, language: 'English', youtube: 'UC8p1vwvWtl6T73JiExfWs1g' },
  // Europe
  { id: 'france-24',     name: 'FRANCE 24 English', city: 'Paris',        country: 'France',            countryCode: 'FR', lat: 48.8240,  lng: 2.2700,   language: 'English', youtube: 'UCQfwfsi5VrQ8yKZ-UWmAEFg' },
  { id: 'france-24-es',  name: 'FRANCE 24 Español', city: 'Paris',        country: 'France',            countryCode: 'FR', lat: 48.8262,  lng: 2.2742,   language: 'Spanish', youtube: 'UCUdOoVWuWmgo1wByzcsyKDQ' },
  { id: 'euronews',      name: 'euronews',          city: 'Lyon',         country: 'France',            countryCode: 'FR', lat: 45.7419,  lng: 4.8180,   language: 'English', youtube: 'UCSrZ3UV4jOidv8ppoVuvW9Q' },
  { id: 'dw-news',       name: 'DW News',           city: 'Berlin',       country: 'Germany',           countryCode: 'DE', lat: 52.5427,  lng: 13.3657,  language: 'English', youtube: 'UCknLrEdhRCp1aegoMqRaCZg' },
  { id: 'tvp-world',     name: 'TVP World',         city: 'Warsaw',       country: 'Poland',            countryCode: 'PL', lat: 52.1832,  lng: 21.0090,  language: 'English', youtube: 'UCBjUPsHj7bXt24SUWNoZ0zA' },
  { id: 'trt-world',     name: 'TRT World',         city: 'Istanbul',     country: 'Türkiye',           countryCode: 'TR', lat: 41.0766,  lng: 29.0113,  language: 'English', youtube: 'UC7fWeaHhqgM4Ry-RMpM2YYw' },
  // Middle East and Africa
  { id: 'al-jazeera',    name: 'Al Jazeera English', city: 'Doha',        country: 'Qatar',             countryCode: 'QA', lat: 25.3142,  lng: 51.4949,  language: 'English', youtube: 'UCNye-wNBqNL5ZzHSJj3l8Bg' },
  { id: 'al-arabiya',    name: 'Al Arabiya',        city: 'Dubai',        country: 'United Arab Emirates', countryCode: 'AE', lat: 25.0939, lng: 55.1550, language: 'Arabic', youtube: 'UCahpxixMCwoANAftn6IxkTg' },
  { id: 'sky-news-arabia', name: 'Sky News Arabia', city: 'Abu Dhabi',    country: 'United Arab Emirates', countryCode: 'AE', lat: 24.4539, lng: 54.3773, language: 'Arabic', youtube: 'UCIJXOvggjKtCagMfxvcCzAA' },
  { id: 'africanews',    name: 'africanews',        city: 'Pointe-Noire', country: 'Republic of the Congo', countryCode: 'CG', lat: -4.7792, lng: 11.8636, language: 'English', youtube: 'UC1_E8NeF5QHY2dtdLRBCCLA' },
  // Asia and the Pacific
  { id: 'cna',           name: 'CNA',               city: 'Singapore',    country: 'Singapore',         countryCode: 'SG', lat: 1.2998,   lng: 103.7876, language: 'English', youtube: 'UC83jt4dlz1Gjl58fzQrrKZg' },
  { id: 'nhk-world',     name: 'NHK WORLD-JAPAN',   city: 'Tokyo',        country: 'Japan',             countryCode: 'JP', lat: 35.6650,  lng: 139.6960, language: 'English', youtube: 'UCSPEjw8F2nQDtmUKPFNF7_A' },
]

const YOUTUBE_ID = /^UC[\w-]{22}$/

/**
 * The player for a channel's live stream: YouTube's privacy-enhanced player, playing as the reader asked; with the
 * page's origin, the player tells the page when it can't play (startTvPlayer listens)
 */
export function tvEmbedUrl(youtube: string, origin?: string): string | null {
  if (!YOUTUBE_ID.test(youtube)) return null
  const tell = origin && /^https?:\/\/[\w.-]+(?::\d+)?$/.test(origin) ? `&enablejsapi=1&origin=${encodeURIComponent(origin)}` : ''
  return `https://www.youtube-nocookie.com/embed/live_stream?channel=${youtube}&autoplay=1&playsinline=1&rel=0${tell}`
}

/** The players' own origins: only their messages are read */
const PLAYER_ORIGINS = new Set(['https://www.youtube-nocookie.com', 'https://www.youtube.com'])

/**
 * What a message from the player says: 'fail' with YouTube's error code (2 a bad request, 5 the player broke, 100 not
 * found or private, 101 and 150 not to be played inside other sites), 'playing', or null for anything else
 */
export function playerNews(origin: string, data: unknown): { kind: 'fail'; code: number } | { kind: 'playing' } | null {
  if (!PLAYER_ORIGINS.has(origin)) return null
  let m: unknown = data
  if (typeof data === 'string') { try { m = JSON.parse(data) } catch { return null } }
  if (!m || typeof m !== 'object') return null
  const { event, info } = m as { event?: unknown; info?: unknown }
  if (event === 'onError' && typeof info === 'number') return { kind: 'fail', code: info }
  if (event === 'onStateChange' && info === 1) return { kind: 'playing' }
  if (event === 'infoDelivery' && info && typeof info === 'object' && (info as { playerState?: unknown }).playerState === 1) return { kind: 'playing' }
  return null
}

/** What the frame says instead of a player that won't play (a live camera says its own: lib/map-livecams.ts) */
export function tvFailHtml(watch: string | null, text = "This channel won't play inside other sites right now."): string {
  return `<div style="position:absolute;inset:0;display:grid;place-items:center;align-content:center;gap:8px;padding:14px;text-align:center;font:12px/1.45 system-ui;color:#cbd5e1">
      <span>${escapeHtml(text)}</span>
      ${watch ? `<a href="${escapeHtml(watch)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:6px 12px;border-radius:999px;background:#e11d48;color:#fff;font:600 12px/1 system-ui;text-decoration:none">Watch it on YouTube ↗</a>` : ''}
    </div>`
}

/** The channel's live page on YouTube, for a reader whose browser won't play it here */
export function tvWatchUrl(youtube: string): string | null {
  if (!YOUTUBE_ID.test(youtube)) return null
  return `https://www.youtube.com/channel/${youtube}/live`
}

export interface TvPopupProps {
  /** The channel's key (TV_CHANNELS), for counting a player that won't play */
  id?:      string
  name:     string
  city:     string
  country:  string
  language: string
  youtube:  string
}

/** The pop-up: a 16:9 frame with a play button (nothing loads until it's pressed), the channel, its city and a link out */
export function tvPopupHtml(p: TvPopupProps): string {
  const watch = tvWatchUrl(p.youtube)
  const playable = tvEmbedUrl(p.youtube) !== null
  return `
    <div class="wp-tv" style="width:min(340px,78vw)">
      <div style="display:flex;align-items:center;gap:6px;font:700 10px/1 system-ui;letter-spacing:.08em;color:#fb7185;margin-bottom:7px;padding-right:20px">
        <span style="width:7px;height:7px;border-radius:50%;background:#f43f5e;box-shadow:0 0 0 3px rgba(244,63,94,.22)"></span>
        LIVE TV
        <span style="margin-left:auto;font:500 10px/1 system-ui;letter-spacing:0;color:#9aa5b4">${escapeHtml(p.language)}</span>
      </div>
      <div class="wp-tv-frame" style="position:relative;width:100%;aspect-ratio:16/9;background:#0b1220;border-radius:6px;overflow:hidden">
        ${playable
          ? `<button type="button" class="wp-tv-play" aria-label="${escapeHtml(`Watch ${p.name} live`)}" style="position:absolute;inset:0;width:100%;height:100%;display:grid;place-items:center;gap:6px;border:0;background:radial-gradient(circle at 50% 45%,rgba(244,63,94,.18),rgba(11,18,32,0) 60%);color:#e2e6f0;cursor:pointer;font:600 13px/1.3 system-ui">
              <span style="display:grid;place-items:center;width:52px;height:52px;border-radius:50%;background:#e11d48;box-shadow:0 4px 18px rgba(225,29,72,.45)">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>
              </span>
              <span>Watch live</span>
            </button>`
          : `<div style="position:absolute;inset:0;display:grid;place-items:center;padding:12px;text-align:center;font:12px/1.4 system-ui;color:#9aa5b4">This channel can't be played here</div>`}
      </div>
      <div style="font:600 13px/1.4 system-ui;color:#e2e6f0;margin-top:8px">${escapeHtml(p.name)}</div>
      <div style="font:11px/1.4 system-ui;color:#9aa5b4">${escapeHtml([p.city, p.country].filter(Boolean).join(', '))} · broadcasts from here</div>
      ${watch ? `<a href="${escapeHtml(watch)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:4px;font:11px system-ui;color:#fb7185;text-decoration:underline">Watch on YouTube ↗</a>` : ''}
      <div style="margin-top:3px;font:10px/1.4 system-ui;color:#6b7686">The stream plays from YouTube and loads only when you press play.</div>
    </div>`
}

/**
 * Starts the pop-up's player when the reader presses play (onPlay counts it); returns the stop: the frame is taken
 * out when the pop-up closes, so the stream doesn't play on unseen
 */
export function startTvPlayer(root: HTMLElement | null | undefined, youtube: string, onPlay?: () => void, onFail?: (code: number) => void): () => void {
  const origin = typeof window !== 'undefined' ? window.location.origin : undefined
  return startYoutubePlayer(root, tvEmbedUrl(youtube, origin), tvWatchUrl(youtube), onPlay, onFail)
}

/**
 * The same for any YouTube player in a pop-up with a .wp-tv-frame and a .wp-tv-play button (a TV channel's, a live
 * camera's): src the player's address, watch the stream's page on YouTube for a player that won't play, failText
 * what the frame then says
 */
export function startYoutubePlayer(root: HTMLElement | null | undefined, src: string | null, watch: string | null,
  onPlay?: () => void, onFail?: (code: number) => void, failText?: string): () => void {
  const frame = root?.querySelector<HTMLElement>('.wp-tv-frame')
  const button = root?.querySelector<HTMLButtonElement>('.wp-tv-play')
  if (!frame || !button || !src) return () => {}
  let player: HTMLIFrameElement | null = null
  let asking: ReturnType<typeof setInterval> | null = null
  let failed = false
  // the player's news (YouTube's widget messages, without loading its script): asked for by saying we listen, a few
  // times while it loads, and for its errors; a stream that won't play is replaced by a link to watch it on YouTube
  const onMessage = (e: MessageEvent) => {
    if (!player || e.source !== player.contentWindow) return
    const news = playerNews(e.origin, e.data)
    if (!news) return
    if (asking) { clearInterval(asking); asking = null }
    if (news.kind === 'fail' && !failed) {
      failed = true
      player.src = 'about:blank'
      player.remove()
      player = null
      frame.insertAdjacentHTML('beforeend', tvFailHtml(watch, failText))
      onFail?.(news.code)
    }
  }
  const listen = () => {
    const w = player?.contentWindow
    if (!w) return
    const id = 'wp-tv'
    for (const msg of [
      { event: 'listening', id, channel: 'widget' },
      { event: 'command', func: 'addEventListener', args: ['onError'], id, channel: 'widget' },
      { event: 'command', func: 'addEventListener', args: ['onStateChange'], id, channel: 'widget' },
    ]) { try { w.postMessage(JSON.stringify(msg), '*') } catch { /* gone */ } }
  }
  const play = () => {
    if (player) return
    if (typeof window !== 'undefined') window.addEventListener('message', onMessage)
    player = document.createElement('iframe')
    player.addEventListener?.('load', () => {
      listen()
      let tries = 0
      if (!asking) asking = setInterval(() => { if (++tries > 20 || !player) { if (asking) clearInterval(asking); asking = null; return } listen() }, 500)
    })
    player.src = src
    player.title = 'Live stream'
    player.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    player.allowFullscreen = true
    player.referrerPolicy = 'strict-origin-when-cross-origin'
    player.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0'
    button.remove()
    frame.appendChild(player)
    onPlay?.()
  }
  button.addEventListener('click', play)
  return () => {
    button.removeEventListener('click', play)
    if (typeof window !== 'undefined') window.removeEventListener('message', onMessage)
    if (asking) { clearInterval(asking); asking = null }
    if (player) { player.src = 'about:blank'; player.remove(); player = null }
  }
}
