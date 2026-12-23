/**
 * Share pictures and their posts name only words the pictures can draw (Nov 29, 2026): Sudan's newest story had an
 * Arabic headline, which the pictures' renderer can't shape, and Sudan's picture broke partway through being sent
 * (nginx answered 502). A picture is now drawn before it is sent, and drawn again without such words if it fails.
 */

import { describe, it, expect } from 'vitest'
import type { ImageResponse } from 'next/og'
import { drawable, drawablePart } from '../drawable'
import { drawnFirst } from '../card-draw'
import { countryCardText } from '../country-card'
import { entityCardText, plainEntityText } from '../entity-card'
import { weekCardText } from '../week-card'
import { plainStoryText, type CardText } from '../story-card'
import { countryPost, entityPost, weekPost } from '../post-text'

const ARABIC = 'التعادل السلبي يحسم مباراة الهلال السوداني وحوريا كوناكري'

describe('what the pictures can draw', () => {
  it('Latin, Greek and Cyrillic letters, digits, punctuation and symbols; not Arabic, Hebrew, Indic or East Asian scripts', () => {
    expect(drawable('14 Sudanese civilians killed in West Kordofan drone strikes')).toBe(true)
    expect(drawable('“São Tomé” — Zürich’s €5 deal…')).toBe(true)
    expect(drawable('Αθήνα и Москва')).toBe(true)
    expect(drawable('Hà Nội')).toBe(true)
    expect(drawable(ARABIC)).toBe(false)
    expect(drawable('ירושלים')).toBe(false)
    expect(drawable('नई दिल्ली')).toBe(false)
    expect(drawable('東京')).toBe(false)
    expect(drawable('서울')).toBe(false)
    expect(drawable('Gaza 🇵🇸')).toBe(false)
    expect(drawablePart(`Al-Hilal ${ARABIC} 1–1`)).toBe('Al-Hilal 1–1')
    expect(drawablePart(ARABIC)).toBe('')
  })
})

const country = (title: string) => ({
  name: 'Sudan', total_signals: 66,
  recent_signals: [{ title, source_count: 3 }, { title: 'An older story', source_count: 2 }],
  hourly_trend: Array.from({ length: 24 }, (_, i) => ({ hour: `2026-11-29T${String(i).padStart(2, '0')}:00:00Z`, count: 1 })),
})

describe('a country', () => {
  it('names its newest story when the picture can draw it, in the picture and the post alike', () => {
    const c = country('14 Sudanese civilians killed in West Kordofan drone strikes')
    expect(countryCardText(c).story).toBe('14 Sudanese civilians killed in West Kordofan drone strikes')
    expect(countryPost(c, '/countries/SD').body).toContain('Latest: 14 Sudanese civilians killed')
  })

  it('leaves the newest story out of both when its headline is in a script the picture can’t draw', () => {
    const c = country(ARABIC)
    const card = countryCardText(c)
    expect(card.story).toBeNull()
    expect(card.proof).toBeNull()
    const post = countryPost(c, '/countries/SD').body
    expect(post).not.toContain('Latest')
    expect(post).toContain('Sudan: 66 verified stories this week, 24 in the last 24 hours.')
  })
})

describe('an entity and the week', () => {
  const profile = (title: string) => ({
    entity: { id: 'e1', name: 'Al-Hilal', type: 'organisation' },
    activity: { last24h: 2, last7d: 9, daily: [{ n: 1 }, { n: 2 }] },
    stories: [{ title, outletCount: 4, verifiedAt: '2026-11-29T10:00:00Z' }],
  })
  it('leave out a most-reported story the picture can’t draw, in the picture and the post', () => {
    const p = profile(ARABIC) as unknown as Parameters<typeof entityCardText>[0]
    expect(entityCardText(p).story).toBeNull()
    expect(entityPost(p as unknown as Parameters<typeof entityPost>[0], '/entities/al-hilal-e1').body).not.toContain('Most reported')
    const week = { start: '2026-11-23T00:00:00Z', underWay: true, generatedAt: '2026-11-29T20:00:00Z', stories: [{ title: ARABIC, outletCount: 9, verifiedAt: '2026-11-29T10:00:00Z' }] }
    expect(weekCardText(week as unknown as Parameters<typeof weekCardText>[0]).story).toBeNull()
    const post = weekPost(week, '/week').body
    expect(post).toContain('WorldPulse Week')
    expect(post).not.toContain('No. 1')
  })
})

describe('when a picture fails to draw', () => {
  it('is drawn again without the words it couldn’t draw', async () => {
    const broken = () => new Response(new ReadableStream({ start(c) { c.error(new Error('lookupType: 5 - substFormat: 3 is not yet supported')) } })) as unknown as ImageResponse
    const plain = () => new Response('the plain picture', { headers: { 'content-type': 'image/png' } }) as unknown as ImageResponse
    const res = await drawnFirst(broken, plain)
    expect(await res.text()).toBe('the plain picture')
    expect(res.headers.get('content-type')).toBe('image/png')
    const fine = () => new Response('the picture') as unknown as ImageResponse
    expect(await (await drawnFirst(fine, plain)).text()).toBe('the picture')
  })

  it('keeps what it can: a story’s place, an entity’s drawable name', () => {
    const story: CardText = { headline: ARABIC, headlineSize: 50, severity: null, severityColor: '#fff', category: 'Sports', place: 'Sudan', when: null, proof: 'Verified · 3 outlets', verified: true }
    expect(plainStoryText(story).headline).toBe('A report from Sudan')
    expect(plainStoryText({ ...story, place: 'الخرطوم' })).toMatchObject({ headline: 'A report on WorldPulse', place: null })
    expect(plainStoryText({ ...story, headline: 'Fine words' }).headline).toBe('Fine words')
    const entity = { name: `Al-Hilal ${ARABIC}`, nameSize: 58, kind: 'ORGANIZATION', counts: '', bars: [], story: ARABIC, proof: 'Verified · 4 outlets', verified: true }
    expect(plainEntityText(entity)).toMatchObject({ name: 'Al-Hilal', story: null, proof: null })
  })
})
