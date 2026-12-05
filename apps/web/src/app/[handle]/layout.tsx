import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { profileStatus } from '@/lib/profile-exists'
import { NOT_FOUND_TITLE } from '@/lib/not-found-suggestion'

/**
 * An address with no account behind it is a 404, and its tab says so (Nov 29, 2026): the 404 page's own title came
 * in the page, then the browser put the home page's back, since this route's title is the site's. Most 404s are
 * these one-part addresses (/about, /contact, a typo). The account is asked once: profileStatus keeps its answer.
 */
export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params
  return (await profileStatus(handle)) === 'missing' ? { title: NOT_FOUND_TITLE } : {}
}

/** world-pulse.io/<handle>: a real 404 when no account has that handle (lib/profile-exists.ts) */
export default async function HandleLayout(
  { children, params }: { children: React.ReactNode; params: Promise<{ handle: string }> },
) {
  const { handle } = await params
  if (await profileStatus(handle) === 'missing') notFound()
  return children
}
