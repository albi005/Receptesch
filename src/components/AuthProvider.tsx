import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useRouter } from '@tanstack/react-router'
import { clearClientCache, invalidateAuthCache, primeAuthCache } from '~/lib/clientCache'
import { getAuthStateFn, logoutFn, type AuthStateDto } from '~/server/auth.functions'
import type { UserDto } from '~/lib/types'

interface AuthContextValue {
  user: UserDto | null
  isAdmin: boolean
  oidcConfigured: boolean
  devAuthEnabled: boolean
  loginUrl: (returnTo?: string) => string
  refresh: () => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({
  initialAuth,
  children,
}: {
  initialAuth: AuthStateDto
  children: ReactNode
}) {
  const router = useRouter()
  const [auth, setAuth] = useState<AuthStateDto>(initialAuth)

  useEffect(() => {
    setAuth(initialAuth)
  }, [initialAuth])

  const refresh = useCallback(async () => {
    try {
      invalidateAuthCache()
      const next = await getAuthStateFn()
      primeAuthCache(next)
      setAuth(next)
      await router.invalidate()
    } catch (err) {
      console.error('Failed to refresh auth state', err)
    }
  }, [router])

  const logout = useCallback(async () => {
    try {
      await logoutFn()
    } catch (err) {
      console.error('Logout error', err)
    } finally {
      clearClientCache()
      setAuth((prev) => {
        const next = { ...prev, user: null }
        primeAuthCache(next)
        return next
      })
      await router.invalidate()
    }
  }, [router])

  const loginUrl = useCallback((returnTo?: string) => {
    if (returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//')) {
      return `/oauth2/authorization/authsch?returnTo=${encodeURIComponent(returnTo)}`
    }
    return '/oauth2/authorization/authsch'
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user: auth.user,
      isAdmin: auth.user?.role === 'ADMIN',
      oidcConfigured: auth.oidcConfigured,
      devAuthEnabled: auth.devAuthEnabled,
      loginUrl,
      refresh,
      logout,
    }),
    [auth, loginUrl, refresh, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
