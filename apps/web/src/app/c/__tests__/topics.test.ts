import { describe, it, expect } from 'vitest'
import { SITEMAP_TOPICS, TOPIC_CATEGORY, TOPIC_META } from '../topics'

/** The report categories the database has (apps/api/src/db/migrate.ts, CREATE TYPE category) */
const CATEGORIES = ['breaking', 'conflict', 'geopolitics', 'climate', 'health', 'economy', 'technology', 'science', 'elections',
  'culture', 'disaster', 'security', 'sports', 'space', 'politics', 'other']

describe('topic pages', () => {
  it('each shows a category the reports have, and has a name and description', () => {
    for (const [slug, category] of Object.entries(TOPIC_CATEGORY)) {
      expect(CATEGORIES, slug).toContain(category)
      expect(TOPIC_META[slug]?.label, slug).toBeTruthy()
      expect(TOPIC_META[slug]?.description, slug).toBeTruthy()
    }
  })

  it('the sitemap lists one page per category: not markets or politics, which repeat economy and elections', () => {
    expect(SITEMAP_TOPICS).not.toContain('markets')
    expect(SITEMAP_TOPICS).not.toContain('politics')
    expect(new Set(SITEMAP_TOPICS.map(s => TOPIC_CATEGORY[s])).size).toBe(SITEMAP_TOPICS.length)
    expect(SITEMAP_TOPICS).toEqual(expect.arrayContaining(['breaking', 'conflict', 'climate', 'geopolitics', 'technology']))
  })
})
