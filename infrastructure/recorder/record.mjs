/**
 * "The world in 30 seconds" (plan G9, slice 2; Devon, Oct 21, 2026: "Yes,
 * once a night"; Oct 31: "shorten the video ... to 30 seconds so the quality
 * is higher and crisp"): films the World Map's play mode (/map?play=24h&len=30:
 * a title card, the last 24 hours, the day's most-reported stories) in a
 * phone's 9:16 frame, every morning, as an MP4 ready to post (X, LinkedIn,
 * Reels, TikTok, Shorts).
 *
 * Slow motion since Oct 31, 2026: the server draws the map in software at 2 or
 * 3 frames a second, so filming the page live gave a jerky video (Oct 30's
 * froze for 0.3-0.7 s every half second: "a small lag") and, on a busy
 * morning, a slow one. Now the page plays SLOW times slower (?slow=: the
 * replay, the cards, the camera's flights and the cards' animations), the
 * recorder takes each drawing of the screen (drawn at 1.6 times the page's
 * 450 x 800, for smooth edges) with the time it came, and the drawings are
 * laid out SLOW times faster at 30 frames a second, as 720 x 1280: a smooth
 * video whatever the machine. If that fails it tries again every 5 minutes, 8
 * times in all, then once filmed live, the way until Oct 31 (Nov 21, 2026: two
 * mornings were lost to a page whose day didn't come in time; each step is in
 * OUT_DIR/recorder-status.json, which the status page shows).
 *
 *   node record.mjs                wait for RECORD_AT each day, record, repeat
 *   node record.mjs --now          record once now and stop
 *   node record.mjs --now --live   once, filmed live (the old way)
 *
 * Files: OUT_DIR/world-in-60s-YYYY-MM-DD.mp4 (New York's date; the name kept
 * from the minute-long video, so the links and the status file still find it),
 * kept KEEP_DAYS days; with the uploads volume as OUT_DIR they are served at
 * https://world-pulse.io/uploads/video/world-in-60s-YYYY-MM-DD.mp4.
 * Beside it since Nov 11, 2026, world-in-60s-YYYY-MM-DD.json: what the video
 * showed (the page's data-play-card: the title card's numbers and the closing
 * card's stories), so the morning post gives the video's own numbers.
 * And since Nov 22, 2026 (Devon, on Grok's read of the video: "it should be 1,
 * 2, and 3"), world-in-15s-YYYY-MM-DD.mp4: a 15-second cut, the video's first
 * SHORT_HEAD_S seconds (the opening story and the next) and its last
 * SHORT_TAIL_S (the end card with the map's address).
 */

import { execFile } from 'node:child_process'
import { mkdir, readdir, rm, stat, rename, mkdtemp, writeFile, link } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const URL_TO_RECORD = process.env.RECORD_URL || 'https://world-pulse.io/map?play=24h&frame=vertical&len=30&utm_source=video'
/** Slow motion: the page plays this many times slower while it is filmed (its ?slow=) */
const SLOW = Number(process.env.SLOW || 30)
const OUT_DIR = process.env.OUT_DIR || '/out/video'
const RECORD_AT = process.env.RECORD_AT || '05:30'       // New York time
const KEEP_DAYS = Number(process.env.KEEP_DAYS || 14)
/**
 * Since Oct 30, 2026 the page opens on a title card, plays the day, shows the day's most-reported stories and
 * then sets data-play-done on <html>: the recording stops there, or after RECORD_MS at the most
 */
const RECORD_MS = Number(process.env.RECORD_MS || 120_000)
/** Seconds cut from the start at the least: the blank page before the title card */
const TRIM_START = Number(process.env.TRIM_START || 1.5)
/**
 * Seconds of title card kept before the replay begins (the page sets data-play-phase="play"): the rest of the wait
 * for the map is cut (Oct 30, 2026: the first lively video held its title card for 11 s, from a white page on)
 */
