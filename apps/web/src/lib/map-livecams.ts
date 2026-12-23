/**
 * Live video cameras on the map (Dec 9, 2026; Devon, Dec 8: "How can live cameras run live? The cameras are stagnant
 * or refresh on a cycle"): famous places' round-the-clock camera streams, each pinned where it looks, playing live in
 * its pop-up like the TV channels (lib/map-tv.ts): YouTube's privacy-enhanced player, loaded only when the reader
 * presses play and stopped when the pop-up closes. The road cameras (lib/map-cameras.ts) stay pictures a minute apart.
 *
 * Each stream is the camera's own operator's (EarthCam, a TV network, the place's own channel), not a restream, and
 * each played inside world-pulse.io in a browser in the US on Dec 9, 2026 (18 of 19 tried; See Jackson Hole's
 * doesn't play inside other sites). A camera's stream keeps its video id while it runs; when its operator restarts it
 * the id changes, the player says so (live.fail.<id> in the day's counts) and the pop-up links to it on YouTube.
 */

import { escapeHtml } from './map-utils'

export interface LiveCam {
  /** Our key for the camera (counted as live.fail.<id> when its player won't play) */
  id:       string
  /** What it looks at */
  name:     string
  city:     string
  country:  string
  lat:      number
  lng:      number
  /** The stream's YouTube video id (11 characters) */
  video:    string
  /** Whose camera it is, as its YouTube channel names itself */
  operator: string
}

/** The cameras, by region. One a place: where an operator has several (Times Square), the one with the widest view */
export const LIVE_CAMS: readonly LiveCam[] = [
  // The Americas
  { id: 'cam-times-square',       name: 'Times Square',                    city: 'New York',     country: 'United States', lat: 40.7580,  lng: -73.9855, video: 'ZxCeWQ3Lcig', operator: 'EarthCam' },
  { id: 'cam-world-trade-center', name: 'World Trade Center',              city: 'New York',     country: 'United States', lat: 40.7127,  lng: -74.0134, video: '5C9oM7C2Q9k', operator: 'EarthCam' },
  { id: 'cam-brooklyn-bridge',    name: 'Brooklyn Bridge',                 city: 'New York',     country: 'United States', lat: 40.7061,  lng: -73.9969, video: 'tErYxn2UM5Y', operator: 'EarthCam' },
  { id: 'cam-new-orleans',        name: 'New Orleans street view',         city: 'New Orleans',  country: 'United States', lat: 29.9584,  lng: -90.0651, video: 'xqdukYhcGEU', operator: 'EarthCam' },
  { id: 'cam-niagara-falls',      name: 'Niagara Falls',                   city: '',             country: '',              lat: 43.0799,  lng: -79.0747, video: 'qx7gry390YA', operator: 'EarthCam' },
  // Europe
  { id: 'cam-abbey-road',         name: 'Abbey Road crossing',             city: 'London',       country: 'United Kingdom', lat: 51.5320, lng: -0.1778,  video: 'zMCea32gpmg', operator: 'EarthCam' },
  { id: 'cam-dublin',             name: 'Dublin',                          city: 'Dublin',       country: 'Ireland',       lat: 53.3455,  lng: -6.2642,  video: '3nyPER2kzqk', operator: 'EarthCam' },
  { id: 'cam-venice',             name: 'Grand Canal',                     city: 'Venice',       country: 'Italy',         lat: 45.4380,  lng: 12.3358,  video: 'r8N6IsoIkTk', operator: 'I Love You Venice' },
  // The Middle East
  { id: 'cam-western-wall',       name: 'Western Wall',                    city: 'Jerusalem',    country: '',              lat: 31.7767,  lng: 35.2345,  video: 'LAo1ww3zkkQ', operator: 'EarthCam' },
  { id: 'cam-mecca',              name: 'Masjid al-Haram',                 city: 'Mecca',        country: 'Saudi Arabia',  lat: 21.4225,  lng: 39.8262,  video: 'IsJTAdC3-Jw', operator: 'Quran TV' },
  // Asia and the Pacific
  { id: 'cam-shibuya',            name: 'Shibuya Crossing',                city: 'Tokyo',        country: 'Japan',         lat: 35.6595,  lng: 139.7005, video: 'dfVK7ld38Ys', operator: 'FNN' },
  { id: 'cam-hong-kong',          name: 'Victoria Harbour from the Peak',  city: 'Hong Kong',    country: '',              lat: 22.2759,  lng: 114.1455, video: 'NfoinG_6H2U', operator: 'HK360VR' },
  { id: 'cam-sydney',             name: 'Sydney Harbour',                  city: 'Sydney',       country: 'Australia',     lat: -33.8568, lng: 151.2153, video: '5uZa3-RMFos', operator: 'WebcamSydney' },
]

