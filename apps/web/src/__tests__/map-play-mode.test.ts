/**
 * The World Map's play mode (/map?play=24h, plan G9) as the nightly recorder
 * films it (Oct 21, 2026): it must cover the site's header and tab bar, and
 * Replay must have a cluster index to draw the moment's reports into. The
 * recorder's first video showed both bars and no dots.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pickTourStop, playCounts, playDateLabel, tourCaption, distanceKm, playbackAdvance, playStepMs, parsePlayLength, parsePlaySlow, playReplayMs, milestoneCrossed, PLAY_MILESTONES, PLAY_TOTAL_MS, PLAY_INTRO_MS, PLAY_OUTRO_MS, TOUR_MIN_HOP_KM, type TourSignal } from '../lib/map-play'

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
const zOf = (src: string, marker: RegExp) => Number(marker.exec(src)?.[1] ?? NaN)

describe('play mode', () => {
  it('sits above the site\'s header and tab bar', () => {
    const map = read('app/map/MapView.tsx')
    const play = zOf(map, /fixed top-0 bottom-0 z-\[(\d+)\] flex flex-col bg-wp-bg \$\{playVertical/)
    const header = zOf(read('components/nav/TopNav.tsx'), /fixed top-0 left-0 right-0 h-\[52px\][^"]*z-\[(\d+)\]/)
    const tabs = zOf(read('components/nav/BottomTabBar.tsx'), /fixed bottom-0 left-0 right-0[^"]*z-\[(\d+)\]/)
    expect(play).toBeGreaterThan(header)
    expect(play).toBeGreaterThan(tabs)
  })
  it('makes the cluster index even when it starts in Replay', () => {
    expect(read('app/map/MapView.tsx')).toContain('if (timelineActive && scRef.current) return')
  })
})

describe('the video (Oct 30, 2026: "add some more layers, make it more exciting")', () => {
  const sig = (id: string, extra: Partial<TourSignal> = {}): TourSignal =>
    ({ id, lat: 10, lng: 20, title: `Story ${id}`, severity: 'medium', status: 'pending', is_breaking: false, ...extra })

  it('flies the camera to the best-ranked story with a place in the last moments, not the one it is at', () => {
    const buckets = [
      { signals: [sig('a', { severity: 'critical' })] },
      { signals: [sig('b', { status: 'verified' }), sig('c', { severity: 'high' })] },
      { signals: [sig('d', { lat: 0, lng: 0, status: 'verified', severity: 'critical' }), sig('e', { lat: NaN })] },
    ]
    expect(pickTourStop(buckets, 2)?.id).toBe('b')              // verified first; d and e have no place
    expect(pickTourStop(buckets, 2, 'b')?.id).toBe('a')         // then the most severe, not the one it is at
    expect(pickTourStop([], 0)).toBeNull()
  })

  it('counts what the replay has shown, and names the day', () => {
    expect(playCounts([{ signals: [{ status: 'verified' }, {}] }, { signals: [{ status: 'verified' }] }], 0)).toEqual({ reports: 2, verified: 1 })
    expect(playDateLabel('2026-10-30T10:00:00Z')).toBe('FRIDAY, OCTOBER 30')
    expect(playDateLabel(null)).toBe('')
  })

  it('opens with the heat, conflict zones and hazards on, and tells the recorder when it is done', () => {
    const map = read('app/map/MapView.tsx')
    expect(map).toContain("useState(() => searchParams.get('hm') === '1' || playParam)")
    expect(map).toContain('const [conflictMode,    setConflictMode]    = useState(playParam)')
    expect(map).toContain('const [hazardsMode,    setHazardsMode]    = useState(playParam)')
    expect(map).toContain('document.documentElement.dataset.playDone = \'1\'')
    expect(read('../../../infrastructure/recorder/record.mjs')).toContain('dataset.playDone')
  })
})

describe('the video, round 2 (Oct 30, 2026: the camera sat on Indonesia, captions named other places, the closing card was empty)', () => {
  const sig = (id: string, extra: Partial<TourSignal> = {}): TourSignal =>
    ({ id, lat: 10, lng: 20, title: `Story ${id}`, severity: 'medium', status: 'pending', is_breaking: false, ...extra })
  const indonesia = { lat: -0.8, lng: 113.9 }

  it('measures distances on the globe', () => {
    const londonParis = distanceKm({ lat: 51.5, lng: -0.13 }, { lat: 48.86, lng: 2.35 })
    expect(londonParis).toBeGreaterThan(338)
    expect(londonParis).toBeLessThan(348)   // about 343 km
    expect(distanceKm(indonesia, indonesia)).toBe(0)
  })
  it('flies somewhere new: no story twice, and far from where it is when it can', () => {
    const buckets = [{ signals: [
      sig('jakarta', { ...indonesia, severity: 'critical', status: 'verified' }),
      sig('borneo', { lat: 0.5, lng: 114.2, severity: 'high', status: 'verified' }),
      sig('athens', { lat: 37.98, lng: 23.73, severity: 'high' }),
    ] }]
    // from Indonesia, the best story more than TOUR_MIN_HOP_KM away beats a better one next door
    expect(distanceKm(indonesia, { lat: 0.5, lng: 114.2 })).toBeLessThan(TOUR_MIN_HOP_KM)
    expect(pickTourStop(buckets, 0, new Set(['jakarta']), indonesia)?.id).toBe('athens')
    // nothing far left: the best one not yet visited
    expect(pickTourStop(buckets, 0, new Set(['jakarta', 'athens']), indonesia)?.id).toBe('borneo')
    expect(pickTourStop(buckets, 0, new Set(['jakarta', 'athens', 'borneo']), indonesia)).toBeNull()
  })
  it('captions the story the camera is at', () => {
    expect(tourCaption(sig('x', { title: '  Floods in Pabna ', severity: 'high', status: 'verified' }))).toEqual({ title: 'Floods in Pabna', severity: 'high', verified: true })
    const map = read('app/map/MapView.tsx')
    expect(map).toContain('caption={tourCaptionNow ?? captionAt(')
    expect(map).toContain('setTourCaptionNow(tourCaption(stop, storyTitlesRef.current))')
  })
  it("captions a story with the story's own headline, as the closing card does, and visits a story once (Nov 8, 2026)", () => {
    const titles = new Map([['krakow', 'Gunman kills 6 in Krakow shopping centre']])
    // one report said nine dead; the caption says what the story (and the closing card) says
    expect(tourCaption(sig('r2', { title: 'Nine dead in Krakow shooting', story: 'krakow' }), titles).title).toBe('Gunman kills 6 in Krakow shopping centre')
    // a report the list doesn't have, or no list: its own headline
    expect(tourCaption(sig('r3', { title: 'Floods in Pabna', story: 'pabna' }), titles).title).toBe('Floods in Pabna')
    expect(tourCaption(sig('r2', { title: 'Nine dead in Krakow shooting', story: 'krakow' })).title).toBe('Nine dead in Krakow shooting')
    // a story whose report it visited is not visited again through another report
    const buckets = [{ signals: [
      sig('r1', { story: 'krakow', severity: 'critical', status: 'verified' }),
      sig('r2', { story: 'krakow', severity: 'critical', status: 'verified' }),
      sig('other', { severity: 'medium' }),
    ] }]
    expect(pickTourStop(buckets, 0, new Set(['r1', 'krakow']))?.id).toBe('other')
    const map = read('app/map/MapView.tsx')
    expect(map).toContain('tourSeenRef.current.add(storyKeyOf(stop))')
    expect(map).toContain('/api/v1/stories?hours=24&limit=20')
  })
  it('reads the day\'s most-reported stories from data.stories, and tells the recorder when the replay begins', () => {
    const map = read('app/map/MapView.tsx')
    expect(map).toContain('Array.isArray(d?.stories) ? d.stories')
    expect(map).toContain('.sort((a, b) => b.outlets - a.outlets))')
    // the closing card's camera jumps, so the recorder's software-drawn map isn't stuck flying
    expect(map).toContain('map.jumpTo({ center: [map.getCenter().lng, 22]')
    expect(map).toContain('document.documentElement.dataset.playPhase = playPhase')
    const rec = read('../../../infrastructure/recorder/record.mjs')
    expect(rec).toContain("dataset.playPhase === 'play'")
    expect(rec).toContain('page.waitForTimeout(TAIL_MS)')
    // a page without its stylesheets, or a replay that never begins, is not saved; the morning run tries again every
    // 5 minutes, 8 times, then once filmed live (Oct 31, 2026: slow motion first; Nov 21: more than one retry)
    expect(rec).toContain('document.styleSheets')
    // (since Nov 27, 2026 whyNotReady words it, with how long it waited: "the replay didn't begin within 300 s (…)")
    expect(rec).toContain(`"the replay didn't begin"))`)
    expect(rec).toContain('return `${what} within ${secs(limitMs)} s')
    expect(rec).toContain("i < tries ? `; trying again in ${retryMs / 60_000} min` : '; trying once live'")
    expect(rec).toContain('const out = await live()')
    // a deploy clears the pages nginx kept from the old build, whose scripts are gone
    expect(read('../../../scripts/server-deploy.sh')).toContain("find /var/cache/nginx/pages -type f -delete")
    expect(read('components/map/PlayOverlay.tsx')).toContain('wp-play-beat" /></div>')
  })
})

describe('the replay keeps its length on a slow machine (Oct 31, 2026: the 5:30 AM video was cut at midnight)', () => {
  it('takes nothing before a step is due', () => {
    expect(playbackAdvance(1_100, 1_000, 625, true)).toEqual({ steps: 0, lastTick: 1_000 })
    expect(playbackAdvance(1_100, 1_000, 0, true)).toEqual({ steps: 0, lastTick: 1_000 })
  })
  it('takes every step a late frame covered in play mode, and carries the rest', () => {
    expect(playbackAdvance(2_400, 1_000, 625, true)).toEqual({ steps: 2, lastTick: 2_250 })
    expect(playbackAdvance(4_000, 1_000, 250, true)).toEqual({ steps: 12, lastTick: 4_000 })
  })
  it('still takes one step a tick on the timeline a reader plays', () => {
    expect(playbackAdvance(4_000, 1_000, 800, false)).toEqual({ steps: 1, lastTick: 4_000 })
  })
  it('plays 24 hours in about a minute at one frame a second, as at 60 frames', () => {
    const buckets = 96, step = playStepMs(buckets)
    const run = (frameMs: number) => {
      let t = 0, last = 0, index = 0
      while (index < buckets - 1 && t < 10 * PLAY_TOTAL_MS) {
        t += frameMs
        const a = playbackAdvance(t, last, step, true)
        last = a.lastTick
        index = Math.min(buckets - 1, index + a.steps)
      }
      return t
    }
    expect(run(1_000)).toBeLessThanOrEqual(PLAY_TOTAL_MS + 1_000)
    expect(run(16)).toBeLessThanOrEqual(PLAY_TOTAL_MS + 16)
    // the old way, one step a frame: the same replay at one frame a second took 95 s
    let t = 0, index = 0
    while (index < buckets - 1) { t += 1_000; index++ }
    expect(t).toBeGreaterThan(1.5 * PLAY_TOTAL_MS)
  })
})

describe('a 30-second video, filmed in slow motion (Oct 31, 2026: "shorten the video go 30 seconds so the quality is higher and crisp")', () => {
  it('reads ?len= from 15 to 120 seconds, and nothing else', () => {
    expect(parsePlayLength('30')).toBe(30)
    expect(parsePlayLength(null)).toBeNull()
    expect(parsePlayLength('')).toBeNull()
    expect(parsePlayLength('5')).toBeNull()
    expect(parsePlayLength('30.5')).toBeNull()
    expect(parsePlayLength('600')).toBeNull()
  })
  it('gives the replay what the title card and the closing card leave of the length', () => {
    expect(playReplayMs(30)).toBe(30_000 - PLAY_INTRO_MS - PLAY_OUTRO_MS)
    expect(PLAY_INTRO_MS + playReplayMs(30) + PLAY_OUTRO_MS).toBe(30_000)
    expect(playReplayMs(15)).toBe(10_000)
  })
  it('reads ?slow= from 1 to 40, else 1', () => {
    expect(parsePlaySlow('30')).toBe(30)
    expect(parsePlaySlow(null)).toBe(1)
    expect(parsePlaySlow('0')).toBe(1)
    expect(parsePlaySlow('2.5')).toBe(1)
    expect(parsePlaySlow('99')).toBe(1)
  })
  it('slows each step by the same factor, its limits too', () => {
    expect(playStepMs(96, playReplayMs(30))).toBe(Math.round(playReplayMs(30) / 96))
    expect(playStepMs(96, playReplayMs(30), 30)).toBe(Math.round((playReplayMs(30) * 30) / 96))
    // 24 hourly steps of a 60 s replay hit the 3 s cap; 30 times slower, the cap is 90 s
    expect(playStepMs(24, 120_000, 30)).toBe(90_000)
    expect(playStepMs(24, PLAY_TOTAL_MS, 30)).toBe(75_000)
  })
  it('slows every timer of the play mode, says when it is ready, and titles the card with the length', () => {
    const map = read('app/map/MapView.tsx')
    expect(map).toContain("document.documentElement.dataset.playReady = '1'")
    expect(map).toContain('PLAY_INTRO_MS * playSlow')
    expect(map).toContain('PLAY_OUTRO_MS * playSlow')
    expect(map).toContain('TOUR_EVERY_MS * playSlow')
    expect(map).toContain('duration: 2400 * playSlow')
    expect(map).toContain('a.playbackRate = rate')
    expect(map).toContain('seconds={playLen ?? 60}')
    // the map's rings (the critical ripple, the gold ring) keep their pace in the sped-up video
    expect(map).toContain('const t = now / playSlow')
    expect(read('components/map/PlayOverlay.tsx')).toContain('IN {seconds} SECONDS')
  })
})

describe('the milestone mornings (plan K11; Devon, Nov 5, 2026: "only at 750,000 then 1,000,000")', () => {
  it('names the milestone the last 24 hours crossed, and nothing on other days', () => {
    expect(PLAY_MILESTONES).toEqual([750_000, 1_000_000])
    // 18,500 a day: crossed in the day (it was 735,000 24 hours ago)
    expect(milestoneCrossed(753_500, 18_500)).toBe(750_000)
    // exactly on it counts; the day before and the day after don't
    expect(milestoneCrossed(750_000, 18_500)).toBe(750_000)
    expect(milestoneCrossed(749_999, 18_500)).toBeNull()
    expect(milestoneCrossed(768_600, 18_500)).toBeNull()
    expect(milestoneCrossed(1_004_000, 18_000)).toBe(1_000_000)
    expect(milestoneCrossed(688_381, 18_550)).toBeNull()
    expect(milestoneCrossed(Number.NaN, 18_000)).toBeNull()
    expect(milestoneCrossed(760_000, -1)).toBeNull()
  })
  it('opens the video with the milestone and closes with it, and the preview says PREVIEW', () => {
    const card = read('components/map/PlayOverlay.tsx')
    expect(card).toContain('{day?.milestone ? (')
    expect(card).toContain('<span className="block mt-1 text-[24px]">NEWS REPORTS</span>')
    expect(card).toContain("{day.preview ? 'PREVIEW · ' : ''}A MILESTONE")
    expect(card).toContain('NEWS REPORTS READ, AND COUNTING')
    // the ordinary mornings keep their card
    expect(card).toContain('IN {seconds} SECONDS')
    const map = read('app/map/MapView.tsx')
    expect(map).toContain('milestoneCrossed(total, Number(d.last24h))')
    expect(map).toContain("searchParams.get('milestone') === 'preview'")
  })
})
