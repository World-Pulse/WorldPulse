import { describe, expect, it } from 'vitest'
import { runsBackgroundJobs } from '../lib/background-jobs'

describe('runsBackgroundJobs (Dec 16, 2026: the deploy bridge answers requests only)', () => {
  it('runs the background work unless API_BACKGROUND is off', () => {
    expect(runsBackgroundJobs({})).toBe(true)
    expect(runsBackgroundJobs({ API_BACKGROUND: '' })).toBe(true)
    expect(runsBackgroundJobs({ API_BACKGROUND: 'on' })).toBe(true)
    expect(runsBackgroundJobs({ API_BACKGROUND: '1' })).toBe(true)
  })

  it('leaves it to wp_api when API_BACKGROUND is off, in any case and spacing', () => {
    expect(runsBackgroundJobs({ API_BACKGROUND: 'off' })).toBe(false)
    expect(runsBackgroundJobs({ API_BACKGROUND: 'OFF' })).toBe(false)
    expect(runsBackgroundJobs({ API_BACKGROUND: ' off ' })).toBe(false)
  })
})
