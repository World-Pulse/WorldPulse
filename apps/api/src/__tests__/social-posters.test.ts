/**
 * Automatic Telegram and Bluesky posts (plan G10, lib/social-posters.ts):
 * off without keys, quiet at night, the best verified story once per
 * channel, spaced out and capped per day, a failure pauses the channel.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ListedStory } from '../lib/story-list'

const h = vi.hoisted(() => ({
  kv: new Map<string, string>(),
  ex: new Map<string, number>(),     // each key's EX seconds, as set
  sets: new Map<string, Set<string>>(),
  stories: [] as ListedStory[],
}))

vi.mock('../db/redis', () => ({
  redis: {
    get: async (k: string) => h.kv.get(k) ?? null,
    set: async (k: string, v: string, ...opts: unknown[]) => {
      if (opts.includes('NX') && h.kv.has(k)) return null
      h.kv.set(k, v)
      const i = opts.indexOf('EX')
      if (i >= 0) h.ex.set(k, Number(opts[i + 1]))
      return 'OK'
    },
    del: async (k: string) => { h.kv.delete(k); h.ex.delete(k); return 1 },
    incr: async (k: string) => { const n = Number(h.kv.get(k) ?? 0) + 1; h.kv.set(k, String(n)); return n },
    expire: async () => 1,
    sadd: async (k: string, ...vs: string[]) => { const s = h.sets.get(k) ?? new Set(); for (const v of vs) s.add(v); h.sets.set(k, s); return vs.length },
    sismember: async (k: string, v: string) => (h.sets.get(k)?.has(v) ? 1 : 0),
    smembers: async (k: string) => [...(h.sets.get(k) ?? [])],
    // a minute after it was set
    ttl: async (k: string) => (h.kv.has(k) ? (h.ex.get(k) ?? 3600) - 60 : -2),
  },
}))
vi.mock('../routes/stories', () => ({ topStories: vi.fn(async () => h.stories) }))
// (briefing-email, for newYorkTime, would otherwise connect to Postgres)
vi.mock('../db/postgres', () => ({ db: vi.fn() }))
import { db } from '../db/postgres'

import { runSocialPosts, postableStories, postedIds, blueskyText, blueskyIdentifier, blueskySignInShape, blueskyServer, pauseSeconds, storyLink, telegramText, xText,
  blueskyDraft, postHeadline, postNames, postTags, tagFacets, risingToll, outletCountries, useApiForPosts } from '../lib/social-posters'

const story = (n: number, extra: Partial<ListedStory> = {}): ListedStory => ({
  id: `story-${n}`, leadId: `${n}${n}${n}${n}${n}${n}${n}${n}-0000-0000-0000-000000000000`,
  title: `Earthquake number ${n} shakes the coast`, category: 'disaster', place: 'Chile', severity: 'high',
  size: 5, outlets: ['reuters.com', 'apnews.com', 'bbc.co.uk', 'example.org'], outletCount: 5,
  firstSeenAt: '2026-10-12T10:00:00Z', updatedAt: '2026-10-12T11:00:00Z', verifiedAt: '2026-10-12T11:00:00Z', ...extra,
})

// 10:00 AM New York (EDT) on Oct 12, 2026
const MORNING = new Date('2026-10-12T14:00:00Z')
const minutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000)

let calls: Array<{ url: string; body: unknown }>
beforeEach(() => {
  h.kv.clear(); h.ex.clear(); h.sets.clear()
  h.stories = [story(1), story(2), story(3)]
  calls = []
  process.env.TELEGRAM_BOT_TOKEN = '123:secret'
  process.env.TELEGRAM_CHANNEL = '@worldpulse'
  delete process.env.BLUESKY_HANDLE
  delete process.env.BLUESKY_APP_PASSWORD
  for (const k of ['TWITTER_API_KEY', 'TWITTER_API_SECRET', 'TWITTER_ACCESS_TOKEN', 'TWITTER_ACCESS_SECRET']) delete process.env[k]
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body
    calls.push({ url, body })
    if (url.includes('api.telegram.org')) return new Response(JSON.stringify({ ok: true }), { status: 200 })
    if (url.endsWith('createSession')) return new Response(JSON.stringify({ accessJwt: 'jwt', did: 'did:plc:wp' }), { status: 200 })
    if (url.endsWith('/opengraph-image')) return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 })
    if (url.endsWith('uploadBlob')) return new Response(JSON.stringify({ blob: { ref: 'blob1' } }), { status: 200 })
    if (url.endsWith('createRecord')) return new Response(JSON.stringify({ uri: 'at://x' }), { status: 200 })
    if (url === 'https://api.x.com/2/tweets') return new Response(JSON.stringify({ data: { id: '1', text: 'ok' } }), { status: 201 })
    return new Response('{}', { status: 404 })
  }))
})
afterEach(() => { vi.unstubAllGlobals() })

describe('which stories go out', () => {
  it('only verified stories with 3+ outlets, English headlines, not sports or culture', () => {
    const picked = postableStories([
      story(1),
      story(2, { verifiedAt: null }),
      story(3, { outletCount: 2 }),
      story(4, { category: 'sports' }),
      story(5, { title: 'Le président annonce des mesures pour la région' }),
      story(6, { title: '东京发生地震' }),
    ])
    expect(picked.map(s => s.id)).toEqual(['story-1'])
  })

  it('writes posts that name the outlets and fit Bluesky', () => {
    const s = story(1, { title: 'A'.repeat(400) })
    expect([...blueskyText(s)].length).toBeLessThanOrEqual(300)
    expect(telegramText(story(1))).toContain('Verified · 5 outlets, including Reuters, AP and BBC')
    expect(telegramText(story(1))).toContain('utm_source=telegram&utm_medium=social&utm_campaign=auto')
  })
})

describe('posting', () => {
  it('does nothing without keys', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN
    expect(await runSocialPosts(MORNING)).toEqual({ telegram: 'off', bluesky: 'off', x: 'off' })
    expect(calls).toHaveLength(0)
  })

  it('stays quiet at night (New York)', async () => {
    const r = await runSocialPosts(new Date('2026-10-12T06:00:00Z'))   // 2 AM New York
    expect(r.telegram).toBe('quiet hours')
    expect(calls).toHaveLength(0)
  })

  it('posts the best story once, waits between posts, then posts the next one', async () => {
    expect((await runSocialPosts(MORNING)).telegram).toMatch(/^posted: Earthquake number 1/)
    expect((calls[0]!.body as { chat_id: string }).chat_id).toBe('@worldpulse')
    expect((await runSocialPosts(minutes(MORNING, 30))).telegram).toBe('waiting between posts')
    expect((await runSocialPosts(minutes(MORNING, 80))).telegram).toMatch(/^posted: Earthquake number 2/)
    expect(calls.filter(c => c.url.includes('telegram'))).toHaveLength(2)
  })

  it("doesn't post a story again when its lead has changed (Nov 27, 2026: the Cairo fuel tanker fire)", async () => {
    // posted earlier under its first lead, saved before story ids were saved too
    h.sets.set('social:telegram:posted', new Set(['99999999-0000-0000-0000-000000000000']))
    const lookup = vi.mocked(db).mockImplementation((() => ({
      whereIn: (_c: string, ids: string[]) => ({
        whereNotNull: () => ({ select: async () => (ids.includes('99999999-0000-0000-0000-000000000000') ? [{ story_id: 'story-1' }] : []) }),
      }),
    })) as never)
    expect((await runSocialPosts(MORNING)).telegram).toMatch(/^posted: Earthquake number 2/)
    // both ids are saved now
    expect([...h.sets.get('social:telegram:posted')!]).toEqual(expect.arrayContaining(['story-2', '22222222-0000-0000-0000-000000000000']))
    lookup.mockReset()
  })

  it('posts by the saved ids alone when the lookup fails', async () => {
    vi.mocked(db).mockImplementation((() => { throw new Error('database down') }) as never)
    expect(await postedIds(['11111111-0000-0000-0000-000000000000', 'story-3'])).toEqual(new Set(['11111111-0000-0000-0000-000000000000', 'story-3']))
    vi.mocked(db).mockReset()
  })

  it('stops at the daily limit', async () => {
    h.kv.set('social:telegram:count:2026-10-12', '8')
    expect((await runSocialPosts(MORNING)).telegram).toBe('daily limit reached')
  })

  it('pauses a channel for an hour after a failure, without printing the token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, description: 'Forbidden: bot123:secret is not a member' }), { status: 403 })))
    const r = await runSocialPosts(MORNING)
    expect(r.telegram).toMatch(/^error: Telegram 403/)
    expect(r.telegram).not.toContain('123:secret')
    expect(h.kv.get('social:telegram:pause')).toBe('1')
    expect(h.ex.get('social:telegram:pause')).toBe(3600)
    expect((await runSocialPosts(minutes(MORNING, 10))).telegram).toBe('paused after an error')
    expect(JSON.parse(h.kv.get('social:status')!).telegram.last_error).toMatch(/Telegram 403/)
    // each pass says what it did, so an hour with no post and no error still reads (Oct 30, 2026)
    expect(JSON.parse(h.kv.get('social:status')!).last_pass).toEqual({ at: minutes(MORNING, 10).toISOString(), telegram: 'paused after an error' })
  })

  it('posts to Bluesky with the story card as the link preview', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN
    process.env.BLUESKY_HANDLE = 'worldpulse.bsky.social'
    process.env.BLUESKY_APP_PASSWORD = 'app-pass'
    expect((await runSocialPosts(MORNING)).bluesky).toMatch(/^posted:/)
    const record = calls.find(c => c.url.endsWith('createRecord'))!.body as { record: { text: string; embed: { external: { uri: string; thumb: unknown } } } }
    expect(record.record.embed.external.uri).toContain('utm_source=bluesky')
    expect(record.record.embed.external.thumb).toEqual({ ref: 'blob1' })
    // Dec 19, 2026: the post opens with the count; the card under it keeps the "Verified" line
    expect(record.record.text).toContain('5 outlets have reported this')
    expect((record.record.embed.external as unknown as { description: string }).description).toBe('Verified · 5 outlets, including Reuters, AP and BBC')
  })

  it('signs in to Bluesky with the handle as people copy it (Oct 30, 2026: "Invalid identifier or password")', async () => {
    expect(blueskyIdentifier('@worldpulse.bsky.social')).toBe('worldpulse.bsky.social')
    expect(blueskyIdentifier('  worldpulse.bsky.social \t')).toBe('worldpulse.bsky.social')
    expect(blueskyIdentifier('https://bsky.app/profile/worldpulse.bsky.social')).toBe('worldpulse.bsky.social')
    expect(blueskyIdentifier('worldpulse')).toBe('worldpulse.bsky.social')
    expect(blueskyIdentifier('world-pulse.io')).toBe('world-pulse.io')
    expect(blueskyIdentifier('newsdesk@example.org')).toBe('newsdesk@example.org')
    expect(blueskyIdentifier('did:plc:wp')).toBe('did:plc:wp')
    expect(blueskyIdentifier(undefined)).toBe('')
    delete process.env.TELEGRAM_BOT_TOKEN
    process.env.BLUESKY_HANDLE = '@worldpulse.bsky.social '
    process.env.BLUESKY_APP_PASSWORD = ' app-pass\t'
    expect((await runSocialPosts(MORNING)).bluesky).toMatch(/^posted:/)
    expect(calls.find(c => c.url.endsWith('createSession'))!.body).toEqual({ identifier: 'worldpulse.bsky.social', password: 'app-pass' })
  })
})

describe('Bluesky, steadier (Nov 25, 2026: the 4:16 PM post failed at "createRecord 502: UpstreamFailure")', () => {
  const PDS = 'https://fibercap.us-west.host.bsky.network'
  const pdsDoc = { service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: PDS }] }
  // Bluesky as it answers: the sign-in with its DID document, the account's latest posts, then the picture and the post
  const bluesky = (over: { records?: unknown[]; createRecord?: Response } = {}) => {
    delete process.env.TELEGRAM_BOT_TOKEN
    process.env.BLUESKY_HANDLE = 'world-pulse.io'
    process.env.BLUESKY_APP_PASSWORD = 'abcd-efgh-ijkl-mnop'
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body })
      if (url.endsWith('createSession')) return new Response(JSON.stringify({ accessJwt: 'jwt', did: 'did:plc:wp', didDoc: pdsDoc }), { status: 200 })
      if (url.includes('com.atproto.repo.listRecords')) return new Response(JSON.stringify({ records: over.records ?? [] }), { status: 200 })
      if (url.endsWith('/opengraph-image')) return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 })
      if (url.endsWith('uploadBlob')) return new Response(JSON.stringify({ blob: { ref: 'blob1' } }), { status: 200 })
      if (url.endsWith('createRecord')) return over.createRecord ?? new Response(JSON.stringify({ uri: 'at://x' }), { status: 200 })
      return new Response('{}', { status: 404 })
    }))
  }

  it('signs in at bsky.social, then sends the picture and the post straight to the account\'s own server', async () => {
    bluesky()
    expect((await runSocialPosts(MORNING)).bluesky).toMatch(/^posted: Earthquake number 1/)
    expect(calls.find(c => c.url.endsWith('createSession'))!.url).toBe('https://bsky.social/xrpc/com.atproto.server.createSession')
    expect(calls.find(c => c.url.endsWith('uploadBlob'))!.url).toBe(`${PDS}/xrpc/com.atproto.repo.uploadBlob`)
    expect(calls.find(c => c.url.endsWith('createRecord'))!.url).toBe(`${PDS}/xrpc/com.atproto.repo.createRecord`)
    expect(calls.find(c => c.url.includes('listRecords'))!.url).toBe(`${PDS}/xrpc/com.atproto.repo.listRecords?repo=did%3Aplc%3Awp&collection=app.bsky.feed.post&limit=10`)
  })

  it('counts a story already on the account (a try whose answer was lost) instead of posting it twice', async () => {
    bluesky({ records: [{ value: { embed: { external: { uri: storyLink(story(1), 'bluesky') } } } }] })
    expect((await runSocialPosts(MORNING)).bluesky).toMatch(/^posted: Earthquake number 1/)
    expect(calls.some(c => c.url.endsWith('createRecord'))).toBe(false)
    expect(h.sets.get('social:bluesky:posted')?.has(story(1).leadId)).toBe(true)
    expect(h.kv.get('social:bluesky:count:2026-10-12')).toBe('1')
  })

  it('posts when the account\'s posts can\'t be read', async () => {
    bluesky()
    const real = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => (url.includes('listRecords') ? new Response('{}', { status: 500 }) : real(url, init))))
    expect((await runSocialPosts(MORNING)).bluesky).toMatch(/^posted:/)
    expect(calls.some(c => c.url.endsWith('createRecord'))).toBe(true)
  })

  it('waits 15 minutes after Bluesky\'s own server fails, then tries again', async () => {
    bluesky({ createRecord: new Response(JSON.stringify({ error: 'UpstreamFailure', message: 'UpstreamFailure' }), { status: 502 }) })
    expect((await runSocialPosts(MORNING)).bluesky).toBe('error: Bluesky com.atproto.repo.createRecord 502: UpstreamFailure')
    expect(h.ex.get('social:bluesky:pause')).toBe(900)
    await runSocialPosts(minutes(MORNING, 10))
    expect(JSON.parse(h.kv.get('social:status')!).last_tries.bluesky.paused_minutes_left).toBe(14)
  })

  it('pauses 15 minutes for a server error or no answer, an hour for anything else', () => {
    expect(pauseSeconds('Bluesky com.atproto.repo.createRecord 502: UpstreamFailure')).toBe(900)
    expect(pauseSeconds('Telegram 503: Service Unavailable')).toBe(900)
    expect(pauseSeconds('The operation was aborted due to timeout')).toBe(900)
    expect(pauseSeconds('fetch failed')).toBe(900)
    expect(pauseSeconds('Bluesky com.atproto.server.createSession 401: Invalid identifier or password (as "world-pulse.io"; password in app-password form)')).toBe(3600)
    expect(pauseSeconds('Bluesky com.atproto.server.createSession 429: Rate Limit Exceeded')).toBe(3600)
    expect(pauseSeconds('Telegram 403: Forbidden')).toBe(3600)
  })

  it('takes the account\'s server from the DID document, else bsky.social', () => {
    expect(blueskyServer(pdsDoc)).toBe(PDS)
    expect(blueskyServer({ service: [{ id: 'did:plc:wp#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example.com/' }] })).toBe('https://pds.example.com')
    expect(blueskyServer(undefined)).toBe('https://bsky.social')
    expect(blueskyServer({ service: 'nope' })).toBe('https://bsky.social')
    expect(blueskyServer({ service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'http://pds.example.com' }] })).toBe('https://bsky.social')
    expect(blueskyServer({ service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example.com/x?y=1' }] })).toBe('https://bsky.social')
    expect(blueskyServer({ service: [{ id: '#atproto_labeler', type: 'AtprotoLabeler', serviceEndpoint: 'https://labeler.example.com' }] })).toBe('https://bsky.social')
  })
})

describe('X (plan G7; Devon, Oct 21, 2026: "Yes, 3 a day")', () => {
  const xKeys = () => {
    delete process.env.TELEGRAM_BOT_TOKEN
    process.env.TWITTER_API_KEY = 'ck'; process.env.TWITTER_API_SECRET = 'cs'
    process.env.TWITTER_ACCESS_TOKEN = 'at'; process.env.TWITTER_ACCESS_SECRET = 'as'
  }

  it('a refused Bluesky sign-in says what it was given, never the password (Nov 25, 2026)', async () => {
    process.env.BLUESKY_HANDLE = 'world-pulse.io'
    process.env.BLUESKY_APP_PASSWORD = 'abcd-efgh-ijkl-mnop'
    delete process.env.TELEGRAM_BOT_TOKEN
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('createSession')) return new Response(JSON.stringify({ error: 'AuthenticationRequired', message: 'Invalid identifier or password' }), { status: 401 })
      return new Response('{}', { status: 200 })
    }))
    const r = await runSocialPosts(MORNING)
    expect(r.bluesky).toContain('401: Invalid identifier or password')
    expect(r.bluesky).toContain('as "world-pulse.io"; password in app-password form')
    expect(r.bluesky).not.toContain('abcd-efgh-ijkl-mnop')
  })

  it('describes the sign-in without the password', () => {
    expect(blueskySignInShape('world-pulse.io', 'abcd-efgh-ijkl-mnop')).toBe('as "world-pulse.io"; password in app-password form')
    expect(blueskySignInShape('did:plc:h6qv2my3og23ufuykl4rwdv3', 'x')).toBe('as "did:plc:h6qv2my3og23ufuykl4rwdv3"; password not in app-password form (1 characters)')
    expect(blueskySignInShape('someone@example.com', 'abcd-efgh-ijkl-mnop')).toBe('as an email address; password in app-password form')
    expect(blueskySignInShape("'world-pulse.io'", "'abcd-efgh-ijkl-mnop'")).toBe('as a name that is neither a handle nor a did; password not in app-password form (21 characters)')
    expect(blueskySignInShape('did=did:plc:abc', 'ABCD-EFGH-IJKL-MNOP')).toContain('neither a handle nor a did')
    // the keys swapped: the "handle" holds the app password (made name.bsky.social), which is never shown
    const swapped = blueskySignInShape(blueskyIdentifier('abcd-efgh-ijkl-mnop'), 'world-pulse.io')
    expect(swapped).toBe('as a name in app-password form (the two keys may be swapped); password not in app-password form (14 characters)')
    expect(swapped).not.toContain('abcd')
  })

  it('keeps each channel\'s last try, with the pause left, where a later pass can\'t erase it (Nov 25, 2026)', async () => {
    process.env.BLUESKY_HANDLE = 'world-pulse.io'
    process.env.BLUESKY_APP_PASSWORD = 'abcd-efgh-ijkl-mnop'
    delete process.env.TELEGRAM_BOT_TOKEN
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('createSession')) return new Response(JSON.stringify({ message: 'Rate Limit Exceeded' }), { status: 429 })
      return new Response('{}', { status: 200 })
    }))
    await runSocialPosts(MORNING)
    expect(JSON.parse(h.kv.get('social:bluesky:last_try')!)).toEqual({ at: MORNING.toISOString(), outcome: 'error: Bluesky com.atproto.server.createSession 429: Rate Limit Exceeded' })
    await runSocialPosts(minutes(MORNING, 10))                // paused: the try stays on record
    const st = JSON.parse(h.kv.get('social:status')!)
    expect(st.last_pass.bluesky).toBe('paused after an error')
    expect(st.last_tries.bluesky).toEqual({ at: MORNING.toISOString(), outcome: 'error: Bluesky com.atproto.server.createSession 429: Rate Limit Exceeded', paused_minutes_left: 59 })
    expect(JSON.stringify(st)).not.toContain('abcd-efgh-ijkl-mnop')
  })

  it('fits 280 characters, a link counting as 23', () => {
    const t = xText(story(1, { title: 'A'.repeat(400) }))
    const link = t.slice(t.lastIndexOf('\n') + 1)
    expect(link).toMatch(/^https:\/\/world-pulse\.io\/signals\/.+utm_source=x&utm_medium=social/)
    expect([...t.slice(0, t.lastIndexOf('\n') + 1)].length + 23).toBeLessThanOrEqual(280)
    expect(xText(story(1))).toContain('Earthquake number 1 shakes the coast\n\n✓ Verified · 5 outlets, including Reuters, AP and BBC · Chile\n')
  })

  it('posts the best story with the account\'s own keys, signed', async () => {
    xKeys()
    expect((await runSocialPosts(MORNING)).x).toMatch(/^posted: Earthquake number 1/)
    const post = calls.find(c => c.url === 'https://api.x.com/2/tweets')!
    expect((post.body as { text: string }).text).toContain('utm_source=x')
  })

  it('three a day, four hours apart', async () => {
    xKeys()
    expect((await runSocialPosts(MORNING)).x).toMatch(/^posted:/)
    expect((await runSocialPosts(minutes(MORNING, 120))).x).toBe('waiting between posts')
    h.kv.set('social:x:count:2026-10-12', '3')
    expect((await runSocialPosts(minutes(MORNING, 300))).x).toBe('daily limit reached')
  })
})

describe('Bluesky posts (Dec 19, 2026; Devon: "yes make those four changes")', () => {
  const blueskyKeys = () => {
    delete process.env.TELEGRAM_BOT_TOKEN
    process.env.BLUESKY_HANDLE = 'world-pulse.io'
    process.env.BLUESKY_APP_PASSWORD = 'abcd-efgh-ijkl-mnop'
  }
  // The India coal mine blast's figures as GET /stories/:id/figures gave them, Dec 19, 2026 (newest first)
  const INDIA_KILLED = {
    kind: 'killed', label: 'Killed', values: [
      { value: 42, text: '42', outlets: 29, lastAt: '2026-12-19T04:50:00Z' },
      { value: 36, text: '36', outlets: 12, lastAt: '2026-12-18T08:10:00Z' },
      { value: 33, text: '33', outlets: 25, lastAt: '2026-12-18T03:10:00Z' },
      { value: 18, text: '18', outlets: 3, lastAt: '2026-12-17T06:10:00Z' },
    ],
  }
  const outlets = (byCountry: Record<string, number>) =>
    Object.entries(byCountry).flatMap(([country, n]) => Array.from({ length: n }, (_, i) => ({ site: `${country}${i}.example`, country })))
  afterEach(() => { useApiForPosts(null) })

  it('posts every 3 hours: all six were out by 1:36 PM before', async () => {
    blueskyKeys()
    expect((await runSocialPosts(MORNING)).bluesky).toMatch(/^posted:/)
    expect((await runSocialPosts(minutes(MORNING, 120))).bluesky).toBe('waiting between posts')
    expect((await runSocialPosts(minutes(MORNING, 180))).bluesky).toMatch(/^posted:/)
  })

  it('leaves a feed\'s section label off the headline', () => {
    expect(postHeadline('International News: Trump vetoes bill requiring release of additional Jeffrey Epstein files'))
      .toBe('Trump vetoes bill requiring release of additional Jeffrey Epstein files')
    expect(postHeadline('BREAKING: quake hits Chile')).toBe('Quake hits Chile')
    // a country before the colon is the headline's own (the US State Department's titles)
    expect(postHeadline('United States: Terrorist Designation of Maniac Murder Cult')).toBe('United States: Terrorist Designation of Maniac Murder Cult')
  })

  it('names outlets, never their web addresses', () => {
    expect(postNames(story(1, { outlets: ['example.org', 'reuters.com'] }))).toEqual(['Reuters'])
    for (const n of postNames(story(1, { outlets: ['elcomercio.pe', 'dn.pt', 'ellitoral.com'] }))) expect(n).not.toMatch(/\.(pe|pt|com)$/)
    expect(blueskyText(story(1, { outlets: ['example.org'] }))).not.toContain('example.org')
  })

  it('leaves the story\'s place out (it was sometimes wrong: "China" on a US Senate hearing)', () => {
    const s = story(1, { title: 'Howard Lutnick to Face Senate Grilling About Nvidia and Jensen Huang', place: 'China' })
    expect(blueskyText(s)).not.toContain('China')
    expect(postTags(s.title)).toEqual([])
  })

  it('opens with the count, the headline and the outlets', () => {
    const d = blueskyDraft(story(1, { countries: 35 }))
    expect(d.format).toBe('count')
    expect(d.text).toBe('5 outlets in 35 countries have reported this:\n\nEarthquake number 1 shakes the coast\n\nIncluding Reuters, AP and BBC.\n\n#Earthquake')
  })

  it('gives the toll as it rose, only when it rose every time with 3+ outlets for each value', () => {
    expect(risingToll([INDIA_KILLED])).toEqual([
      { value: 33, text: '33', outlets: 25 }, { value: 36, text: '36', outlets: 12 }, { value: 42, text: '42', outlets: 29 },
    ])
    // one outlet's stray number stays out; a toll that went down isn't a rising one
    expect(risingToll([{ kind: 'killed', values: [
      { value: 4, outlets: 41, lastAt: '2026-12-19T00:00:00Z' }, { value: 78, outlets: 1, lastAt: '2026-12-17T00:00:00Z' },
    ] }])).toBeNull()
    expect(risingToll([{ kind: 'killed', values: [
      { value: 10, outlets: 5, lastAt: '2026-12-19T00:00:00Z' }, { value: 12, outlets: 4, lastAt: '2026-12-18T00:00:00Z' },
    ] }])).toBeNull()
    expect(risingToll(null)).toBeNull()
    const s = story(1, { title: 'Hopes fade for survivors of India coal mine blast with 42 dead', outletCount: 207, countries: 53 })
    const d = blueskyDraft(s, { toll: risingToll([INDIA_KILLED]), byCountry: [] })
    expect(d.format).toBe('toll')
    expect(d.text).toBe('Hopes fade for survivors of India coal mine blast with 42 dead\n\nThe toll as newsrooms reported it:\n'
      + '33 dead (25 outlets)\n36 dead (12 outlets)\n42 dead (29 outlets, the latest)\n\n207 outlets in 53 countries have reported it.\n\n#India')
  })

  it('says who is covering it on every other post, when 4+ countries have 2+ outlets each', () => {
    const byCountry = outletCountries([...outlets({ IN: 10, VN: 9, US: 8, GR: 6, MX: 6 }), { site: 'x.example', country: null }])
    expect(byCountry.slice(0, 3)).toEqual([{ code: 'IN', outlets: 10 }, { code: 'VN', outlets: 9 }, { code: 'US', outlets: 8 }])
    const s = story(1, { title: 'Trump threatens to pull U.S. troops from South Korea over trade deficit', outletCount: 75, countries: 24 })
    const who = blueskyDraft(s, { toll: null, byCountry }, 1)
    expect(who.format).toBe('who')
    expect(who.text).toBe("Who's covering it? 75 outlets in 24 countries.\n\nTrump threatens to pull U.S. troops from South Korea over trade deficit\n\n"
      + '🇮🇳 India 10\n🇻🇳 Vietnam 9\n🇺🇸 US 8\n🇬🇷 Greece 6\n\n#US #SouthKorea')
    expect(blueskyDraft(s, { toll: null, byCountry }, 2).format).toBe('count')
    // too thin a spread: the count
    expect(blueskyDraft(s, { toll: null, byCountry: outletCountries(outlets({ IN: 5, VN: 1, US: 1, GR: 1 })) }, 1).format).toBe('count')
  })

  it('closes with up to two hashtags: the place the headline names, then its topic or a second place', () => {
    expect(postTags('Peruvian Andes mudslide death toll rises to 21')).toEqual(['Peru', 'Landslide'])
    expect(postTags('Magnitude 7.1 earthquake strikes Russia\'s Shikotan region, USGS says')).toEqual(['Russia', 'Earthquake'])
    expect(postTags('Ukraine strikes Russian bridge to Crimea, Russia says')).toEqual(['Ukraine', 'Russia'])
    expect(postTags('Fighting flares in South Sudan')).toEqual(['SouthSudan'])
    expect(postTags('Storm floods New Mexico towns')).toEqual(['Floods'])
    expect(postTags('U.N. approves conditions for the drawdown of the peacekeeping force in Lebanon')).toEqual(['Lebanon'])
    expect(postTags('Mangione sentenced to 35 years for UnitedHealthcare CEO’s killing')).toEqual([])
  })

  it('marks the hashtags as Bluesky tags, at their byte offsets', () => {
    const text = "Who's covering it?\n\n🇮🇳 India 10 — café\n\n#India #Earthquake"
    const facets = tagFacets(text, ['India', 'Earthquake']) as Array<{ index: { byteStart: number; byteEnd: number }; features: Array<{ $type: string; tag: string }> }>
    const bytes = new TextEncoder().encode(text)
    expect(facets.map(f => new TextDecoder().decode(bytes.slice(f.index.byteStart, f.index.byteEnd)))).toEqual(['#India', '#Earthquake'])
    expect(facets[0]!.features[0]).toEqual({ $type: 'app.bsky.richtext.facet#tag', tag: 'India' })
  })

  it('fits 300 graphemes, cutting the headline, never the toll or the tags', () => {
    const d = blueskyDraft(story(1, { title: `India ${'mine blast '.repeat(40)}`, outletCount: 207, countries: 53 }), { toll: risingToll([INDIA_KILLED]), byCountry: [] })
    expect([...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(d.text)].length).toBeLessThanOrEqual(300)
    expect(d.text).toContain('…')
    expect(d.text).toContain('42 dead (29 outlets, the latest)')
    expect(d.text.endsWith('#India')).toBe(true)
  })

  it('asks the API for the story\'s toll and outlets, and posts them with the tags marked', async () => {
    blueskyKeys()
    h.stories = [story(1, { title: 'Hopes fade for survivors of India coal mine blast with 42 dead', outletCount: 207, countries: 53 })]
    const asked: string[] = []
    useApiForPosts({ inject: (async (o: { url: string }) => {
      asked.push(o.url)
      const data = o.url.endsWith('/figures') ? { figures: [INDIA_KILLED] } : { outletInfo: outlets({ IN: 72, BD: 17, NP: 9, BR: 5 }) }
      return { statusCode: 200, json: () => ({ success: true, data }) }
    }) as never })
    expect((await runSocialPosts(MORNING)).bluesky).toMatch(/^posted: Hopes fade/)
    expect(asked.sort()).toEqual([`/api/v1/stories/${h.stories[0]!.leadId}`, `/api/v1/stories/${h.stories[0]!.leadId}/figures`])
    const record = (calls.find(c => c.url.endsWith('createRecord'))!.body as { record: { text: string; facets: unknown[]; embed: { external: { title: string } } } }).record
    expect(record.text).toContain('The toll as newsrooms reported it:\n33 dead (25 outlets)')
    expect(record.facets).toHaveLength(1)
    expect(record.embed.external.title).toBe('Hopes fade for survivors of India coal mine blast with 42 dead')
  })

  it('opens with the count when the API can\'t be asked', async () => {
    blueskyKeys()
    useApiForPosts({ inject: (async () => { throw new Error('down') }) as never })
    expect((await runSocialPosts(MORNING)).bluesky).toMatch(/^posted:/)
    const record = (calls.find(c => c.url.endsWith('createRecord'))!.body as { record: { text: string } }).record
    expect(record.text.startsWith('5 outlets have reported this:')).toBe(true)
  })
})
