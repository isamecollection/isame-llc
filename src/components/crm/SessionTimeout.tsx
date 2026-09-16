'use client'
import { useEffect, useRef, useState } from 'react'

const WARN_MINUTES = 28
const LOGOUT_MINUTES = 30
const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'scroll', 'touchstart', 'mousemove']

export function SessionTimeout() {
  const warnRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const logoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [showWarning, setShowWarning] = useState(false)

  const clearTimers = () => {
    if (warnRef.current) clearTimeout(warnRef.current)
    if (logoutRef.current) clearTimeout(logoutRef.current)
    warnRef.current = null
    logoutRef.current = null
  }

  const handleLogout = async () => {
    try {
      await fetch('/api/users/logout', { method: 'POST', credentials: 'include' })
    } catch {}

    // Clear all cookie variants (old + new names, both paths)
    const expired = '; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax'
    document.cookie = `activeRole=; path=/crm${expired}`
    document.cookie = `activeRole=; path=/${expired}`
    document.cookie = `x-active-role=; path=/crm${expired}`
    document.cookie = `x-active-role=; path=/${expired}`
    document.cookie = `payload-token=; path=/${expired}`
    document.cookie = `payload-token=; path=/crm${expired}`

    // HARD navigation — forces full page reload and clears the sidebar
    window.location.href = '/crm/login'
  }

  const resetTimer = () => {
    clearTimers()
    setShowWarning(false)

    // Warning timer
    warnRef.current = setTimeout(
      () => {
        setShowWarning(true)
      },
      WARN_MINUTES * 60 * 1000,
    )

    // Logout timer
    logoutRef.current = setTimeout(
      () => {
        handleLogout()
      },
      LOGOUT_MINUTES * 60 * 1000,
    )
  }

  useEffect(() => {
    ACTIVITY_EVENTS.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }))
    resetTimer()

    return () => {
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, resetTimer))
      clearTimers()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return showWarning ? (
    <div className="fixed bottom-4 right-4 z-50 bg-yellow-50 dark:bg-yellow-900 border border-yellow-300 dark:border-yellow-700 rounded-xl p-4 shadow-lg max-w-sm">
      <p className="text-sm font-medium text-yellow-800 dark:text-yellow-200">
        ⚠️ Session expiring soon due to inactivity.
      </p>
      <button
        onClick={resetTimer}
        className="mt-2 px-3 py-1 bg-yellow-600 text-white rounded text-sm hover:bg-yellow-700"
      >
        Keep Working
      </button>
    </div>
  ) : null
}
