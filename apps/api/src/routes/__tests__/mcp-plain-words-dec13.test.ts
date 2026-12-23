/**
 * The tools in the words people ask (Dec 13, 2026; Dot's advice, passed on by Devon as the night's homework: "The
 * product isn't too niche. The language people have to use to find it might be... They'll ask 'Who else reported
 * this?' or 'Did this get covered outside Indonesia?'"). An assistant picks a tool by its description, so the three
 * that answer those questions say so in those words.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../db/redis', () => ({ redis: {} }))
const { TOOLS } = await import('../mcp')

const described = (name: string) => TOOLS.find(t => t.name === name)?.description ?? ''

describe('the tools that answer everyday questions say so', () => {
  it('check_link: "Who else reported this?" for a link someone shared', () => {
    expect(described('check_link')).toMatch(/^Answers "Who else reported this\?" for a news link someone shared\. Paste a news article's address/)
  })

  it('story: how many news sites, who else, and outside the country it happened in', () => {
    const d = described('story')
    expect(d).toContain('"How many news sites covered this story?"')
    expect(d).toContain('"Who else reported it?"')
    expect(d).toContain('"Did it get covered outside the country it happened in?"')
    // what it always said comes first
    expect(d.startsWith('One story: every outlet (website) that reported it')).toBe(true)
  })

  it('who_reports_on: who is reporting on a country, and how much comes from abroad', () => {
    expect(described('who_reports_on')).toContain('"Who is reporting on <country>?" and "How much of its news comes from abroad?"')
  })
})
