/**
 * The developers page and the pricing page offer the same three plans, in the same words, and say the limits the API
 * sets (Dec 14, 2026). Devon: "I don't want to offer something on the website then try to sell something different.
 * It all needs to align and make sense"; "crawlers keep 600 a minute free. Whatever the page says, the server should
 * match."
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const web = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
const api = (p: string) => readFileSync(join(__dirname, '..', '..', '..', 'api', 'src', p), 'utf8')

const DEV = web('app/developers/page.tsx')
const PRICING = web('app/pricing/page.tsx')
const PRICING_META = web('app/pricing/layout.tsx')
const PRO = web('lib/pro-plan.ts')

describe('the plans, on /developers and /pricing alike', () => {
  it('the developers page offers the three plans the pricing page does, first, and links each', () => {
    for (const plan of ['PLANS', 'Free', 'Pro', 'Data license']) expect(DEV).toContain(plan)
    expect(DEV).toContain('href="/pricing#pro"')
    expect(DEV).toContain('href="/pricing#data-license"')
    expect(DEV.indexOf('id="plans"')).toBeGreaterThan(-1)
    expect(DEV.indexOf('id="plans"')).toBeLessThan(DEV.indexOf('id="quick-start"'))
    // one plans section, not a second one at the foot of the page
    expect(DEV.match(/>PLANS</g)?.length).toBe(1)
  })

  it('the data license is said in the pricing page\'s words', () => {
    for (const line of [
      'For AI companies and data teams building on WorldPulse at scale, and for reselling or redistributing its data.',
      'Every verified story with its WorldPulse Count, outlets, figures and places, at the volume your product needs',
      'Resell or redistribute the data, for example as a feed inside a product you sell',
      'Limits and terms set for your product',
      'AI assistants and crawlers are welcome within the published limits',
      'a data license sets the limits and terms for your product',
    ]) {
      expect(DEV, line).toContain(line.slice(0, 60))
      expect(PRICING, line).toContain(line.slice(0, 60))
    }
  })

  it('promises nothing past the terms', () => {
    for (const src of [DEV, PRICING, PRICING_META]) {
      expect(src).not.toMatch(/the data is yours|Your data, your rules|OPEN API|Everything here is free|What is free stays free|Everything on WorldPulse is free/)
    }
  })
})

describe('the limits the pages give are the API\'s', () => {
  const options = api('lib/rate-limit-options.ts')
  const platforms = api('lib/ai-platforms.ts')
  const crawlers = api('lib/ai-crawlers.ts')
  const plan = api('lib/api-plan.ts')

  it('200 a minute, 600 for verified AI crawlers and Pro keys, 50,000 a day on a Pro key', () => {
    expect(options).toMatch(/hasAiAllowance\(req\) \? AI_PLATFORM_PER_MINUTE : 200/)
    expect(platforms).toMatch(/export const AI_PLATFORM_PER_MINUTE = 600\b/)
    expect(plan).toMatch(/PRO_KEY_LIMITS = \{ perMinute: 600, perDay: 50_000 \}/)
    expect(DEV).toContain('verified AI crawlers 600')
    expect(PRICING).toContain('verified AI crawlers 600')
    expect(DEV).toContain('600 a minute and 50,000 a day, on its own key')
    expect(PRO).toContain('600 requests a minute and 50,000 a day')
  })

  it('names every company whose crawlers the API verifies', () => {
    const ids = crawlers.match(/AI_CRAWLER_COMPANIES = \[([^\]]+)\]/)?.[1].match(/'([a-z]+)'/g)?.map(s => s.slice(1, -1)) ?? []
    expect(ids.length).toBeGreaterThan(0)
    const NAME: Record<string, string> = {
      openai: 'OpenAI', anthropic: 'Anthropic', perplexity: 'Perplexity', apple: 'Apple', meta: 'Meta', parallel: 'Parallel', amazon: 'Amazon',
    }
    const row = DEV.match(/A verified AI crawler \(([^)]+)\)/)?.[1] ?? ''
    for (const id of ids) expect(row, id).toContain(NAME[id] ?? id)
  })

  it('no sentence says no key always means 200 a minute', () => {
    for (const src of [DEV, PRICING, PRO]) expect(src).not.toContain('free keys and no key share 200 a minute per address)')
  })
})
