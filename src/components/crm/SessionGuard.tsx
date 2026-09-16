// src/components/crm/SessionGuard.tsx
'use client'
import { useEffect } from 'react'

export function SessionGuard() {
  useEffect(() => {
    const check = async () => {
      try {
        const res = await fetch('/api/users/me', { credentials: 'include' })
        if (!res.ok) {
          // Session expired server-side
          const expired = '; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax'
          document.cookie = `payload-token=; path=/${expired}`
          document.cookie = `payload-token=; path=/crm${expired}`
          document.cookie = `x-active-role=; path=/${expired}`
          document.cookie = `x-active-role=; path=/crm${expired}`
          window.location.href = '/crm/login'
        }
      } catch {
        // Network error — skip this check, don't log out on transient issues
      }
    }

    const interval = setInterval(check, 60_000)
    return () => clearInterval(interval)
  }, [])

  return null
}