const INTRO_KEEP = Number(process.env.INTRO_KEEP || 3.2)
/** Milliseconds filmed after data-play-done, so the closing card isn't cut short (the frames trail the page) */
const TAIL_MS = Number(process.env.TAIL_MS || 3_000)
/**
 * The replay must begin within this long, or the page is broken and nothing is saved (Oct 30, 2026: a recording
 * started as a deploy finished got the page without its stylesheets and filmed 4 minutes of bare text).
 * The page must open within OPEN_MS and come with its stylesheets and play mode within STYLED_MS. Nov 24-26, 2026:
 * no video three mornings running, every try of the hour failed while the server ran at a load of 21 to 23 on its 2
 * processors with 2.5 to 3.1 GB in swap; the same page was ready in 11 to 14 s on an idle machine and on one held at
 * a load of 20 with memory to spare. So each step gets minutes (it was 60, 45 and 100 s), and every try's outcome is
 * kept in the status file with how long each step took and what the page itself said (tryRecord, whyNotReady).
 */
const START_MS = Number(process.env.START_MS || 300_000)
const OPEN_MS = Number(process.env.OPEN_MS || 180_000)
const STYLED_MS = Number(process.env.STYLED_MS || 180_000)
/**
 * After a failed morning recording, wait this long and try again, frame by frame, up to TRIES times in all, then
 * once live (Nov 21, 2026: on Nov 20 and 21 the page's day didn't come in time at 5:30, the one retry 3 minutes
 * later failed the same way, and there was no video; now the tries run for about an hour, and since Nov 26, when each
 * step got minutes, up to about two and a half when every one fails: the last ends by about 8 AM)
 */
const RETRY_MS = Number(process.env.RETRY_MS || 300_000)
const TRIES = Number(process.env.TRIES || 8)
/** A started recorder catches up on the day's video when it is missing and the morning is this young (minutes) */
const CATCH_UP_MIN = Number(process.env.CATCH_UP_MIN || 240)
/** The page's own questions and the encoder get this long before a recording counts as stuck */
const EVAL_MS = 15_000, CLOSE_MS = 30_000, ENCODE_MS = 15 * 60_000
/** The 15-second cut: this many seconds from the start, and this many from the end */
const SHORT_HEAD_S = Number(process.env.SHORT_HEAD_S || 10.5)
const SHORT_TAIL_S = Number(process.env.SHORT_TAIL_S || 4.5)
/** What the recorder is doing, for the status page (scripts/ops-status.sh daily_video: status) */
const STATUS_FILE = 'recorder-status.json'

/** Where the video starts: INTRO_KEEP seconds before the replay began, never before TRIM_START */
export function trimStart(playStartedAfterMs) {
  if (!Number.isFinite(playStartedAfterMs) || playStartedAfterMs <= 0) return TRIM_START
  return Math.max(TRIM_START, Math.round((playStartedAfterMs / 1000 - INTRO_KEEP) * 10) / 10)
}
/**
 * A phone-sized page (CSS pixels), made a 720 × 1280 video. (Playwright records
 * a page at its CSS size whatever its pixel density: a 360 × 640 phone at
 * twice the density filled only a quarter of a 720 × 1280 video, Oct 21.)
 */
const W = 450, H = 800, OUT_W = 720, OUT_H = 1280
/** Frames a second in the video, and the most seconds of video (a page that never says it's done) */
const FPS = Number(process.env.FPS || 30)
const MAX_VIDEO_S = Number(process.env.MAX_VIDEO_S || 90)
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
/** Frame n's file name (ffmpeg reads f%05d.jpg) */
export const frameName = n => `f${String(n).padStart(5, '0')}.jpg`
/** The page's address in slow motion */
export function slowUrl(url = URL_TO_RECORD, slow = SLOW) {
  const u = new URL(url)
  u.searchParams.set('slow', String(slow))
  return u.toString()
}
/**
 * The video's frames from the captures: frame i (at i / fps s of video) shows the newest capture taken by
 * i / fps * slow s of filming. `at`: each capture's time in ms since filming began, in order. Returns, for each
 * video frame, the index of its capture
 */
export function layOut(at, fps = FPS, slow = SLOW) {
  if (!at.length) return []
  const frames = Math.floor((at[at.length - 1] / slow / 1000) * fps) + 1
  const out = []
  let j = 0
  for (let i = 0; i < frames; i++) {
    const real = (i / fps) * slow * 1000
    while (j + 1 < at.length && at[j + 1] <= real) j++
    out.push(j)
  }
  return out
}

const log = (...a) => console.log(new Date().toISOString(), '[recorder]', ...a)

