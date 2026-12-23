'use client'

import type { PlayCaption, PlayPhase } from '@/lib/map-play'

const SEV_DOT: Record<string, string> = {
  critical: '#ff3b5c', high: '#ff9f43', medium: '#f5a623', low: '#00d4aa',
}

export interface PlayDayStats {
  reports: number
  outlets: number
  countries: number
  verified: number
  /** The report count the day crossed (750,000, then 1,000,000: lib/map-play.ts milestoneCrossed); null on other days */
  milestone?: number | null
  /** ?milestone=preview: the milestone card to look at before the day, marked PREVIEW */
  preview?: boolean
}

export interface PlayTopStory {
  title: string
  outlets: number
  /** How many countries its outlets are from (Nov 8, 2026; 0: not known) */
  countries?: number
}

/** A story of the tour as the video shows it (Nov 22, 2026): "CONFLICT · MEXICO", the headline, "103 outlets · 37 countries · verified in 7 min" */
export interface PlayStoryCard {
  tag: string
  title: string
  trust: string
  outlets: number
  countries: number
  severity: string
  /** Its place in the tour, from 1, and the tour's length */
  n: number
  of: number
}

interface PlayOverlayProps {
  phase: PlayPhase
  caption: PlayCaption | null
  timeLabel: string
  /** "FRIDAY, OCTOBER 30" */
  dateLabel: string
  /** 0–1 */
  progress: number
  /** e.g. "LAST 24H" */
  windowLabel: string
  /** The day's numbers for the title card (null while they load) */
  day: PlayDayStats | null
  /** The day's most-reported stories for the closing card */
  topStories: PlayTopStory[]
  /** The video's length for the title card ("THE WORLD IN 30 SECONDS"; ?len=, Oct 31, 2026) */
  seconds?: number
  /** The story tour (Nov 22, 2026): the day's most-reported story, the video's opening, and the story on screen now */
  hook?: PlayStoryCard | null
  story?: PlayStoryCard | null
}

/** Keyframes for the cards, the captions and the ripple at the story the camera visits (page.tsx) */
const PLAY_CSS = `
@keyframes wpPlayIn { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } }
.wp-play-in { animation: wpPlayIn .5s ease-out both }
@keyframes wpPlayRing { from { transform: scale(.35); opacity: .95 } to { transform: scale(3); opacity: 0 } }
.wp-play-ripple { position: relative; width: 26px; height: 26px; pointer-events: none }
.wp-play-ripple i { position: absolute; inset: 0; border-radius: 50%; border: 2px solid var(--c, #f5a623); animation: wpPlayRing 1.6s ease-out infinite }
.wp-play-ripple i + i { animation-delay: .8s }
.wp-play-ripple b { position: absolute; left: 9px; top: 9px; width: 8px; height: 8px; border-radius: 50%; background: var(--c, #f5a623); box-shadow: 0 0 14px 3px var(--c, #f5a623) }
.wp-play-ripple.big { transform: scale(1.7) }
@keyframes wpPlayBeat { 0% { box-shadow: 0 0 0 0 rgba(245,166,35,.55) } 100% { box-shadow: 0 0 0 22px rgba(245,166,35,0) } }
.wp-play-beat { animation: wpPlayBeat 1.4s ease-out infinite }
`

const Mark = ({ size = 15 }: { size?: number }) => (
  <span className="font-display font-bold uppercase" style={{ fontSize: size, letterSpacing: size / 5 }}>
    World<span className="text-wp-amber">Pulse</span>
  </span>
)

/**
 * What the video shows over the map while /map?play= plays (plan G9): the opening (the day's most-reported story
 * since Nov 22, 2026; a title card when the tour has too few stories, or on a milestone morning), the clock and the
 * story the camera is at during the replay, and the closing card with the live map's address
 */
