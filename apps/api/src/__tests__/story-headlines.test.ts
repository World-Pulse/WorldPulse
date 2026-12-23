/**
 * Story headlines pinned by hand (lib/story-headlines.ts, Dec 12, 2026): each pin is a story id and a report id,
 * and the revenge dress story leads with its sale.
 */
import { describe, it, expect } from 'vitest'
import { PINNED_HEADLINES, pinnedHeadlineId } from '../lib/story-headlines'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

describe('PINNED_HEADLINES', () => {
  it('pins story ids to report ids, lower case', () => {
    for (const [story, report] of Object.entries(PINNED_HEADLINES)) {
      expect(story).toMatch(UUID)
      expect(report).toMatch(UUID)
      expect(report).not.toBe(story)
    }
  })

  it('leads the revenge dress story with its sale, whatever case its id comes in', () => {
    expect(pinnedHeadlineId('399d008a-af2d-4cf7-8778-96c88a4b677e')).toBe('fefcb299-d511-4423-9fd1-15a13399113f')
    expect(pinnedHeadlineId('399D008A-AF2D-4CF7-8778-96C88A4B677E')).toBe('fefcb299-d511-4423-9fd1-15a13399113f')
    expect(pinnedHeadlineId('11111111-1111-4111-8111-111111111111')).toBeNull()
  })
})