/** A promise that gives up after `ms` (the page or ffmpeg stuck: Nov 21, 2026) */
export function within(promise, ms, what) {
  let timer
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took more than ${Math.round(ms / 1000)} s`)), ms) }),
  ])
}

/** Plain text on one line, at most `n` characters */
const plain = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n)
/** An error's first line (Playwright's messages go on with many lines of its call log) */
export function firstLine(err) {
  return String(err?.message ?? err ?? '').split('\n')[0].trim()
}
const secs = ms => Math.round(ms / 1000)

/**
 * The status page reads the status file only while it is under 4,000 bytes (scripts/ops-status.sh): when a long
 * morning's tries would take it past this, the oldest go first
 */
const STATUS_MAX_BYTES = 3_500

/** The status file's contents: what happened last, plain words, no more than the status page shows */
export function statusRecord(state, note, now = new Date(), extra = {}) {
  const rec = { at: now.toISOString(), state, note: plain(note, 200), ...extra }
  if (Array.isArray(rec.tries)) rec.tries = [...rec.tries]
  if (Array.isArray(rec.last_morning?.tries)) rec.last_morning = { ...rec.last_morning, tries: [...rec.last_morning.tries] }
  const lists = [rec.tries, rec.last_morning?.tries].filter(Array.isArray)
  while (Buffer.byteLength(JSON.stringify(rec)) > STATUS_MAX_BYTES && lists.some(l => l.length)) {
    lists.reduce((a, b) => (b.length > a.length ? b : a)).shift()
  }
  return rec
}

/**
 * A try as the status file keeps it (Nov 26, 2026): its number, when it began, how many seconds it took, and why it
 * failed or the file it saved (with the seconds the page took to be ready, to see how near a morning came to the limit)
 */
export function tryRecord(n, startedAt, endedAt, { why, file, live, readyS } = {}) {
  return {
    try: n, at: new Date(startedAt).toISOString(), s: secs(endedAt - startedAt),
    ...(live ? { live: true } : {}), ...(Number.isFinite(readyS) ? { ready_s: readyS } : {}),
    ...(file ? { file: plain(file, 60) } : { why: plain(why, 140) }),
  }
}

/**
 * Why the page wasn't ready, in one line (Nov 26, 2026): when it opened and had its styles (seconds from the start),
 * the map's day as the page was answered (the timeline's statuses) and the page's own last errors
 */
export function whyNotReady(limitMs, steps = {}, timeline = [], errors = [], what = "the map and the day weren't ready") {
  const parts = []
  if (steps.opened != null) parts.push(`opened in ${secs(steps.opened)} s`)
  if (steps.styled != null) parts.push(`styles at ${secs(steps.styled)} s`)
  parts.push(`the day's answers: ${timeline.length ? timeline.slice(-3).join(', ') : 'none'}`)
  if (errors.length) parts.push(`page errors: ${errors.slice(-2).map(e => plain(e, 60)).join(' | ')}`)
  return `${what} within ${secs(limitMs)} s (${parts.join('; ')}): nothing saved`
}

/**
 * The note while the recorder waits for the next morning, with how the last one went (Nov 26, 2026: "waiting" took
 * the place of the morning's reasons two minutes after its last try, so nothing said why three mornings had no video)
 */
export function waitingNote(minutes, last) {
  const base = `next recording in ${minutes} min`
  if (!last || !Array.isArray(last.tries) || !last.tries.length) return base
  const end = last.tries[last.tries.length - 1]
  return last.file
    ? `${base}; ${last.date}: saved on try ${end.try}${end.live ? ', filmed live' : ''}`
    : `${base}; ${last.date}: no video after ${last.tries.length} tries; the last: ${end.why ?? '?'}`
}

/** Writes the status file beside the videos (never fails the recorder) */
async function setStatus(state, note, extra = {}) {
  try {
    await mkdir(OUT_DIR, { recursive: true })
    const tmp = join(OUT_DIR, `.${STATUS_FILE}`)
    await writeFile(tmp, JSON.stringify(statusRecord(state, note, new Date(), extra)))
    await rename(tmp, join(OUT_DIR, STATUS_FILE))
  } catch { /* the status is a convenience */ }
}

/**
 * Whether a recorder that has just started should record now: today's video is missing and the morning's
 * RECORD_AT passed less than CATCH_UP_MIN minutes ago (a deploy or a restart in the morning no longer skips a day)
 */
export function shouldCatchUp(now, files, at = RECORD_AT, windowMin = CATCH_UP_MIN) {
  const { date, minutes } = nyParts(now)
  const [h, m] = at.split(':').map(Number)
  const since = minutes - (h * 60 + m)
  return since >= 0 && since < windowMin && !files.includes(`world-in-60s-${date}.mp4`)
}

