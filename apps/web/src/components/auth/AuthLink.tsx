'use client'

/**
 * A Sign in or Join link that brings the reader back to the page they were on (plan G13).
 *
 * Dec 5, 2026 (Devon: "Can't I just redirect them away from the sign in page? So their crawling still counts
 * but it's not being wasted?"): the address written in the page is the bare /auth/login or /auth/register, the
 * same on every page. Until then each page's links carried that page's own address (?next=), so every new story
 * gave crawlers two more sign-in pages to read: between about 12:30 and 9:30 AM ET on Dec 5, Meta's training
 * crawler read 1,484 sign-in pages and 1,029 stories, although robots.txt asks every bot to stay out of /auth/. With one
 * sign-in page instead of two per page, a crawler's visits go to the stories.
 *
 * Readers still come back to their page: a click adds ?next= on the way, and pressing or tabbing onto the link
 * puts it in the address first, so a new tab, a middle click or "copy link" keeps it too. Crawlers that still
 * hold the old addresses are sent to the page itself (nginx/conf.d/worldpulse.conf, $crawler_back).
 */

import type { ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { authHref } from '@/lib/auth-next'

interface Props {
  kind: 'login' | 'register'
  /** The page to come back to */
  next?: string | null
  /** Where the reader started (utm_source) */
  source?: string
  className?: string
  children: ReactNode
}

export function AuthLink({ kind, next, source, className, children }: Props) {
  const router = useRouter()
  const plain = authHref(kind, null, source)
  const full = () => authHref(kind, next, source)
  // The reader is about to use the link: from here on it carries the page to come back to
  const carry = (e: { currentTarget: HTMLAnchorElement }) => e.currentTarget.setAttribute('href', full())

  // A plain link, moved within the site by the app's router: next/link's types come from another copy of React's
  // types in the workspace (@types/react 18 and 19 in pnpm-lock.yaml), which won't take this component's children
  return (
    <a
      href={plain}
      rel="nofollow"
      className={className}
      onPointerDown={carry}
      onFocus={carry}
      onClick={e => {
        // new tabs and windows open the address set just above, by the browser
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        router.push(full())
      }}
    >
      {children}
    </a>
  )
}
