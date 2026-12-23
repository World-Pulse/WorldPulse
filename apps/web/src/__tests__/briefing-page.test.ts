import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The Daily Briefing page waited for its overnight card before showing anything (Oct 30, 2026: made fresh for a
// time zone nobody had asked for lately, GET /api/v1/pulse/briefing took 2 to 7 s)

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')

describe('the Daily Briefing page', () => {
  it("doesn't wait for the overnight card", () => {
    // (Dec 14, 2026: built on the server now; the view fetches only the overnight card on its first render)
    const src = read('app/briefing/BriefingView.tsx')
    const all = src.slice(src.indexOf('await Promise.all(['), src.indexOf('])', src.indexOf('await Promise.all([')))
    expect(all).toContain('/api/v1/briefing/daily')
    expect(all).not.toContain('/api/v1/pulse/briefing')
    expect(src).toMatch(/fetch\(`\$\{apiBase\}\/api\/v1\/pulse\/briefing\?tz=[^`]*`\)\s*\.then\([\s\S]{0,200}setMorningBriefing/)
  })

  it("is built on the server, all but the overnight card, which is made for the reader's own time zone", () => {
    const page = read('app/briefing/page.tsx')
    expect(page).not.toMatch(/^'use client'/m)
    for (const path of ['/api/v1/pulse/latest?content_type=daily_briefing', '/api/v1/briefing/daily', '/api/v1/briefing/structured']) {
      expect(page).toContain(`'${path}`)
    }
    expect(page).not.toContain('/api/v1/pulse/briefing')
    // on its first render the view asks only for the overnight card
    expect(read('app/briefing/BriefingView.tsx')).toMatch(/if \(fromServer\.current\) \{ fromServer\.current = false; fetchMorning\(\) \}\s*else fetchBriefing\(\)/)
  })
})