function nyParts(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map(x => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) }
}

/** Milliseconds until the next RECORD_AT in New York */
export function msUntilNext(now = new Date(), at = RECORD_AT) {
  const [h, m] = at.split(':').map(Number)
  const target = h * 60 + m
  const { minutes } = nyParts(now)
  let wait = target - minutes
  if (wait <= 0) wait += 24 * 60
  return wait * 60_000 - now.getSeconds() * 1000
}

function run(cmd, args) {
  return new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 1 << 24, timeout: ENCODE_MS, killSignal: 'SIGKILL' }, (err, stdout, stderr) => (err ? reject(new Error(`${cmd}: ${stderr || err.message}`)) : resolve(stdout))))
}

/** The page must run the play mode with its stylesheets (the site's own: the map's and the page's inline styles load
 *  even when it doesn't) */
async function checkStyled(page, steps = {}) {
  const styled = await page.waitForFunction(() => document.documentElement.dataset.playPhase !== undefined
    && [...document.styleSheets].some(sheet => { try { return (sheet.href || '').includes('/_next/static/') && sheet.cssRules.length > 100 } catch { return false } }),
    null, { timeout: STYLED_MS, polling: 500 })
    .then(() => true, () => false)
  if (!styled) {
    const opened = steps.opened != null ? ` (opened in ${secs(steps.opened)} s)` : ''
    throw new Error(`the page came without its stylesheets or its play mode within ${secs(STYLED_MS)} s${opened}: nothing saved`)
  }
}

/**
 * Opens the play page and waits for its stylesheets and play mode, timing each step from the start; the page's
 * answers for the map's day and its own last errors are kept for the reason a try fails (Nov 26, 2026)
 */
async function openPage(page, url) {
  const seen = { timeline: [], errors: [] }
  const keep = (list, v) => { list.push(firstLine(v)); if (list.length > 5) list.shift() }
  page.on('response', r => { if (r.url().includes('/signals/map/timeline')) keep(seen.timeline, r.status()) })
  page.on('pageerror', err => keep(seen.errors, err))
  page.on('console', m => { if (m.type() === 'error') keep(seen.errors, m.text()) })
  const start = Date.now()
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: OPEN_MS })
  } catch (err) {
    throw new Error(`the page didn't open within ${secs(OPEN_MS)} s (${plain(firstLine(err), 80)}): nothing saved`)
  }
  const steps = { opened: Date.now() - start }
  await checkStyled(page, steps)
  steps.styled = Date.now() - start
  return { start, steps, seen }
}

/** The MP4 every app takes from a video or a frame sequence: H.264, a quiet audio track some apps want */
async function encode(inputArgs, date, extraVideoArgs = []) {
  await mkdir(OUT_DIR, { recursive: true })
  const tmp = join(OUT_DIR, `.world-in-60s-${date}.mp4`)
  const out = join(OUT_DIR, `world-in-60s-${date}.mp4`)
  await run('ffmpeg', ['-y', ...inputArgs, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', ...extraVideoArgs,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '64k',
    '-movflags', '+faststart', tmp])
  await rename(tmp, out)
  const s = await stat(out)
  log('saved', out, `${Math.round(s.size / 1024)} KB`)
  return out
}

/**
 * ffmpeg's arguments for the 15-second cut of a video `duration` seconds long: its start and its end, one after the
 * other, with the same quiet audio track; null when the video is too short to cut (the whole of it is short already)
 */
export function shortCutArgs(input, output, duration, head = SHORT_HEAD_S, tail = SHORT_TAIL_S) {
  if (!Number.isFinite(duration) || duration < head + tail + 2) return null
  const from = Math.round((duration - tail) * 100) / 100
  return ['-y', '-i', input, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
    '-filter_complex', `[0:v]trim=0:${head},setpts=PTS-STARTPTS[a];[0:v]trim=start=${from},setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0[v]`,
    '-map', '[v]', '-map', '1:a', '-shortest',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '64k',
    '-movflags', '+faststart', output]
}

