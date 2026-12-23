'use client'

import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react'
import Link from 'next/link'
import type { Post, PollData } from '@worldpulse/types'
import { PollDisplay } from './PollDisplay'
import { RichMediaEmbed, extractFirstEmbedUrl } from '@/components/RichMediaEmbed'
import { ImageGallery } from '@/components/ImageGallery'
import { EmptyState } from '@/components/EmptyState'
import { useToast } from '@/components/Toast'
import { ReliabilityDots, scoreBand } from '@/components/signals/ReliabilityDots'
import { RiskScoreGauge } from '@/components/signals/RiskScoreGauge'
import { FlagModal } from '@/components/signals/FlagModal'
import { ReportModal } from '@/components/community/ReportModal'
import { VerificationBadge, computeVerificationStatus } from '@/components/signals/VerificationBadge'
import type { VerificationStatus } from '@/components/signals/VerificationBadge'
import type { CrossCheckStatus, AlertTier } from '@worldpulse/types'
import { AlertTierBadge } from '@/components/ui/AlertTierBadge'
import { BiasIndicator } from '@/components/signals/BiasIndicator'
import type { BiasLabel } from '@/components/signals/BiasIndicator'
import { ViralityBadge } from '@/components/signals/ViralityBadge'
import { StoryOutlets, storyOf } from './StoryOutlets'
import { loadFailure, LOAD_FAILURE_TEXT, type LoadFailure } from '@/lib/load-failure'
import type { StoryInfo } from './StoryOutlets'
import { Users, Cpu, Radio, Newspaper } from 'lucide-react'
import { displaySummary, isStateMedia, STATE_MEDIA_NOTE, outletSite } from '@/lib/signal-text'
import { freshDigest, lastDigestUpdate, updatedAgo } from './digest'
import { BriefingSignup } from '@/components/briefing/BriefingSignup'
import { isDigestOnlyPiece, isPulsePiece, plainPulse, PULSE_MACHINE_TAGS } from './pulse-text'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

