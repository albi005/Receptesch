import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { LogIn, Wrench } from 'lucide-react'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { useAuth } from '~/components/AuthProvider'

const loginSearchSchema = z.object({
  error: z.string().optional(),
  returnTo: z.string().optional(),
})

export const Route = createFileRoute('/login')({
  validateSearch: loginSearchSchema,
  head: () => ({ meta: [{ title: 'Bejelentkezés — Receptesch' }] }),
  component: LoginPage,
})

function LoginPage() {
  const { user, oidcConfigured, devAuthEnabled, loginUrl, refresh } = useAuth()
  const { error: errorParam, returnTo } = Route.useSearch()
  const navigate = useNavigate()
  const [devBusy, setDevBusy] = useState(false)
  const [devError, setDevError] = useState<string | null>(null)

  const safeReturnTo =
    returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/'

  useEffect(() => {
    if (user) {
      void navigate({ to: safeReturnTo as '/' })
    }
  }, [user, navigate, safeReturnTo])

  const errorMessage =
    devError ??
    (errorParam === 'disabled'
      ? 'A fiókod le van tiltva. Kérjük, vedd fel a kapcsolatot egy adminisztrátorral.'
      : errorParam === 'not_configured'
        ? 'Az AuthSCH OIDC kliens még nincs konfigurálva ebben a környezetben.'
        : errorParam
          ? 'Sikertelen AuthSCH bejelentkezés. Próbáld újra.'
          : null)

  const handleDevLogin = async (role: 'USER' | 'ADMIN') => {
    setDevBusy(true)
    setDevError(null)
    try {
      const res = await fetch('/api/auth/dev-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      })
      if (!res.ok) throw new Error('A fejlesztői bejelentkezés sikertelen.')
      await refresh()
      await navigate({ to: safeReturnTo as '/' })
    } catch (err) {
      setDevError(err instanceof Error ? err.message : 'Hiba történt.')
    } finally {
      setDevBusy(false)
    }
  }

  return (
    <div className="auth-card-wrap">
      <section className="card auth-card">
        <div className="auth-header">
          <div className="brand-icon">
            <LogIn size={20} />
          </div>
          <div>
            <h1>Bejelentkezés</h1>
            <p>Lépj be a Receptesch fiókodba AuthSCH segítségével.</p>
          </div>
        </div>

        {errorMessage && <div className="alert alert-error">{errorMessage}</div>}

        <div className="form-stack">
          <p className="field-hint">
            Első bejelentkezéskor a fiókod automatikusan létrejön az AuthSCH profilod alapján.
          </p>
          {oidcConfigured && (
            <a href={loginUrl(safeReturnTo)} className="btn btn-primary">
              <LogIn size={16} /> Bejelentkezés AuthSCH-val
            </a>
          )}

          {devAuthEnabled && (
            <div className="dev-auth-box">
              <p className="field-hint" style={{ marginBottom: 8 }}>
                <Wrench size={13} style={{ verticalAlign: -2 }} /> Fejlesztői gyors belépés (csak
                helyi dev környezetben):
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={devBusy}
                  onClick={() => void handleDevLogin('USER')}
                >
                  Belépés felhasználóként
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={devBusy}
                  onClick={() => void handleDevLogin('ADMIN')}
                >
                  Belépés adminként
                </button>
              </div>
            </div>
          )}
        </div>

        <p className="auth-footer">
          <Link to="/">Vissza a receptekhez</Link>
        </p>
      </section>
    </div>
  )
}