/** The 15-second cut beside the video (world-in-15s-<date>.mp4); a failure is logged, never the morning's failure */
async function cutShort(full, date) {
  try {
    const duration = Number(String(await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', full])).trim())
    const tmp = join(OUT_DIR, `.world-in-15s-${date}.mp4`)
    const out = join(OUT_DIR, `world-in-15s-${date}.mp4`)
    const args = shortCutArgs(full, tmp, duration)
    if (!args) { log(`the video is ${duration} s: no 15-second cut`); return null }
    await run('ffmpeg', args)
    await rename(tmp, out)
    log('saved', out, `${Math.round((await stat(out)).size / 1024)} KB`)
    return out
  } catch (err) {
    log('no 15-second cut:', String(err?.message ?? err).slice(0, 200))
    return null
  }
}

/**
 * What the video showed (Nov 11, 2026): the page's data-play-card (apps/web/src/lib/map-play.ts playCard), checked
 * and kept to its numbers and three stories; null when the page had none (an older site) or it isn't a card
 */
export function cardFile(raw, date, now = new Date()) {
  let card
  try { card = JSON.parse(String(raw)) } catch { return null }
  if (!card || typeof card !== 'object') return null
  const n = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0)
  if (n(card.reports) === 0) return null
  const top = (Array.isArray(card.top) ? card.top : [])
    .filter(t => t && typeof t.title === 'string' && t.title.trim())
    .slice(0, 3)
    .map(t => ({ title: t.title.trim().slice(0, 200), outlets: n(t.outlets), countries: n(t.countries) }))
  return {
    date, video: `world-in-60s-${date}.mp4`, recorded_at: now.toISOString(),
    reports: n(card.reports), outlets: n(card.outlets), countries: n(card.countries), verified: n(card.verified),
    milestone: n(card.milestone) || null, top,
  }
}

/** The card as the page has it now (before the page closes); null when it has none */
async function readCard(page) {
  return within(page.evaluate(() => document.documentElement.dataset.playCard || null), EVAL_MS, 'reading the card').catch(() => null)
}

/** Saves the card beside the video, once the video is saved (never fails the recording) */
async function saveCard(raw, date) {
  const card = cardFile(raw, date)
  if (!card) { log('no card on the page: the video is saved without its numbers'); return }
  try {
    const tmp = join(OUT_DIR, `.world-in-60s-${date}.json`), out = join(OUT_DIR, `world-in-60s-${date}.json`)
    await writeFile(tmp, JSON.stringify(card))
    await rename(tmp, out)
    log('saved', out, `(${card.reports} reports, ${card.top.length} stories)`)
  } catch (err) {
    log('the card was not saved:', err?.message ?? err)
  }
}

/** In slow motion (since Oct 31, 2026): smooth and sharp whatever the machine's drawing speed */
export async function recordOnce() {
  const { date } = nyParts()
  const work = await mkdtemp(join(tmpdir(), 'rec-'))
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: GL_ARGS,
  })
  try {
    const scale = OUT_W / W
    const context = await browser.newContext({
      viewport: { width: W, height: H }, deviceScaleFactor: scale, isMobile: true, hasTouch: true, colorScheme: 'dark',
    })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    const url = slowUrl()
    log(`opening ${url} (${SLOW} times slower)`)
    readyS = null
    const opening = await openPage(page, url)
    // Ready: the map and the day have loaded and the title card has its moment (data-play-ready; an older page:
    // the replay's start)
    const ready = await page.waitForFunction(() => document.documentElement.dataset.playReady === '1' || document.documentElement.dataset.playPhase === 'play',
      null, { timeout: START_MS, polling: 100 }).then(() => true, () => false)
    if (!ready) throw new Error(whyNotReady(START_MS, opening.steps, opening.seen.timeline, opening.seen.errors))
    readyS = secs(Date.now() - opening.start)
    log(`ready at ${readyS} s (opened in ${secs(opening.steps.opened)} s, styles at ${secs(opening.steps.styled)} s)`)
    const shots = join(work, 'shots'), seq = join(work, 'seq')
    await mkdir(shots)
    await mkdir(seq)
    // The screen as the page draws it (DevTools' screencast, like Playwright's own recording): a frame each time
    // the page draws, with the time it came
    const at = [], writes = []
    const t0 = Date.now()
    cdp.on('Page.screencastFrame', f => {
      const n = at.length
      at.push(Date.now() - t0)
      writes.push(writeFile(join(shots, `s${String(n).padStart(6, '0')}.jpg`), Buffer.from(f.data, 'base64')))
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
    })
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: OUT_W, maxHeight: OUT_H, everyNthFrame: 1 })
    const maxMs = MAX_VIDEO_S * SLOW * 1000
    let doneAt = null
    while (Date.now() - t0 < maxMs) {
      // (a page too busy to answer within EVAL_MS counts as not done yet: the loop still ends by maxMs)
      const done = await within(page.evaluate(() => document.documentElement.dataset.playDone === '1'), EVAL_MS, 'the page').catch(() => false)
      if (done) { doneAt = Date.now() - t0; break }
      await new Promise(r => setTimeout(r, 250))
    }
    await within(cdp.send('Page.stopScreencast'), EVAL_MS, 'stopping the screencast').catch(() => {})
    await Promise.all(writes)
    if (!at.length) throw new Error('the page drew nothing while it played: nothing saved')
    // the last drawing stays on screen until the end (a still closing card sends no frames)
    const end = doneAt ?? (Date.now() - t0)
    if (end > at[at.length - 1]) {
      await link(join(shots, `s${String(at.length - 1).padStart(6, '0')}.jpg`), join(shots, `s${String(at.length).padStart(6, '0')}.jpg`))
      at.push(end)
    }
    if (doneAt === null) log(`no data-play-done after ${MAX_VIDEO_S} s of video: keeping what was filmed`)
    const frames = layOut(at)
    for (let i = 0; i < frames.length; i++) await link(join(shots, `s${String(frames[i]).padStart(6, '0')}.jpg`), join(seq, frameName(i)))
    const distinct = new Set(frames).size
    log(`filmed ${at.length} drawings in ${Math.round((Date.now() - t0) / 1000)} s: ${frames.length} frames (${(frames.length / FPS).toFixed(1)} s of video, ${distinct} different)`)
    const card = await readCard(page)
    // (the frames are on disk: a page that won't close doesn't cost the video)
    await within(context.close(), CLOSE_MS, 'closing the page').catch(err => log(err?.message ?? err))
    // (the screencast comes at the page's 450 x 800, drawn at 1.6 times that and scaled down: made 720 x 1280)
    const out = await encode(['-framerate', String(FPS), '-i', join(seq, 'f%05d.jpg')], date, ['-vf', `scale=${OUT_W}:${OUT_H}:flags=lanczos`])
    await saveCard(card, date)
    await cutShort(out, date)
    return out
  } finally {
    await within(browser.close(), CLOSE_MS, 'closing the browser').catch(() => {})
    await rm(work, { recursive: true, force: true }).catch(() => {})
  }
}