/** Fire-and-forget interaction tracking for implicit learning */
function trackInteraction(type: string, item: { signalId?: string | null; id: string; event?: { category?: string; severity?: string; countryCode?: string } }) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('wp_access_token') : null
  if (!token) return
  fetch(`${API_URL}/api/v1/me/interactions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type,
      signal_id: item.signalId,
      post_id: item.id,
      category: item.event?.category,
      country_code: item.event?.countryCode,
      severity: item.event?.severity,
    }),
  }).catch(() => {}) // Fire-and-forget
}

// ─── INTERNAL FEED ITEM SHAPE ────────────────────────────────────────────────
interface FeedItem {
  id: string
  signalId?: string | null
  type: 'signal' | 'post' | 'ai_digest'
  severity?: string
  sourceBadge?: string
  author: { initials: string; name: string; handle: string; verified?: boolean; color: string; badge?: string }
  breaking?: boolean
  contested?: boolean
  event?: {
    category: string
    location: string
    title: string
    summary: string
    sources: string[]
    /** The outlet's website, for a signal without source badges */
    site?: string
    impact: number
    impactColor: string
    isLive?: boolean
  }
  content?: string
  tags?: string[]
  tagTypes?: string[]
  mediaUrls?: string[]
  mediaTypes?: string[]
  pollData?: PollData
  pollId?: string
  likes: number
  boosts: number
  replies: number
  hasLiked?: boolean
  hasBoosted?: boolean
  hasBookmarked?: boolean
  time: string
  // Raw 0-1 score for ReliabilityDots
  reliability: number | null
  // Tooltip metadata (signals only)
  sourceCount?: number
  lastUpdated?: string
  lastCorroboratedAt?: string | null
  crossCheckStatus?: CrossCheckStatus
  communityFlagCount?: number
  riskScore?: { score: number; level: string; label: string }
  verificationStatus?: VerificationStatus
  alertTier?: AlertTier
  sourceBias?: { label: BiasLabel; confidence: 'high' | 'medium' | 'low' }
  /** One story, all outlets (feed rows from ?group=story, plan 12c) */
  story?: StoryInfo
  /** The signal's status (verified, pending, …) */
  signalStatus?: string
  /** When an AI Digest item was published */
  createdAt?: string
}

// ─── DATA ADAPTERS ───────────────────────────────────────────────────────────
function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60_000)
  if (m < 1)  return 'now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

const CATEGORY_COLORS: Record<string, string> = {
  breaking: '#ff3b5c',
  conflict: '#ff3b5c',
  disaster: '#ff3b5c',
  high:     '#ff3b5c',
  critical: '#ff3b5c',
  climate:  '#00e676',
  science:  '#00d4ff',
  health:   '#00d4ff',
  economy:  '#f5a623',
  geopolitics: '#f5a623',
  elections: '#00d4ff',
  technology: '#a855f7',
  security: '#f97316',
  sports:   '#10b981',
  space:    '#6366f1',
}

const SOURCE_SLUG_TO_BADGE: Record<string, string> = {
  'ap-news': 'ap',
  'reuters': 'reuters',
  'bbc-world': 'bbc',
  'al-jazeera': 'al-jazeera',
  'guardian': 'guardian',
  'who': 'who',
  'usgs-quakes': 'usgs',
}

function crossCheckFromStatus(status: string): CrossCheckStatus {
  if (status === 'verified') return 'confirmed'
  if (status === 'disputed') return 'contested'
  return 'unconfirmed'
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function adaptSignal(sig: any): FeedItem {
  const impactColor = CATEGORY_COLORS[sig.severity] ?? CATEGORY_COLORS[sig.category] ?? '#f5a623'
  const impact      = Math.round((sig.reliabilityScore ?? 0.5) * 100)
  const sourceSlugs: string[] = (sig.sources ?? []).map((s: { slug?: string }) => SOURCE_SLUG_TO_BADGE[s.slug ?? ''] ?? s.slug ?? 'wp')
  const badgeSlugs  = sourceSlugs.slice(0, 4)
  const ageMs       = sig.createdAt ? Date.now() - new Date(sig.createdAt as string).getTime() : Infinity
  const flagCount   = (sig.communityFlagCount ?? 0) as number
  const story       = storyOf(sig)

  return {
    id:       sig.id,
    signalId: sig.id,
    type:     'signal',
    severity: sig.severity,
    sourceBadge: badgeSlugs[0],
    author: {
      initials: 'WP',
      name:     sig.locationName ? `WorldPulse · ${sig.locationName}` : 'WorldPulse Signal',
      handle:   '@worldpulse',
      verified: true,
      color:    'from-red-700 to-red-900',
    },
    breaking:  sig.isBreaking === true && ageMs < 30 * 60_000,
    contested: sig.status === 'disputed' || flagCount >= 3,
    event: {
      category: [sig.category?.toUpperCase(), sig.locationName ? sig.locationName.split(',').pop()?.trim() : null]
        .filter(Boolean).join(' · '),
      location: sig.locationName ? `📍 ${sig.locationName}` : '',
      title:    sig.title,
      summary:  displaySummary(sig.summary, sig.title),
      sources:  badgeSlugs,
      site:     badgeSlugs.length === 0 ? outletSite(sig.originalUrls) : '',
      impact,
      impactColor,
    },
    tags:              sig.tags ?? [],
    tagTypes:          (sig.tags ?? []).map(() => sig.category ?? 'breaking'),
    likes:             sig.viewCount  ?? 0,
    boosts:            sig.shareCount ?? 0,
    replies:           sig.postCount  ?? 0,
    // A story with several reports sits in the feed at its newest one
    time:              story && story.size > 1 && story.updatedAt ? timeAgo(story.updatedAt)
                         : sig.createdAt ? timeAgo(sig.createdAt) : '?',
    reliability:       sig.reliabilityScore ?? null,
    sourceCount:           sig.sourceCount,
    lastUpdated:           sig.lastUpdated ?? undefined,
    lastCorroboratedAt:    sig.lastCorroboratedAt ?? null,
    crossCheckStatus:  sig.status ? crossCheckFromStatus(sig.status) : undefined,
    communityFlagCount: flagCount,
    riskScore:          sig.riskScore ?? undefined,
    verificationStatus: computeVerificationStatus(sig.status, sig.reliabilityScore),
    alertTier:          sig.alertTier ?? undefined,
    story,
    signalStatus:       sig.status ?? undefined,
  }
}

/** The account that posts each signal to the feed ("WorldPulse AI Digest" in the database) */
const SIGNAL_POSTER = 'worldpulse_ai'

function adaptPost(post: Post): FeedItem {
  const initial = (post.author.displayName || post.author.handle).charAt(0).toUpperCase()
  // Its posts are outlets' reports, not an AI's digest: the card said "WorldPulse
  // AI Digest" on every story in the feed (Oct 11, 2026)
  const automated = post.author.handle === SIGNAL_POSTER && !!post.signal
  const base: FeedItem = {
    id:       post.id,
    signalId: post.signalId ?? null,
    type:     post.postType === 'signal' ? 'signal' : 'post',
    author: {
      initials: initial,
      name:     automated
        ? (post.signal?.locationName ? `WorldPulse · ${post.signal.locationName}` : 'WorldPulse Signal')
        : post.author.displayName,
      handle:   '@' + post.author.handle,
      verified: post.author.verified,
      color:    'from-violet-600 to-purple-900',
    },
    content:  post.content,
    tags:     post.tags ?? [],
    mediaUrls: post.mediaUrls ?? [],
    mediaTypes: post.mediaTypes ?? [],
    pollData: post.pollData ?? undefined,
    pollId:   post.id,
    likes:    post.likeCount  ?? 0,
    boosts:   post.boostCount ?? 0,
    replies:  post.replyCount ?? 0,
    hasLiked:     post.hasLiked ?? false,
    hasBoosted:   post.hasBoosted ?? false,
    hasBookmarked: post.hasBookmarked ?? false,
    time:     timeAgo(post.createdAt),
    reliability: post.reliabilityScore ?? null,
  }

  if (post.signal) {
    const s = post.signal
    const impactColor = CATEGORY_COLORS[s.severity] ?? '#f5a623'
    // Automated signal posts from ?group=story carry their story (plan 12c)
    const story = storyOf(post)
    if (story) {
      base.story = story
      if (story.size > 1 && story.updatedAt) base.time = timeAgo(story.updatedAt)
    }
    base.signalStatus = s.status
    base.severity = s.severity
    base.breaking = s.severity === 'critical'
    base.event = {
      category: s.category?.toUpperCase() ?? 'SIGNAL',
      location: s.locationName ? `📍 ${s.locationName}` : '',
      title:    s.title,
      summary:  displaySummary(s.summary, s.title),
      sources:  [],
      impact:   Math.round((s.reliabilityScore ?? 0.5) * 100),
      impactColor,
    }
  }

  return base
}

/** Adapt a PULSE editorial item (from /api/v1/pulse/feed) */
function adaptPulseItem(item: any): FeedItem {
  const contentTypeLabels: Record<string, string> = {
    flash_brief:    'FLASH BRIEF',
    analysis:       'ANALYSIS',
    daily_briefing: 'DAILY BRIEFING',
    social_thread:  'SOCIAL THREAD',
    weekly_report:  'WEEKLY REPORT',
    syndicated:     'SYNDICATED',
  }

  const badge = contentTypeLabels[item.pulseContentType] ?? 'PULSE'

  // Strip emoji/bracket header prefix and trailing signature from display content
  let cleanContent = (item.content ?? '')
    .replace(/^[\u{1F4CB}\u{1F4CA}\u{26A1}\u{1F4DD}\u{1F50D}\u{1F504}\u{1F319}\u{1F4F0}]\s*[^\n]*\n*/u, '')
    .replace(/^\[(?:FLASH BRIEF|DAILY BRIEFING|ANALYSIS|MID-DAY UPDATE|EVENING WRAP|FACT CHECK)\][^\n]*\n*/i, '')
    .replace(/\n*\u2014\s*PULSE[^\n]*$/m, '')
    .replace(/\n*— PULSE[^\n]*$/m, '')
    // Strip **RECOMMENDATIONS:** section (developer notes, not for users)
    .replace(/\n*\*\*RECOMMENDATIONS:?\*\*[\s\S]*$/i, '')
    .trim()

  // Deduplicate repeated lines (LLM echoes the headline separated by blank lines)
  // Track all non-empty lines we've seen — skip any repeat
  const seen = new Set<string>()
  const deduped: string[] = []
  for (const line of cleanContent.split('\n')) {
    const key = line.trim().toLowerCase()
    if (key === '') {
      // Keep blank lines only if the previous output line wasn't also blank
      if (deduped.length > 0 && deduped[deduped.length - 1].trim() === '') continue
      deduped.push(line)
    } else if (!seen.has(key)) {
      seen.add(key)
      deduped.push(line)
    }
  }
  cleanContent = deduped.join('\n').trim()

  return {
    id:       item.id,
    signalId: item.signalId ?? null,
    type:     'ai_digest',
    author: {
      initials: 'P',
      name:     item.author?.displayName ?? 'PULSE',
      handle:   '@' + (item.author?.handle ?? 'pulse'),
      verified: item.author?.verified ?? true,
      color:    'from-cyan-600 to-blue-900',
      // (no author badge: the kind of piece shows once, as the source badge)
    },
    content:  cleanContent,
    tags:     item.tags ?? [],
    mediaUrls: item.mediaUrls ?? [],
    mediaTypes: item.mediaTypes ?? [],
    likes:    item.likeCount  ?? 0,
    boosts:   item.boostCount ?? 0,
    replies:  item.replyCount ?? 0,
    hasLiked:     item.hasLiked ?? false,
    hasBoosted:   false,
    hasBookmarked: item.hasBookmarked ?? false,
    time:     timeAgo(item.createdAt),
    createdAt: item.createdAt,
    reliability: item.reliabilityScore ?? null,
    sourceBadge: badge,
  }
}

// ─── STYLING HELPERS ─────────────────────────────────────────────────────────
const SEVERITY_BORDER: Record<string, string> = {
  critical: 'border-l-[3px] border-l-wp-red',
  high:     'border-l-[3px] border-l-wp-amber',
  medium:   'border-l-[3px] border-l-wp-cyan',
}

const SOURCE_BADGES: Record<string, string> = {
  ap:          'bg-red-700 text-white',
  reuters:     'bg-orange-500 text-black',
  bbc:         'bg-red-800 text-white',
  'al-jazeera': 'bg-[rgba(0,212,255,0.15)] text-wp-cyan border border-[rgba(0,212,255,0.3)]',
  guardian:    'bg-[rgba(0,230,118,0.15)] text-wp-green border border-[rgba(0,230,118,0.3)]',
  who:         'bg-[rgba(0,212,255,0.1)] text-wp-cyan border border-[rgba(0,212,255,0.3)]',
  usgs:        'bg-[rgba(245,166,35,0.15)] text-wp-amber border border-[rgba(245,166,35,0.3)]',
  wp:          'bg-[rgba(245,166,35,0.1)] text-wp-amber border border-[rgba(245,166,35,0.3)]',
}

const SOURCE_LABELS: Record<string, string> = {
  ap: 'AP', reuters: 'REUTERS', bbc: 'BBC',
  'al-jazeera': 'AL JAZEERA', guardian: 'GUARDIAN',
  who: 'WHO', usgs: 'USGS', wp: 'WorldPulse',
}

/** An AI Bureau piece in the feed: its first two sentences, the whole of it on "Read more" (lib: ./pulse-text) */
function PulseBody({ raw }: { raw: string }) {
  const [open, setOpen] = useState(false)
  const piece = useMemo(() => plainPulse(raw), [raw])
  if (!piece.full) return null
  return (
    <div className="mb-[10px]">
      <div className="text-[14px] text-wp-text leading-[1.6] whitespace-pre-line">{open ? piece.full : piece.preview}</div>
      {piece.more && (
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          className="mt-1 text-[13px] text-wp-cyan hover:underline"
        >
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  )
}

function formatCount(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M`
    : n >= 1000 ? `${(n / 1000).toFixed(1)}K`
    : String(n)
}


