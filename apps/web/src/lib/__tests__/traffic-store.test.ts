/**
 * A click on a 3D plane or ship (Dec 1, 2026): the 3D view hears it just before the map does, so the map's own click
 * handler must leave it alone (no country brief, its pop-up kept), whether the click was right on the plane or a few
 * pixels off.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { PICK_CLAIM_MS, clickTaken3D, publishTraffic, traffic } from '../traffic-store'

beforeEach(() => { publishTraffic({ hit3D: null, picked3DAt: 0 }) })

describe('a click the 3D view took', () => {
  it('is the 3D view\'s for a moment after it picked a plane or ship, then the map\'s again', () => {
    traffic.picked3DAt = 1_000
    expect(clickTaken3D(10, 10, 1_000 + 50)).toBe(true)
    expect(clickTaken3D(10, 10, 1_000 + PICK_CLAIM_MS + 1)).toBe(false)
  })

  it('is the 3D view\'s when a plane or ship is under the point, even before it picks', () => {
    publishTraffic({ hit3D: (x, y) => x === 5 && y === 5 })
    expect(clickTaken3D(5, 5, 99_999)).toBe(true)
    expect(clickTaken3D(6, 5, 99_999)).toBe(false)
  })
})