/** Filmed live as the page plays (the way until Oct 31, 2026): the second try when frame by frame fails */
export async function recordLive() {
  const { date } = nyParts()
  const work = await mkdtemp(join(tmpdir(), 'rec-'))
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: GL_ARGS,
  })
  try {
    const context = await browser.newContext({
      viewport: { width: W, height: H }, isMobile: true, hasTouch: true,
      recordVideo: { dir: work, size: { width: W, height: H } }, colorScheme: 'dark',
    })
    const page = await context.newPage()
    const filmingSince = Date.now()             // the video starts with the page
    log('opening', URL_TO_RECORD)
    // The page must run the play mode with its stylesheets, and the replay must begin
    const opening = await openPage(page, URL_TO_RECORD)
    const playStarted = await page.waitForFunction(() => document.documentElement.dataset.playPhase === 'play', null, { timeout: START_MS, polling: 200 })
      .then(() => Date.now() - filmingSince, () => NaN)
    if (!Number.isFinite(playStarted)) {
      throw new Error(whyNotReady(START_MS, opening.steps, opening.seen.timeline, opening.seen.errors, "the replay didn't begin"))
    }
    await page.waitForFunction(() => document.documentElement.dataset.playDone === '1', null, { timeout: RECORD_MS, polling: 500 })
      .catch(() => log(`no data-play-done after ${RECORD_MS / 1000} s: keeping what was recorded`))
    await page.waitForTimeout(TAIL_MS)
    const video = page.video()
    const card = await readCard(page)
    await within(context.close(), 2 * CLOSE_MS, 'writing the live video')   // writes the video
    const trim = trimStart(playStarted)
    log(`the replay began ${Number.isFinite(playStarted) ? `${(playStarted / 1000).toFixed(1)} s` : 'at an unknown time'} in; cutting ${trim} s`)
    const webm = await video.path()
    // the start of loading cut; the page's 450 × 800 made 720 × 1280
    const out = await encode(['-ss', String(trim), '-i', webm], date, ['-vf', `scale=${OUT_W}:${OUT_H}:flags=lanczos`])
    await saveCard(card, date)
    await cutShort(out, date)
    return out
  } finally {
    await within(browser.close(), CLOSE_MS, 'closing the browser').catch(() => {})
    await rm(work, { recursive: true, force: true }).catch(() => {})
  }
}