const VIDEO_ID = /^[\w-]{11}$/

/** The player for a camera's stream, playing as the reader asked; with the page's origin, it tells the page when it can't */
export function liveCamEmbedUrl(video: string, origin?: string): string | null {
  if (!VIDEO_ID.test(video)) return null
  const tell = origin && /^https?:\/\/[\w.-]+(?::\d+)?$/.test(origin) ? `&enablejsapi=1&origin=${encodeURIComponent(origin)}` : ''
  return `https://www.youtube-nocookie.com/embed/${video}?autoplay=1&playsinline=1&rel=0${tell}`
}

/** The stream on YouTube, for a reader whose browser won't play it here */
export function liveCamWatchUrl(video: string): string | null {
  return VIDEO_ID.test(video) ? `https://www.youtube.com/watch?v=${video}` : null
}

/** What the frame says when the stream won't play (its operator restarted it, or it's off) */
export const LIVE_CAM_FAIL = "This camera isn't playing here right now."

export interface LiveCamPopupProps {
  id?:      string
  name:     string
  city:     string
  country:  string
  video:    string
  operator: string
}

/** The pop-up: a 16:9 frame with a play button (nothing loads until it's pressed), what it looks at, whose camera */
export function liveCamPopupHtml(p: LiveCamPopupProps): string {
  const watch = liveCamWatchUrl(p.video)
  const playable = liveCamEmbedUrl(p.video) !== null
  const place = [p.city, p.country].filter(Boolean).join(', ')
  return `
    <div class="wp-tv" style="width:min(340px,78vw)">
      <div style="display:flex;align-items:center;gap:6px;font:700 10px/1 system-ui;letter-spacing:.08em;color:#fb7185;margin-bottom:7px;padding-right:20px">
        <span style="width:7px;height:7px;border-radius:50%;background:#f43f5e;box-shadow:0 0 0 3px rgba(244,63,94,.22)"></span>
        LIVE CAMERA
      </div>
      <div class="wp-tv-frame" style="position:relative;width:100%;aspect-ratio:16/9;background:#0b1220;border-radius:6px;overflow:hidden">
        ${playable
          ? `<button type="button" class="wp-tv-play" aria-label="${escapeHtml(`Watch ${p.name} live`)}" style="position:absolute;inset:0;width:100%;height:100%;display:grid;place-items:center;gap:6px;border:0;background:radial-gradient(circle at 50% 45%,rgba(244,63,94,.18),rgba(11,18,32,0) 60%);color:#e2e6f0;cursor:pointer;font:600 13px/1.3 system-ui">
              <span style="display:grid;place-items:center;width:52px;height:52px;border-radius:50%;background:#e11d48;box-shadow:0 4px 18px rgba(225,29,72,.45)">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>
              </span>
              <span>Watch live</span>
            </button>`
          : `<div style="position:absolute;inset:0;display:grid;place-items:center;padding:12px;text-align:center;font:12px/1.4 system-ui;color:#9aa5b4">This camera can't be played here</div>`}
      </div>
      <div style="font:600 13px/1.4 system-ui;color:#e2e6f0;margin-top:8px">${escapeHtml(p.name)}</div>
      <div style="font:11px/1.4 system-ui;color:#9aa5b4">${place ? `${escapeHtml(place)} · ` : ''}${escapeHtml(p.operator)}'s camera</div>
      ${watch ? `<a href="${escapeHtml(watch)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-top:4px;font:11px system-ui;color:#fb7185;text-decoration:underline">Watch on YouTube ↗</a>` : ''}
      <div style="margin-top:3px;font:10px/1.4 system-ui;color:#6b7686">The stream plays from YouTube and loads only when you press play.</div>
    </div>`
}
