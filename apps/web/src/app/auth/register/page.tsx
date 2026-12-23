'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { afterSignIn, authHref, nextFromLocation } from '@/lib/auth-next'
import { TRAP_FIELD, signupBody } from '@/lib/signup-trap'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'

function GitHubIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
    </svg>
  )
}

export default function RegisterPage() {
  const router = useRouter()
  const [handle, setHandle] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  // The page to return to after onboarding (?next=, plan G13)
  const [next, setNext] = useState<string | null>(null)
  // The bot trap (lib/signup-trap.ts): the invisible box, and when the form opened
  const [extra, setExtra] = useState('')
  const openedAt = useRef(0)
  useEffect(() => {
    setNext(nextFromLocation())
    openedAt.current = Date.now()
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const res = await fetch(`${API_URL}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(signupBody({ handle, displayName, email, password }, extra, openedAt.current)),
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.error ?? 'Registration failed')
        return
      }

      localStorage.setItem('wp_access_token', data.data.accessToken)
      localStorage.setItem('wp_refresh_token', data.data.refreshToken)
      localStorage.setItem('wp_user', JSON.stringify(data.data.user))

      // Manually dispatch storage event so TopNav updates in the same tab
      // (the native storage event only fires in other tabs, not the current one)
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'wp_user',
        newValue: JSON.stringify(data.data.user),
      }))

      router.push(afterSignIn(false, nextFromLocation()))
      router.refresh()
    } catch {
      setError('Unable to connect. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-[calc(100vh-52px)] flex items-center justify-center px-4">
      <div className="w-full max-w-sm">

        {/* Logo mark */}
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-wp-red shadow-[0_0_12px_#ff3b5c] animate-live-pulse" />
            <span className="font-display uppercase text-[24px] tracking-[3px] text-wp-text">
              World<span className="text-wp-amber">Pulse</span>
            </span>
          </Link>
          <p className="mt-2 text-[13px] text-wp-text2">Create your account</p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="glass border border-[rgba(255,255,255,0.07)] rounded-xl p-6 flex flex-col gap-4"
        >
          {error && (
            <div className="bg-[rgba(255,59,92,0.1)] border border-[rgba(255,59,92,0.3)] rounded-lg px-4 py-3 text-[13px] text-wp-red">
              {error}
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-wp-text2 font-medium">Handle</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-wp-text3 text-[14px]">@</span>
              <input
                type="text"
                value={handle}
                onChange={e => setHandle(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                required
                minLength={3}
                maxLength={50}
                autoComplete="username"
                className="w-full bg-wp-surface2 border border-[rgba(255,255,255,0.08)] rounded-lg pl-7 pr-3 py-2 text-[14px] text-wp-text placeholder-wp-text3 outline-none focus:border-wp-amber transition-colors"
                placeholder="yourhandle"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-wp-text2 font-medium">Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              required
              maxLength={100}
              autoComplete="name"
              className="bg-wp-surface2 border border-[rgba(255,255,255,0.08)] rounded-lg px-3 py-2 text-[14px] text-wp-text placeholder-wp-text3 outline-none focus:border-wp-amber transition-colors"
              placeholder="Your Name"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-wp-text2 font-medium">Email</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              autoComplete="email"
              className="bg-wp-surface2 border border-[rgba(255,255,255,0.08)] rounded-lg px-3 py-2 text-[14px] text-wp-text placeholder-wp-text3 outline-none focus:border-wp-amber transition-colors"
              placeholder="you@example.com"
            />
          </div>

          {/* The bot trap's invisible box: off screen, out of the tab order and hidden from screen readers */}
          <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', top: 'auto', width: 1, height: 1, overflow: 'hidden' }}>
            <label htmlFor={TRAP_FIELD}>Leave this empty</label>
            <input
              id={TRAP_FIELD}
              name={TRAP_FIELD}
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={extra}
              onChange={e => setExtra(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[12px] text-wp-text2 font-medium">Password</label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              minLength={8}
              autoComplete="new-password"
              className="bg-wp-surface2 border border-[rgba(255,255,255,0.08)] rounded-lg px-3 py-2 text-[14px] text-wp-text placeholder-wp-text3 outline-none focus:border-wp-amber transition-colors"
              placeholder="Min. 8 characters"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-1 bg-wp-amber text-black font-bold text-[14px] rounded-lg py-2 hover:bg-[#ffb84d] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? 'Creating account…' : 'Join WorldPulse'}
          </button>
        </form>

        {/* GitHub OAuth */}
        <div className="mt-4 flex items-center gap-3">
          <div className="flex-1 h-px bg-[rgba(255,255,255,0.07)]" />
          <span className="text-[11px] text-wp-text3">or</span>
          <div className="flex-1 h-px bg-[rgba(255,255,255,0.07)]" />
        </div>
        <a
          href={`${API_URL}/api/v1/auth/github`}
          className="mt-3 flex items-center justify-center gap-2 w-full bg-[#24292e] hover:bg-[#2f363d] text-white text-[14px] font-medium rounded-lg py-2 transition-colors border border-[rgba(255,255,255,0.1)]"
        >
          <GitHubIcon />
          Continue with GitHub
        </a>

        <p className="text-center mt-4 text-[13px] text-wp-text2">
          Already have an account?{' '}
          <Link href={authHref('login', next)} className="text-wp-amber hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
