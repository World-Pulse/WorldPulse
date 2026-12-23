/**
 * Map icons for planes, ships and cameras (plan item M4). These layers used to
 * draw the emoji ✈ ⚓ 📹 as text, but the map's font server has no emoji, so
 * nothing appeared. Most icons are a small dark disc ringed in the layer's
 * colour with a Lucide glyph inside (ISC licence), drawn from SVG and added
 * to the map as an image.
 *
 * Dec 8, 2026 (Devon, on the map's planes and ships: "visually unappealing"): the live planes and ships are shapes
 * alone, no disc, with a soft glow in their colour and a thin dark edge. Every plane is the same airliner, nose to
 * its track, coloured by what it is (emergency red, military amber, the rest pale sky blue); a ship is a slim hull,
 * bow to its heading, coloured by its kind, and a round dot when it's moored or at anchor. The ringed discs had made
 * a busy strait a field of circles, with ships hard to tell from planes.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MapLike = any

/** The ship's hull as SVG path data in a 24×24 square, bow up (the 3D view draws the same shape: components/map/traffic3d.ts) */
export const VESSEL_PATH = 'M12 1.6 15.7 8.4v12.6c0 .8-.6 1.4-1.4 1.4H9.7c-.8 0-1.4-.6-1.4-1.4V8.4z'

/** Lucide glyph shapes (24×24, stroke-drawn), and WorldPulse's own filled ones */
const GLYPHS = {
  plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
  ship: '<path d="M12 10.189V14"/><path d="M12 2v3"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-8.188-3.639a2 2 0 0 0-1.624 0L3 14a11.6 11.6 0 0 0 2.81 7.76"/><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1s1.2 1 2.5 1c2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>',
  camera: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  /** Lucide tv: a screen with its aerial (live TV news channels, Dec 7, 2026) */
  tv: '<rect width="20" height="15" x="2" y="7" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/>',
  /** Lucide navigation-2: an arrow pointing up (north) */
  arrow: '<polygon points="12 2 19 21 12 17 5 21 12 2"/>',
  /**
   * An airliner seen from above, nose up (north), turned to its track (Dec 1, 2026; drawn for WorldPulse). Dec 8:
   * a wider body and fuller wings, so it stays a plane at 10 pixels instead of a thin cross
   */
  airliner: '<path d="M12 1c.9 0 1.5 1.2 1.5 2.6v5.6l9.3 5.2v2l-9.3-2.8v5l2.9 2.2v1.6L12 21.4l-4.4 1v-1.6l2.9-2.2v-5l-9.3 2.8v-2l9.3-5.2V3.6C10.5 2.2 11.1 1 12 1z"/>',
  /** A ship seen from above, bow up (north), turned to its heading (Dec 8, 2026; drawn for WorldPulse): a slim pointed hull */
  vessel: `<path d="${VESSEL_PATH}"/>`,
  /** A ship moored or at anchor: a round dot, no heading (Dec 8, 2026) */
  rest: '<circle cx="12" cy="12" r="5"/>',
} as const

export type MapIconGlyph = keyof typeof GLYPHS

/** The ships' kinds and their colours, the same in the flat map, the 3D view and the legend */
export const SHIP_KIND_COLOR = {
  tanker:    '#f87171',
  cargo:     '#4ade80',
  passenger: '#60a5fa',
  fishing:   '#fb923c',
  military:  '#fbbf24',
  other:     '#cbd5e1',
} as const

/** The planes' colours by tier: an emergency, military or government, wide-body, the rest */
export const PLANE_TIER_COLOR = { 3: '#f87171', 2: '#fbbf24', 1: '#e0f2fe', 0: '#bae6fd' } as const