async function prune() {
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000
  for (const f of await readdir(OUT_DIR).catch(() => [])) {
    if (!/^world-in-(60s-\d{4}-\d{2}-\d{2}\.(mp4|json)|15s-\d{4}-\d{2}-\d{2}\.mp4)$/.test(f)) continue
    const p = join(OUT_DIR, f)
    if ((await stat(p)).mtimeMs < cutoff) { await rm(p, { force: true }); log('removed old', f) }
  }
}

/** How the last morning went (its date, the file saved or null, each try): the note while waiting says it */
let lastMorning = null
/** Seconds from opening the page to its being ready, in the last frame-by-frame try (null until it was ready) */
let readyS = null
export const lastMorningRecord = () => lastMorning

/**
 * One morning's video: frame by frame up to `tries` times, `retryMs` apart, then once live; the status file says
 * each step. Resolves with the file saved, or null when every try failed. (`steps` are swapped in tests.)
 */
export async function recordMorning({ tries = TRIES, retryMs = RETRY_MS, once = recordOnce, live = recordLive, status = setStatus, sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now } = {}) {
  // each try, kept in the status file through the morning and in the note while waiting for the next (Nov 26, 2026)
  const kept = []
  const morning = { date: nyParts(new Date(now())).date, file: null, tries: kept }
  lastMorning = morning
  for (let i = 1; i <= tries; i++) {
    const began = now()
    await status('recording', `try ${i} of ${tries}, frame by frame`, { try: i, tries: kept })
    try {
      const out = await once()
      morning.file = String(out).split('/').pop()
      kept.push(tryRecord(i, began, now(), { file: morning.file, readyS: once === recordOnce ? readyS : undefined }))
      await status('saved', `saved on try ${i}`, { try: i, file: morning.file, tries: kept })
      return out
    } catch (err) {
      const why = firstLine(err)
      kept.push(tryRecord(i, began, now(), { why }))
      log(`failed (try ${i} of ${tries}):`, why, i < tries ? `; trying again in ${retryMs / 60_000} min` : '; trying once live')
      await status('failed', `try ${i} of ${tries}: ${why}`, { try: i, tries: kept })
      if (i < tries) await sleep(retryMs)
    }
  }
  const began = now()
  try {
    await status('recording', 'last try, filmed live', { tries: kept })
    const out = await live()
    morning.file = String(out).split('/').pop()
    kept.push(tryRecord(tries + 1, began, now(), { file: morning.file, live: true }))
    await status('saved', 'saved filmed live', { file: morning.file, tries: kept })
    return out
  } catch (err) {
    const why = firstLine(err)
    kept.push(tryRecord(tries + 1, began, now(), { why, live: true }))
    log('failed again, live:', why)
    await status('gave_up', `every try failed; the last: ${why}`, { tries: kept })
    return null
  }
}

async function main() {
  if (process.argv.includes('--now')) { await (process.argv.includes('--live') ? recordLive() : recordOnce()); return }
  log(`recording ${URL_TO_RECORD} every day at ${RECORD_AT} New York time, ${SLOW} times slower, at ${FPS} frames a second`)
  // started in the morning with no video yet (a deploy, a restart): today's now
  if (shouldCatchUp(new Date(), await readdir(OUT_DIR).catch(() => []))) {
    log("today's video is missing: recording it now")
    await recordMorning()
    await prune().catch(() => {})
  }
  for (;;) {
    const wait = msUntilNext()
    const minutes = Math.round(wait / 60_000)
    log(`next recording in ${minutes} min`)
    await setStatus('waiting', waitingNote(minutes, lastMorning), {
      next_at: new Date(Date.now() + wait).toISOString(), ...(lastMorning ? { last_morning: lastMorning } : {}),
    })
    await new Promise(r => setTimeout(r, wait))
    await recordMorning()
    await prune().catch(() => {})
    await new Promise(r => setTimeout(r, 120_000))   // never twice in one minute
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(err => { log('stopped:', err?.message ?? err); process.exit(1) })
