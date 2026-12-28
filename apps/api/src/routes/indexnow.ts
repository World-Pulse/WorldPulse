/**
 * GET /api/v1/public/indexnow (Dec 12, 2026; Devon, 4:25 PM: "Log the URL, time, and response so we can tell what was
 * accepted"): the coverage-gap reports sent to IndexNow, page by page, newest first, with IndexNow's answer and why
 * each went (lib/indexnow-reports.ts); each report page's state; and the story job's last pass (lib/indexnow.ts).
 * Public, like the IndexNow key itself: pages and answers only. Kept 1 minute.
 */
import type { FastifyPluginAsync } from 'fastify'
import { redis } from '../db/redis'
import { readReportLog } from '../lib/indexnow-reports'
import { readPagesLog } from '../lib/indexnow-pages'
import { LAST_KEY, PAUSE_KEY } from '../lib/indexnow'

export const registerIndexNowRoutes: FastifyPluginAsync = async (app) => {
  let kept: { at: number; data: Record<string, unknown> } | null = null
  app.get('/', {
    schema: {
      tags: ['public'],
      summary: 'What WorldPulse sent to IndexNow and what IndexNow answered (public, no auth required)',
      description: 'The coverage-gap reports sent to IndexNow (the search engines Bing, Yandex, Seznam, Naver and Yep share), '
        + 'page by page, newest first: when, IndexNow\'s answer (200 or 202: taken), why it went (new, changed, by hand) and the '
        + 'fingerprint of the figures it published then; each report page\'s state; and the story pages\' last pass. '
        + 'Since Dec 24, 2026 also the country pages and the Daily Briefing sent (sitePages: page by page, newest first) and their last pass.',
    },
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (_req, reply) => {
    reply.header('Access-Control-Allow-Origin', '*')
    if (!kept || Date.now() - kept.at > 60_000) {
      const [log, last, paused, site] = await Promise.all([readReportLog(100), redis.get(LAST_KEY), redis.get(PAUSE_KEY),
        readPagesLog(100).catch(() => ({ submissions: [], pass: null }))])
      let storyPass: unknown = null
      try { storyPass = last ? JSON.parse(last) : null } catch { /* none */ }
      kept = { at: Date.now(), data: { reports: log.submissions, pages: log.pages, storyPass, paused: Boolean(paused),
        sitePages: site.submissions, sitePagesPass: site.pass } }
    }
    return reply.send({ success: true, data: { ...kept.data, readAt: new Date(kept.at).toISOString() } })
  })
}
