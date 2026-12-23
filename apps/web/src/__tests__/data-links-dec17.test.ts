import { describe, it, expect } from 'vitest'
import { LLMS_TEXT } from '@/lib/llms-text'

// llms.txt names the new pages and every page's data (Dec 17, 2026; Devon's items 3, 4 and 5)
describe('llms.txt', () => {
  it('names the outlet and situation pages, and each page type\'s JSON', () => {
    expect(LLMS_TEXT).toContain('https://world-pulse.io/outlets/<website>')
    expect(LLMS_TEXT).toContain('https://world-pulse.io/c/security/NG')
    expect(LLMS_TEXT).toContain('https://api.world-pulse.io/api/v1/knowledge-graph/entities/<id>/profile')
    expect(LLMS_TEXT).toContain('https://api.world-pulse.io/api/v1/public/outlet-reports?site=<website>&days=14')
    expect(LLMS_TEXT).toContain('https://api.world-pulse.io/api/v1/countries/<two-letter code>')
    expect(LLMS_TEXT).toContain('within the API\'s published limits')
  })
})