export function PlayOverlay({ phase, caption, timeLabel, dateLabel, progress, windowLabel, day, topStories, seconds = 60, hook = null, story = null }: PlayOverlayProps) {
  const sev = caption ? SEV_DOT[caption.severity] ?? '#8892a4' : '#8892a4'
  const opening = phase === 'intro' && hook && !day?.milestone ? hook : null
  return (
    <>
      <style>{PLAY_CSS}</style>

      {/* The replay: the mark, the clock, the moment's headline and the progress line */}
      {/* (hidden under the opening, whose own first line says what it is) */}
      <div className={`absolute top-4 left-4 right-4 z-20 flex items-start justify-between pointer-events-none text-wp-text ${opening ? 'opacity-0' : ''}`}>
        <div className="drop-shadow">
          <Mark />
          <div className="font-mono text-[10px] tracking-wider opacity-70 mt-0.5">world-pulse.io</div>
        </div>
        <div className="text-right font-mono text-[11px]">
          <div className="tracking-wider flex items-center justify-end gap-1.5">
            {phase === 'play' && <span className="w-1.5 h-1.5 rounded-full bg-[#ff3b5c] wp-play-beat" />}
            {phase === 'outro' ? `${windowLabel} · LIVE MAP` : timeLabel}
          </div>
          {day && <div className="opacity-70 mt-0.5">{day.reports.toLocaleString()} reports · {day.outlets.toLocaleString()} outlets</div>}
        </div>
      </div>

      <div className="absolute left-4 right-4 bottom-8 z-20 pointer-events-none" aria-live="polite">
        {story && phase === 'play' && (
          <div key={story.title} className="wp-play-in bg-[rgba(6,7,13,0.88)] border border-[rgba(255,255,255,0.14)] rounded-xl px-4 py-3.5 backdrop-blur-xl max-w-[640px] mx-auto"
            style={{ borderLeft: `4px solid ${SEV_DOT[story.severity] ?? '#f5a623'}` }}>
            <div className="flex items-center justify-between gap-2 font-mono text-[10.5px] tracking-wider mb-1.5">
              <span style={{ color: SEV_DOT[story.severity] ?? '#f5a623' }}>{story.tag}</span>
              <span className="opacity-60">{story.n} / {story.of}</span>
            </div>
            <div className="text-[19px] leading-snug text-wp-text font-semibold">{story.title}</div>
            <div className="mt-2 font-mono text-[11px] tracking-wide text-wp-amber">{story.trust}</div>
          </div>
        )}
        {!story && caption && phase === 'play' && (
          <div key={caption.title} className="wp-play-in bg-[rgba(6,7,13,0.84)] border border-[rgba(255,255,255,0.12)] rounded-xl px-4 py-3 backdrop-blur-xl max-w-[640px] mx-auto"
            style={{ borderLeft: `3px solid ${sev}` }}>
            <div className="flex items-center gap-2 font-mono text-[10px] tracking-wider mb-1" style={{ color: sev }}>
              <span className="w-2 h-2 rounded-full" style={{ background: sev }} />
              {caption.severity.toUpperCase()}{caption.verified ? ' · VERIFIED' : ''}
            </div>
            <div className="text-[15px] leading-snug text-wp-text font-semibold">{caption.title}</div>
          </div>
        )}
        <div className="mt-3 h-[3px] rounded bg-[rgba(255,255,255,0.15)] overflow-hidden max-w-[640px] mx-auto">
          <div className="h-full bg-wp-amber" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      </div>

      {/* The opening (Nov 22, 2026): the day's most-reported story, over the map at its place, from the first second */}
      {opening && (
        <div className="absolute inset-0 z-30 flex flex-col justify-between px-6 pt-16 pb-10 text-wp-text pointer-events-none"
          style={{ background: 'linear-gradient(180deg, rgba(5,7,13,0.92) 0%, rgba(5,7,13,0.55) 34%, rgba(5,7,13,0) 50%, rgba(5,7,13,0.6) 66%, rgba(5,7,13,0.94) 100%)' }}>
          <div className="wp-play-in">
            <div className="font-mono text-[11px] tracking-[2px] text-wp-amber">THE LAST 24 HOURS{dateLabel ? ` · ${dateLabel}` : ''}</div>
            <div className="mt-4 font-display font-bold leading-[1.02] tracking-[1px]">
              <span className="block text-[46px]">{opening.outlets.toLocaleString('en-US')} OUTLETS</span>
              {opening.countries >= 2 && <span className="block mt-1 text-[24px]">IN {opening.countries} COUNTRIES</span>}
            </div>
            <div className="mt-2 text-[15px] opacity-85">reported one story:</div>
          </div>
          <div className="wp-play-in" style={{ animationDelay: '250ms' }}>
            <div className="font-mono text-[11px] tracking-wider" style={{ color: SEV_DOT[opening.severity] ?? '#f5a623' }}>{opening.tag}</div>
            <div className="mt-1.5 text-[22px] font-semibold leading-snug">{opening.title}</div>
            <div className="mt-2 font-mono text-[11px] tracking-wide text-wp-amber">{opening.trust}</div>
          </div>
        </div>
      )}

      {/* The title card: shown from the first frame, while the map and the day's data load */}
      <div className={`absolute inset-0 z-30 flex flex-col items-center justify-center text-center px-6 text-wp-text pointer-events-none transition-opacity duration-700 ${phase === 'intro' && !opening ? 'opacity-100' : 'opacity-0'}`}
        style={{ background: 'radial-gradient(120% 75% at 50% 38%, #101a2e 0%, #070a12 62%, #05070d 100%)' }}>
        <span className="w-3 h-3 rounded-full bg-wp-amber wp-play-beat" />
        <div className="mt-5"><Mark size={14} /></div>
        {day?.milestone ? (
          // The milestone morning (plan K11): the count the day crossed, then the day itself
          <>
            <div className="mt-6 font-mono text-[11px] tracking-[3px] text-wp-amber">{day.preview ? 'PREVIEW · ' : ''}A MILESTONE</div>
            <h1 className="mt-3 font-display font-bold leading-[1.02] tracking-[1px]">
              <span className="block text-[46px]">{day.milestone.toLocaleString('en-US')}</span>
              <span className="block mt-1 text-[24px]">NEWS REPORTS</span>
            </h1>
            {dateLabel && <div className="mt-4 font-mono text-[12px] tracking-[2px] text-wp-amber">{dateLabel}</div>}
            <p className="mt-5 text-[14px] leading-relaxed max-w-[300px] opacity-80">WorldPulse has now read {day.milestone.toLocaleString('en-US')} reports from the world&apos;s newsrooms. The last 24 hours, in {seconds} seconds.</p>
          </>
        ) : (
          <>
            <h1 className="mt-6 font-display font-bold leading-[1.02] text-[34px] tracking-[1px]">THE WORLD<br />IN {seconds} SECONDS</h1>
            {dateLabel && <div className="mt-4 font-mono text-[12px] tracking-[2px] text-wp-amber">{dateLabel}</div>}
            <p className="mt-5 text-[14px] leading-relaxed max-w-[300px] opacity-80">24 hours of world news on one map: every report, and the stories newsrooms confirmed.</p>
          </>
        )}
        {day && (
          <div className="mt-7 grid grid-cols-3 gap-3 w-full max-w-[320px] wp-play-in">
            {/* (the third is every country covered, not the day's count: Devon, Nov 12, 2026) */}
            {[[day.reports, 'reports'], [day.outlets, 'outlets'], [day.countries, 'countries covered']].map(([n, l]) => (
              <div key={l as string} className="rounded-lg border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.04)] py-2">
                <div className="font-display font-bold text-[19px]">{(n as number).toLocaleString()}</div>
                <div className="font-mono text-[9.5px] leading-[1.25] tracking-wider opacity-60 uppercase px-1">{l as string}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* The closing card: the day's most-reported stories, over the finished map */}
      <div className={`absolute inset-0 z-30 flex flex-col justify-end px-6 pb-14 text-wp-text pointer-events-none transition-opacity duration-700 ${phase === 'outro' ? 'opacity-100' : 'opacity-0'}`}
        style={{ background: 'linear-gradient(180deg, rgba(5,7,13,0) 0%, rgba(5,7,13,0.78) 38%, rgba(5,7,13,0.97) 64%)' }}>
        {phase === 'outro' && hook && (
          // The end card (Nov 22, 2026): the day in three numbers and the live map's address
          <>
            <div className="font-mono text-[11px] tracking-[2px] text-wp-amber wp-play-in">THE LAST 24 HOURS</div>
            {day && (
              <div className="mt-4 grid grid-cols-3 gap-3 w-full max-w-[340px] wp-play-in" style={{ animationDelay: '200ms' }}>
                {[[day.reports, 'reports'], [day.outlets, 'outlets'], [day.countries, 'countries covered']].map(([n, l]) => (
                  <div key={l as string} className="rounded-lg border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.04)] py-2 text-center">
                    <div className="font-display font-bold text-[19px]">{(n as number).toLocaleString()}</div>
                    <div className="font-mono text-[9.5px] leading-[1.25] tracking-wider opacity-60 uppercase px-1">{l as string}</div>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-7 wp-play-in" style={{ animationDelay: '500ms' }}>
              <div className="font-display font-bold text-[24px] leading-tight">Full interactive map<span className="text-wp-amber"> →</span></div>
              <div className="mt-1 font-mono text-[17px] tracking-wide text-wp-amber">world-pulse.io/map</div>
            </div>
          </>
        )}
        {phase === 'outro' && !hook && (
          <>
            <div className="font-mono text-[11px] tracking-[2px] text-wp-amber wp-play-in">THE DAY&apos;S MOST-REPORTED STORIES</div>
            <ol className="mt-4 flex flex-col gap-4">
              {topStories.slice(0, 3).map((s, i) => (
                <li key={s.title} className="wp-play-in" style={{ animationDelay: `${350 + i * 450}ms` }}>
                  <div className="font-mono text-[10.5px] tracking-wider opacity-60">{i + 1} · {s.outlets.toLocaleString()} OUTLETS{(s.countries ?? 0) >= 2 ? ` · ${s.countries} COUNTRIES` : ''}</div>
                  <div className="text-[16px] font-semibold leading-snug">{s.title}</div>
                </li>
              ))}
            </ol>
          </>
        )}
        {phase === 'outro' && (
          <>
            <div className="mt-8 wp-play-in" style={{ animationDelay: `${hook ? 800 : 450 + Math.min(3, topStories.length) * 450}ms` }}>
              {day?.milestone && <div className="mb-2 font-mono text-[11px] tracking-[2px] text-wp-amber">{day.milestone.toLocaleString('en-US')} NEWS REPORTS READ, AND COUNTING</div>}
              <div className="text-[14px] opacity-90">Don&apos;t trust one headline. Count the newsrooms.</div>
              {/* (the beating dot keeps the page painting, so the recorder films the card to the end: Oct 30, 2026,
                  a still closing card was cut to 2 s) */}
              <div className="mt-2 flex items-center gap-2"><Mark size={15} /><span className="font-mono text-[12px] tracking-wider opacity-80">world-pulse.io</span><span className="ml-1 w-2 h-2 rounded-full bg-wp-amber wp-play-beat" /></div>
            </div>
          </>
        )}
      </div>
    </>
  )
}