function TagPills({ tags, types }: { tags: string[]; types?: string[] }) {
  return (
    <div className="flex gap-[6px] flex-wrap mb-[10px]">
      {tags.map((tag, i) => (
        <span key={tag} className={`tag-pill tag-${types?.[i] ?? 'breaking'}`}>{tag}</span>
      ))}
    </div>
  )
}

function ActionBar({ item }: { item: FeedItem }) {
  const [liked,         setLiked]         = useState(item.hasLiked ?? false)
  const [boosted,       setBoosted]       = useState(item.hasBoosted ?? false)
  const [bookmarked,    setBookmarked]    = useState(item.hasBookmarked ?? false)
  const [flagModalOpen, setFlagModalOpen] = useState(false)
  // a post (not a news report) can be reported (plan C6)
  const [reportOpen,    setReportOpen]    = useState(false)
  const [likes,  setLikes]  = useState(item.likes)
  const [boosts, setBoosts] = useState(item.boosts)
  const { toast } = useToast()

  const toggleLike = async () => {
    // Signal-only items (no post backing) can't be liked via the posts API
    if (item.type === 'signal' && !item.signalId) return
    const token = typeof window !== 'undefined' ? localStorage.getItem('wp_access_token') : null
    if (!token) { toast('Sign in to like posts', 'info'); return }

    const next = !liked
    setLiked(next)
    setLikes(n => next ? n + 1 : Math.max(0, n - 1))
    if (next) trackInteraction('click', item)
    try {
      const res = await fetch(`${API_URL}/api/v1/posts/${item.id}/like`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
    } catch {
      // Revert on failure
      setLiked(!next)
      setLikes(n => next ? Math.max(0, n - 1) : n + 1)
    }
  }

  const toggleBoost = () => {
    const next = !boosted
    setBoosted(next)
    setBoosts(n => next ? n + 1 : Math.max(0, n - 1))
    if (next) toast('Signal boosted — reaching more people', 'success')
  }

  const toggleBookmark = async () => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('wp_access_token') : null
    if (!token) { toast('Sign in to bookmark posts', 'info'); return }

    const next = !bookmarked
    setBookmarked(next)
    if (next) trackInteraction('bookmark', item)
    try {
      const res = await fetch(`${API_URL}/api/v1/posts/${item.id}/bookmark`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      toast(next ? 'Signal bookmarked — saved to your collection' : 'Bookmark removed', next ? 'success' : 'info')
    } catch {
      setBookmarked(!next)
    }
  }

  return (
    <div className="flex items-center gap-0 mt-2" role="group" aria-label="Post actions">
      <button
        className="flex items-center gap-[5px] px-2 sm:px-3 py-[6px] rounded-full text-[12px] text-wp-text3 hover:text-wp-amber hover:bg-[rgba(245,166,35,0.1)] transition-all"
        aria-label={item.replies > 0 ? `Reply — ${formatCount(item.replies)} replies` : 'Reply'}
      >
        {/* (a count shows once there is something to count: sixty zeros on the home page read as an empty room; Devon, Nov 12, 2026) */}
        <span aria-hidden="true">💬</span>{item.replies > 0 && <> {formatCount(item.replies)}</>}
      </button>
      <button
        onClick={toggleBoost}
        aria-label={boosts > 0 ? `Boost — ${formatCount(boosts)} boosts` : 'Boost'}
        aria-pressed={boosted}
        className={`flex items-center gap-[5px] px-2 sm:px-3 py-[6px] rounded-full text-[12px] transition-all
          ${boosted ? 'text-wp-green' : 'text-wp-text3 hover:text-wp-green hover:bg-[rgba(0,230,118,0.1)]'}`}
      >
        <span aria-hidden="true">🔁</span>{boosts > 0 && <> {formatCount(boosts)}</>}
      </button>
      <button
        onClick={toggleLike}
        aria-label={likes > 0 ? (liked ? `Unlike — ${formatCount(likes)} likes` : `Like — ${formatCount(likes)} likes`) : (liked ? 'Unlike' : 'Like')}
        aria-pressed={liked}
        className={`flex items-center gap-[5px] px-2 sm:px-3 py-[6px] rounded-full text-[12px] transition-all
          ${liked ? 'text-wp-red' : 'text-wp-text3 hover:text-wp-red hover:bg-[rgba(255,59,92,0.1)]'}`}
      >
        <span aria-hidden="true">❤️</span>{likes > 0 && <> {formatCount(likes)}</>}
      </button>
      <button
        onClick={toggleBookmark}
        aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark signal'}
        aria-pressed={bookmarked}
        className={`flex items-center gap-[5px] px-2 sm:px-3 py-[6px] rounded-full text-[12px] transition-all
          ${bookmarked ? 'text-wp-amber' : 'text-wp-text3 hover:text-wp-amber hover:bg-[rgba(245,166,35,0.1)]'}`}
      >
        <span aria-hidden="true">{bookmarked ? '🔖' : '🔖'}</span>
      </button>
      <button
        onClick={async () => {
          const base = typeof window !== 'undefined' ? window.location.origin : 'https://world-pulse.io'
          const url  = item.type === 'signal' && item.signalId ? `${base}/signals/${item.signalId}` : `${base}/posts/${item.id}`
          const title = item.event?.title ?? item.content?.slice(0, 80) ?? 'WorldPulse Signal'
          if (typeof navigator !== 'undefined' && navigator.share) {
            try { await navigator.share({ title, url }) } catch { /* cancelled */ }
          } else {
            try {
              await navigator.clipboard.writeText(url)
              toast('Link copied to clipboard', 'success')
            } catch {
              // Clipboard API unavailable (non-HTTPS or permission denied) — use prompt fallback
              window.prompt('Copy this link:', url)
            }
          }
        }}
        className="flex items-center gap-[5px] px-2 sm:px-3 py-[6px] rounded-full text-[12px] text-wp-text3 hover:text-wp-amber hover:bg-[rgba(245,166,35,0.1)] transition-all"
        aria-label="Share post"
      >
        <span aria-hidden="true">📤</span>
      </button>
      {item.type === 'signal' && (
        <button
          onClick={() => setFlagModalOpen(true)}
          className="flex items-center gap-[5px] px-2 sm:px-3 py-[6px] rounded-full text-[12px] text-wp-text3 hover:text-wp-red hover:bg-[rgba(255,59,92,0.08)] transition-all"
          aria-label="Flag signal"
          title="Flag this signal"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>
          </svg>
        </button>
      )}
      {item.type !== 'signal' && (
        <button
          onClick={() => setReportOpen(true)}
          className="flex items-center gap-[5px] px-2 sm:px-3 py-[6px] rounded-full text-[12px] text-wp-text3 hover:text-wp-red hover:bg-[rgba(255,59,92,0.08)] transition-all"
          aria-label="Report post"
          title="Report this post"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>
          </svg>
        </button>
      )}
      {item.reliability != null && (
        <div className="ml-auto">
          <ReliabilityDots
            score={item.reliability}
            label
            // (the word would push the row past a phone's width)
            labelClassName="hidden sm:inline"
            sourceCount={item.sourceCount}
            crossCheckStatus={item.crossCheckStatus}
            communityFlagCount={item.communityFlagCount}
          />
        </div>
      )}
      {flagModalOpen && (
        <FlagModal signalId={item.id} onClose={() => setFlagModalOpen(false)} />
      )}
      {reportOpen && <ReportModal type="post" id={item.id} onClose={() => setReportOpen(false)} />}
    </div>
  )
}

function FeedSkeleton() {
  return (
    <div>
      {[1, 2, 3, 4, 5].map(i => (
        <div key={i} className="flex gap-3 px-5 py-4 border-b border-[rgba(255,255,255,0.05)]">
          {/* Avatar */}
          <div className="w-[42px] h-[42px] rounded-full shimmer flex-shrink-0" />
          <div className="flex-1 space-y-2 min-w-0">
            {/* Name + handle row */}
            <div className="flex items-center gap-2">
              <div className="h-[13px] w-28 rounded shimmer" />
              <div className="h-[10px] w-16 rounded shimmer" />
              <div className="h-[10px] w-10 rounded shimmer ml-auto" />
            </div>
            {/* Signal card */}
            <div className="rounded-[10px] shimmer h-[90px]" />
            {/* Tags */}
            <div className="flex gap-2">
              <div className="h-[18px] w-16 rounded-full shimmer" />
              <div className="h-[18px] w-20 rounded-full shimmer" />
              <div className="h-[18px] w-14 rounded-full shimmer" />
            </div>
            {/* Action bar */}
            <div className="flex gap-2 mt-1">
              <div className="h-[28px] w-14 rounded-full shimmer" />
              <div className="h-[28px] w-14 rounded-full shimmer" />
              <div className="h-[28px] w-14 rounded-full shimmer" />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function FeedEmptyState({ tab }: { tab: string }) {
  if (tab === 'following') {
    return (
      <EmptyState
        icon={<Users className="w-10 h-10 text-wp-text3" />}
        headline="Your following feed is empty"
        message="Follow people and sources to see their signals and posts here."
        cta={{ label: 'Explore people to follow', href: '/explore' }}
      />
    )
  }
  if (tab === 'for_you') {
    return (
      <EmptyState
        icon={<Radio className="w-10 h-10 text-wp-amber" />}
        headline="Your personalized feed is building"
        message="Interact with signals — click, expand, and bookmark — and we'll learn what matters to you. After 50 interactions, your For You feed activates."
      />
    )
  }
  if (tab === 'digest') {
    return (
      <EmptyState
        icon={<Cpu className="w-10 h-10 text-wp-cyan" />}
        headline="No new briefings yet"
        message="The AI Bureau writes flash briefs on breaking stories, a morning briefing and analyses through the day. They appear here as they're published."
      />
    )
  }
  return (
    <EmptyState
      icon={<Radio className="w-10 h-10 text-wp-text3" />}
      headline="No signals yet"
      message="The scraper is collecting and verifying intelligence signals. Check back shortly."
      cta={{ label: 'Refresh feed', href: '/' }}
    />
  )
}

/** The feed didn't load: say so, rather than "No signals yet" (plan D2) */
function FeedFailedState({ kind, onRetry }: { kind: LoadFailure; onRetry: () => void }) {
  const text = LOAD_FAILURE_TEXT[kind]
  return (
    <div role="alert">
      <EmptyState
        icon={<Radio className="w-10 h-10 text-wp-amber" />}
        headline={text.headline}
        message={text.message}
        cta={{ label: 'Try again', onClick: onRetry }}
      />
    </div>
  )
}

// ─── MAIN COMPONENT ──────────────────────────────────────────────────────────
/** signupAfter: show the email briefing sign-up after this many cards (the home page; hidden until email can be sent) */
/**
 * One page of a feed as the API answers it ({ items, cursor, hasMore }), made into cards: what the list shows. Shared by
 * the list's own fetch and a first page fetched on the server (Dec 14, 2026: the topic pages, /c/<topic>, were built
 * only in the browser, so AI crawlers got their heading and no reports)
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function feedPage(data: any, tab: string): { items: FeedItem[]; cursor: string | null; hasMore: boolean } {
  // feed/signals returns { items, cursor, hasMore }
  // feed/following returns { items, cursor, hasMore }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawItems: any[] = Array.isArray(data?.items) ? data.items : []
  let mapped: FeedItem[] = rawItems.map(item => {
    // PULSE feed returns pre-formatted items with type: 'ai_digest'
    if (item.type === 'ai_digest') {
      return adaptPulseItem(item)
    }
    // Signals have 'status' field; posts have 'postType'
    if ('status' in item && !('postType' in item)) {
      return adaptSignal(item)
    }
    return adaptPost(item as Post)
  })

  // Analyses and fact-checks are read on the AI Digest tab; the other tabs keep to the day's stories
  if (tab !== 'digest' && tab !== 'following') {
    mapped = mapped.filter(item => !isDigestOnlyPiece(item.author.handle, item.content, item.tags))
  }

  let more: boolean = data?.hasMore ?? false
  // The AI Digest without months-old briefings, and no paging on into them (P5)
  if (tab === 'digest') {
    const { fresh, droppedOld } = freshDigest(mapped)
    mapped = fresh
    if (droppedOld) more = false
  }
  return { items: mapped, cursor: data?.cursor ?? null, hasMore: more }
}

export function FeedList({ tab, category, signupAfter, initialPage = null }: {
  tab: string
  category: string
  signupAfter?: number
  /** The first page as the API answered it, fetched on the server, so the reports are in the page itself */
  initialPage?: unknown
}) {
  const [first] = useState(() => (initialPage ? feedPage(initialPage, tab) : null))
  const [items, setItems]     = useState<FeedItem[]>(first?.items ?? [])
  const [loading, setLoading] = useState(first === null)
  const [cursor, setCursor]   = useState<string | null>(first?.cursor ?? null)
  const [hasMore, setHasMore] = useState(first?.hasMore ?? false)
  // The server's first page is the one a visitor who isn't signed in gets: kept, and not asked for again
  const fromServer = useRef(first !== null)
  const [loadingMore, setLoadingMore] = useState(false)
  // The first page didn't load (the API down or busy): shown instead of the empty state (D2)
  const [failed, setFailed] = useState<LoadFailure | null>(null)
  const { toast } = useToast()

  const fetchFeed = useCallback(async (nextCursor?: string) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('wp_access_token') : null

    const params = new URLSearchParams()
    if (category && category !== 'all') params.set('category', category)
    if (nextCursor) params.set('cursor', nextCursor)
    // One card per story: the API folds reports of the same story into one row (plan 12c)
    if (tab !== 'following' && tab !== 'digest' && tab !== 'for_you') params.set('group', 'story')

    let url: string
    if (tab === 'following') {
      url = `${API_URL}/api/v1/feed/following?${params}`
    } else if (tab === 'global') {
      url = `${API_URL}/api/v1/feed/global?${params}`
    } else if (tab === 'digest') {
      url = `${API_URL}/api/v1/pulse/feed?${params}`
    } else if (tab === 'for_you') {
      url = `${API_URL}/api/v1/me/for-you?${params}`
    } else {
      url = `${API_URL}/api/v1/feed/signals?${params}`
    }

    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`

    try {
      const res = await fetch(url, { headers })
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
      const data = await res.json()
      const { items: mapped, cursor: next, hasMore: more } = feedPage(data, tab)

      if (nextCursor) {
        setItems(prev => [...prev, ...mapped])
      } else {
        setItems(mapped)
      }
      setCursor(next)
      setHasMore(more)
      if (!nextCursor) setFailed(null)
    } catch (err) {
      console.error('[FeedList] fetch failed:', err)
      if (!nextCursor) {
        // said in place of the list (a toast vanished, and "No signals yet" stayed)
        setFailed(loadFailure((err as { status?: number }).status))
      } else {
        toast('Could not load more — try again', 'error')
      }
    }
  }, [tab, category, toast])

  useEffect(() => {
    if (fromServer.current) {
      fromServer.current = false
      // a signed-in reader's feed marks what they liked and saved: asked for again with their key
      if (!localStorage.getItem('wp_access_token')) return
    }
    setLoading(true)
    setItems([])
    setCursor(null)
    fetchFeed().finally(() => setLoading(false))
  }, [fetchFeed])

  async function loadMore() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    await fetchFeed(cursor)
    setLoadingMore(false)
  }

  if (loading) return <FeedSkeleton />
  if (items.length === 0 && failed) {
    return <FeedFailedState kind={failed} onRetry={() => { setLoading(true); fetchFeed().finally(() => setLoading(false)) }} />
  }
  if (items.length === 0) return <FeedEmptyState tab={tab} />
  const digestUpdated = tab === 'digest' ? lastDigestUpdate(items) : null

  return (
    <div>
      {digestUpdated && (
        <p className="flex items-center gap-2 px-5 py-2 border-b border-[rgba(255,255,255,0.05)] font-mono text-[11px] text-wp-text3">
          <Cpu className="w-3.5 h-3.5 text-wp-cyan flex-shrink-0" aria-hidden="true" />
          <span>
            AI Bureau · last update{' '}
            <time dateTime={digestUpdated} title={new Date(digestUpdated).toLocaleString()}>{updatedAgo(digestUpdated)}</time>
          </span>
        </p>
      )}
      {items.map((item, index) => {
        const href = item.type === 'signal' && item.signalId ? `/signals/${item.signalId}` : `/posts/${item.id}`
        return (
        <Fragment key={item.id}>
        <Link
          href={href}
          className="block"
          onClick={(e) => {
            // Prevent card navigation when user clicks action buttons or interactive controls
            if ((e.target as HTMLElement).closest('button, input, [data-no-nav]')) {
              e.preventDefault()
            } else {
              trackInteraction('click', item)
            }
          }}
        >
        <article
          role="article"
          aria-label={
            item.event
              ? item.event.title
              : item.content
                ? item.content.slice(0, 80)
                : `Post by ${item.author.name}`
          }
          className={`flex gap-3 px-5 py-4 border-b border-[rgba(255,255,255,0.05)] hover:bg-[rgba(255,255,255,0.015)] transition-colors animate-fade-in
            ${item.type === 'signal' ? SEVERITY_BORDER[item.severity ?? ''] ?? '' : ''}`}
        >
          {/* Avatar */}
          <div className={`w-[42px] h-[42px] rounded-full bg-gradient-to-br ${item.author.color} flex items-center justify-center font-bold text-[14px] text-white flex-shrink-0`}>
            {item.author.initials}
          </div>

          {/* Body */}
          <div className="flex-1 min-w-0">
            {/* Header */}
            <div className="flex items-center gap-[6px] mb-1 flex-wrap">
              <span className="font-semibold text-[14px] text-wp-text">{item.author.name}</span>
              {item.author.verified && <span className="text-wp-cyan text-[13px]">✓</span>}
              {item.sourceBadge && (
                <span className={`source-badge ${SOURCE_BADGES[item.sourceBadge] ?? ''}`}>
                  {SOURCE_LABELS[item.sourceBadge] ?? item.sourceBadge.toUpperCase()}
                </span>
              )}
              {item.author.badge && (
                <span className="source-badge badge-community">{item.author.badge}</span>
              )}
              {item.type === 'ai_digest' && (
                <span className="source-badge badge-ai">AI SYNTHESIS</span>
              )}
              {/* The AI Bureau's pieces in the main feed say so once, here (their byline line is no longer in the text) */}
              {item.type !== 'ai_digest' && isPulsePiece(item.author.handle, item.type, item.content) && (
                <span className="source-badge badge-ai" title="Written by WorldPulse's AI from the reports it cites">AI SUMMARY</span>
              )}
              {item.breaking && (
                <span className="source-badge bg-wp-red text-white animate-flash-tag">⚡ BREAKING</span>
              )}
              {item.alertTier && item.alertTier !== 'ROUTINE' && (
                <AlertTierBadge tier={item.alertTier} size="sm" />
              )}
              {item.contested && (
                <span className="source-badge bg-[rgba(245,166,35,0.15)] text-wp-amber border border-[rgba(245,166,35,0.4)]">⚠ CONTESTED</span>
              )}
              {/* NEW flash for signals under 5 minutes old */}
              {item.time === 'now' || item.time.endsWith('m') && parseInt(item.time) <= 5 ? (
                <span className="source-badge bg-[rgba(0,230,118,0.15)] text-wp-green border border-[rgba(0,230,118,0.3)] text-[9px] animate-flash-tag">NEW</span>
              ) : null}
              <span className="ml-auto font-mono text-[12px] text-wp-text3 flex-shrink-0" suppressHydrationWarning>{item.time === 'now' ? 'just now' : `${item.time} ago`}</span>
            </div>

            {/* Event card for signals */}
            {item.event && (
              <div className="bg-wp-s2 border border-[rgba(255,255,255,0.07)] rounded-[10px] p-3 mb-[10px] relative overflow-hidden">
                <div className="absolute top-0 left-0 right-0 h-[2px]"
                  style={{ background: `linear-gradient(to right, ${item.event.impactColor}, transparent)` }} />
                <div className="flex items-center gap-2 mb-[6px] flex-wrap">
                  <span className="font-mono text-[9px] tracking-[2px] text-wp-text3 uppercase">{item.event.category}</span>
                  {item.event.location && (
                    <span className="font-mono text-[10px] text-wp-text2">{item.event.location}</span>
                  )}
                  {isStateMedia(item.tags) && (
                    <span title={STATE_MEDIA_NOTE}
                      className="font-mono text-[9px] tracking-[1px] uppercase px-1.5 py-[1px] rounded border border-wp-amber/40 text-wp-amber">
                      State media
                    </span>
                  )}
                  {/* A story card's own badge says whether it's verified; keep DISPUTED visible */}
                  {item.verificationStatus && item.verificationStatus !== 'unverified'
                    && (!item.story || item.verificationStatus === 'disputed') && (
                    <VerificationBadge status={item.verificationStatus} size="sm" />
                  )}
                  {item.event.isLive && (
                    <span className="ml-auto tag-pill tag-technology text-[8px]">LIVE RESULTS</span>
                  )}
                </div>
                <div className="font-semibold text-[14px] text-wp-text mb-1 leading-[1.4]">{item.event.title}</div>
                {item.event.summary && item.event.summary.trim().toLowerCase() !== item.event.title.trim().toLowerCase() && (
                  <div className="text-[12px] text-wp-text2 leading-[1.5] mb-2">{item.event.summary}</div>
                )}
                {/* One story, all outlets: badge + the outlets that reported it (plan 12c) */}
                {item.story && (
                  <StoryOutlets
                    story={item.story}
                    status={item.signalStatus}
                    extra={(item.sourceCount ?? 0) >= 3 ? (
                      <ViralityBadge
                        sourceCount={item.sourceCount ?? 0}
                        lastCorroboratedAt={item.lastCorroboratedAt}
                        lastUpdated={item.lastUpdated}
                        size="sm"
                        showCount
                      />
                    ) : null}
                  />
                )}
                {/* Source badges, or the outlet's website, + source count (rows without story details) */}
                {!item.story && (item.event.sources.length > 0 || item.event.site || (item.sourceCount ?? 0) > 0) && (
                  <div className="flex items-center gap-1 flex-wrap mb-2">
                    {item.event.sources.map(s => (
                      <span key={s} className={`source-badge ${SOURCE_BADGES[s] ?? SOURCE_BADGES.wp}`}>
                        {SOURCE_LABELS[s] ?? s.toUpperCase()}
                      </span>
                    ))}
                    {item.event.site && (
                      <span className="font-mono text-[10px] text-wp-text3">via {item.event.site}</span>
                    )}
                    {/* Virality badge — shows spreading velocity + corroboration depth */}
                    {(item.sourceCount ?? 0) >= 3 && (
                      <ViralityBadge
                        sourceCount={item.sourceCount ?? 0}
                        lastCorroboratedAt={item.lastCorroboratedAt}
                        lastUpdated={item.lastUpdated}
                        size="sm"
                        showCount
                      />
                    )}
                  </div>
                )}
                {/* The bar took the story's severity colour, so a well-sourced report of something critical read as
                    "red: unreliable"; it now takes the colour of its own score, and says what the score is */}
                <div
                  className="flex items-center gap-2 pt-2 border-t border-[rgba(255,255,255,0.05)]"
                  title={`Reliability ${item.event.impact}% (${scoreBand(item.event.impact / 100).label.toLowerCase()}): how well sourced this report is, from the outlet's rating and how many independent outlets reported it. It does not say how serious the event is.`}
                >
                  <span className="font-mono text-[9px] text-wp-text3">SOURCE RELIABILITY</span>
                  <div className="flex-1 h-1 bg-wp-s3 rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all duration-1000"
                      style={{ width: `${item.event.impact}%`, background: scoreBand(item.event.impact / 100).color }} />
                  </div>
                  <span className="font-mono text-[9px] text-wp-text3">{item.event.impact}%</span>
                  {item.riskScore && (
                    <RiskScoreGauge
                      score={item.riskScore.score}
                      level={item.riskScore.level}
                      label={item.riskScore.label}
                      size="sm"
                    />
                  )}
                </div>
              </div>
            )}

            {/* Post content — skip if it duplicates the signal title/summary */}
            {item.content && (() => {
              // The AI Bureau's pieces: two plain sentences, the rest behind "Read more" (Devon, Nov 12, 2026)
              if (isPulsePiece(item.author.handle, item.type, item.content)) return <PulseBody raw={item.content} />
              const text = item.content.replace(/\*\*(.*?)\*\*/g, '$1').trim()
              // If there's an event card, suppress content that repeats the title or summary
              if (item.event?.title) {
                const t = item.event.title.trim().toLowerCase()
                const s = (item.event.summary ?? '').trim().toLowerCase()
                const c = text.toLowerCase()
                // Exact match or substring overlap
                if (c === t || c === s || t.includes(c) || c.includes(t)) return null
                // Also suppress if content matches summary (which is already displayed in the card)
                if (s && (s.includes(c) || c.includes(s))) return null
                // Similarity check: if >80% of words overlap, treat as duplicate
                const cWords = new Set(c.split(/\s+/).filter(w => w.length > 3))
                const tWords = new Set(t.split(/\s+/).filter(w => w.length > 3))
                if (cWords.size > 0 && tWords.size > 0) {
                  const overlap = [...cWords].filter(w => tWords.has(w)).length
                  if (overlap / Math.min(cWords.size, tWords.size) > 0.8) return null
                }
              }
              const embedUrl = extractFirstEmbedUrl(text)
              return (
                <>
                  <div className="text-[14px] text-wp-text leading-[1.6] mb-[10px] whitespace-pre-line">
                    {text}
                  </div>
                  {embedUrl && (
                    <div className="mb-[10px]">
                      <RichMediaEmbed url={embedUrl} />
                    </div>
                  )}
                  {item.mediaUrls && item.mediaUrls.length > 0 && (
                    <div className="mb-[10px]">
                      <ImageGallery urls={item.mediaUrls} types={item.mediaTypes} />
                    </div>
                  )}
                </>
              )
            })()}

            {/* Poll */}
            {item.pollData && (
              <PollDisplay poll={item.pollData} pollId={item.pollId} />
            )}

            {/* Tags */}
            {(() => {
              // (an AI Bureau piece's own filing labels, "pulse" and "flash-brief", say nothing to a reader)
              const tags = isPulsePiece(item.author.handle, item.type, item.content) ? (item.tags ?? []).filter(t => !PULSE_MACHINE_TAGS.has(String(t).toLowerCase())) : (item.tags ?? [])
              return tags.length > 0 ? <TagPills tags={tags} types={item.tagTypes} /> : null
            })()}

            {/* Actions */}
            <ActionBar item={item} />
          </div>
        </article>
        </Link>
        {signupAfter !== undefined && index === signupAfter - 1 && (
          <BriefingSignup source="/home" compact className="mx-4 my-3" />
        )}
        </Fragment>
        )
      })}

      {/* Load more */}
      {hasMore && (
        <div className="flex justify-center py-6">
          <button
            onClick={loadMore}
            disabled={loadingMore}
            className="px-6 py-[10px] rounded-full border border-[rgba(255,255,255,0.1)] text-[13px] text-wp-text2 hover:border-wp-amber hover:text-wp-amber hover:bg-[rgba(245,166,35,0.05)] transition-all font-medium disabled:opacity-50"
          >
            {loadingMore ? 'Loading…' : 'Load more reports'}
          </button>
        </div>
      )}
    </div>
  )
}