/** The image ids the layers use */
export const MAP_ICON = {
  plane:  { id: 'wp-icon-plane',  glyph: 'plane',  color: '#22d3ee' },
  /** Live aircraft: an emergency squawk red, military amber (Oct 19, 2026); the airliner shape since Dec 8, 2026 */
  planeMil: { id: 'wp-icon-plane-mil', glyph: 'airliner', color: PLANE_TIER_COLOR[2], glow: true },
  planeSos: { id: 'wp-icon-plane-sos', glyph: 'airliner', color: PLANE_TIER_COLOR[3], glow: true },
  ship:   { id: 'wp-icon-ship',   glyph: 'ship',   color: '#f59e0b' },
  camera: { id: 'wp-icon-camera', glyph: 'camera', color: '#2dd4bf' },
  /** Live TV news channels (Dec 7, 2026): at each channel's home city */
  tv:     { id: 'wp-icon-tv',     glyph: 'tv',     color: '#fb7185' },
  /**
   * Live ships (AIS, Oct 19, 2026), by kind: tankers red, cargo green, passenger blue, fishing orange, navies and coast
   * guards amber, the rest grey. Since Dec 8, 2026 a slim hull turned to the heading, with no disc; a dot when resting
   */
  shipTanker:    { id: 'wp-icon-vessel-tanker',    glyph: 'vessel', color: SHIP_KIND_COLOR.tanker, glow: true },
  shipCargo:     { id: 'wp-icon-vessel-cargo',     glyph: 'vessel', color: SHIP_KIND_COLOR.cargo, glow: true },
  shipPassenger: { id: 'wp-icon-vessel-passenger', glyph: 'vessel', color: SHIP_KIND_COLOR.passenger, glow: true },
  shipFishing:   { id: 'wp-icon-vessel-fishing',   glyph: 'vessel', color: SHIP_KIND_COLOR.fishing, glow: true },
  shipMilitary:  { id: 'wp-icon-vessel-military',  glyph: 'vessel', color: SHIP_KIND_COLOR.military, glow: true },
  shipOther:     { id: 'wp-icon-vessel-other',     glyph: 'vessel', color: SHIP_KIND_COLOR.other, glow: true },
  restTanker:    { id: 'wp-icon-rest-tanker',      glyph: 'rest',   color: SHIP_KIND_COLOR.tanker, glow: true },
  restCargo:     { id: 'wp-icon-rest-cargo',       glyph: 'rest',   color: SHIP_KIND_COLOR.cargo, glow: true },
  restPassenger: { id: 'wp-icon-rest-passenger',   glyph: 'rest',   color: SHIP_KIND_COLOR.passenger, glow: true },
  restFishing:   { id: 'wp-icon-rest-fishing',     glyph: 'rest',   color: SHIP_KIND_COLOR.fishing, glow: true },
  restMilitary:  { id: 'wp-icon-rest-military',    glyph: 'rest',   color: SHIP_KIND_COLOR.military, glow: true },
  restOther:     { id: 'wp-icon-rest-other',       glyph: 'rest',   color: SHIP_KIND_COLOR.other, glow: true },
  /** Every other plane (Dec 1, 2026): the airliner shape; pale sky blue with a soft glow since Dec 8 */
  airliner:      { id: 'wp-icon-airliner',         glyph: 'airliner', color: PLANE_TIER_COLOR[0], glow: true },
} as const

type MapIcon = { id: string; glyph: MapIconGlyph; color: string; bare?: boolean; solid?: boolean; glow?: boolean }

const SIZE = 28   // css pixels
const RATIO = 2   // drawn at 2× for sharp edges

/**
 * The icon as an SVG document: a ringed dark disc with the glyph in the middle; a bare one is the glyph filled, with a
 * dark edge; a solid one is the disc with its glyph filled and a heavier ring; a glowing one (Dec 8, 2026) is the
 * glyph filled, a little smaller in its square, over a soft blur of itself in the same colour, with a thin dark edge
 */
export function iconSvg(glyph: MapIconGlyph, color: string, bare = false, solid = false, glow = false): string {
  const px = SIZE * RATIO
  if (glow) {
    const shape = `transform="translate(4 4) scale(0.8333)"`
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 28 28">`
      + '<defs><filter id="g" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.6"/></filter></defs>'
      + `<g ${shape} fill="${color}" fill-opacity="0.75" filter="url(#g)">${GLYPHS[glyph]}</g>`
      + `<g ${shape} fill="${color}" stroke="#020617" stroke-opacity="0.85" stroke-width="1" stroke-linejoin="round">${GLYPHS[glyph]}</g>`
      + '</svg>'
  }
  if (bare) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 28 28">`
      + `<g transform="translate(2 2)" fill="${color}" stroke="#0b1220" stroke-width="1.1" stroke-linejoin="round">${GLYPHS[glyph]}</g>`
      + '</svg>'
  }
  if (solid) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 28 28">`
      + `<circle cx="14" cy="14" r="12" fill="#0b1220" fill-opacity="0.92" stroke="${color}" stroke-width="2"/>`
      + `<g transform="translate(6.08 6.08) scale(0.66)" fill="${color}">${GLYPHS[glyph]}</g>`
      + '</svg>'
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 28 28">`
    + `<circle cx="14" cy="14" r="12" fill="#0b1220" fill-opacity="0.92" stroke="${color}" stroke-width="1.6"/>`
    + `<g transform="translate(7 7) scale(0.5833)" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[glyph]}</g>`
    + '</svg>'
}

/** A glyph's SVG path data alone (the 3D view draws the same shapes: components/map/traffic3d.ts) */
export function glyphMarkup(glyph: MapIconGlyph): string {
  return GLYPHS[glyph]
}

/** Add an icon to the map once (resolves when it can be used; false if it couldn't be drawn) */
export function ensureMapIcon(map: MapLike, icon: MapIcon): Promise<boolean> {
  if (!map || map.hasImage?.(icon.id)) return Promise.resolve(true)
  return new Promise(resolve => {
    const img = new Image(SIZE * RATIO, SIZE * RATIO)
    img.onload = () => {
      try {
        if (!map.hasImage(icon.id)) map.addImage(icon.id, img, { pixelRatio: RATIO })
        resolve(true)
      } catch {
        resolve(false)
      }
    }
    img.onerror = () => resolve(false)
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvg(icon.glyph, icon.color, icon.bare === true, icon.solid === true, icon.glow === true))}`
  })
}
