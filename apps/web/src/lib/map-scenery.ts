/**
 * The map's layers that are scenery, not something to click (moved here Nov 30, 2026): shading and outlines over the
 * land, through which a click still picks the country and opens its brief. A click on any other layer's feature is
 * that feature's (a dot, a ship…). The day/night polygons cover the whole globe, so leaving them out blocked every
 * brief. Nov 30, 2026: the travel advisories layer (travel-) was missing, so with it on a click on a country opened
 * nothing, though the layer is scenery like the others; and the under-reported layer (under-reported-).
 */
export const SCENERY = /^(wp-imagery-|country-select-|country-risk-|commodity-|econ-|pricemove-|travel-|under-reported-|enhanced-heatmap|list-hover|since-visit-|daynight-|country-links-)/

export function isScenery(layerId: unknown): boolean {
  return typeof layerId === 'string' && SCENERY.test(layerId)
}
