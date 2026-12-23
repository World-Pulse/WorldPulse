/**
 * A page's extras ask the API at the person's first scroll, point, key or touch, so crawlers that draw pages never
 * make them ask (Dec 16, 2026; claude/google-crawl.md).
 */
import { describe, it, expect, vi } from 'vitest'
import { onFirstInteraction, hasInteracted, FIRST_INTERACTION_EVENTS } from '../first-interaction'

describe('onFirstInteraction', () => {
  it('waits for the first scroll, point, key or touch, and runs once', () => {
    const page = new EventTarget()
    const run = vi.fn()
    onFirstInteraction(run, page)
    expect(run).not.toHaveBeenCalled()
    page.dispatchEvent(new Event('scroll'))
    page.dispatchEvent(new Event('keydown'))
    expect(run).toHaveBeenCalledTimes(1)
    expect(hasInteracted(page)).toBe(true)
  })

  it('never runs for a visitor that does none of them (a crawler drawing the page)', () => {
    const page = new EventTarget()
    const run = vi.fn()
    onFirstInteraction(run, page)
    page.dispatchEvent(new Event('load'))
    page.dispatchEvent(new Event('resize'))
    expect(run).not.toHaveBeenCalled()
    expect(hasInteracted(page)).toBe(false)
  })

  it('runs at once when the person already acted (a click that opened a tab)', () => {
    const page = new EventTarget()
    onFirstInteraction(() => {}, page)
    page.dispatchEvent(new Event('pointerdown'))
    const later = vi.fn()
    onFirstInteraction(later, page)
    expect(later).toHaveBeenCalledTimes(1)
  })

  it('stops waiting when the extra goes away first', () => {
    const page = new EventTarget()
    const run = vi.fn()
    const stop = onFirstInteraction(run, page)
    stop()
    page.dispatchEvent(new Event('touchstart'))
    expect(run).not.toHaveBeenCalled()
  })

  it('does nothing on the server', () => {
    const run = vi.fn()
    expect(typeof onFirstInteraction(run, undefined)).toBe('function')
    expect(run).not.toHaveBeenCalled()
    expect(FIRST_INTERACTION_EVENTS).toEqual(expect.arrayContaining(['scroll', 'pointerdown', 'keydown', 'touchstart']))
  })
})
