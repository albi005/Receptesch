import { createFileRoute, redirect } from '@tanstack/react-router'
import { Save, User as UserIcon } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '~/components/AuthProvider'
import { McpSettingsSection } from '~/components/McpSettingsSection'
import { formatDateHu, ROLE_LABELS } from '~/lib/labels'
import { getAuthStateFn, listMcpTokensFn, updateProfileFn } from '~/server/auth.functions'

export const Route = createFileRoute('/profile')({
  beforeLoad: async () => {
    const auth = await getAuthStateFn()
    if (!auth.user) {
      throw redirect({ to: '/login', search: { returnTo: '/profile' } })
    }
    return { user: auth.user }
  },
  loader: async () => {
    const tokens = await listMcpTokensFn()
    return { tokens }
  },
  head: () => ({ meta: [{ title: 'Profilom & MCP — Receptesch' }] }),
  component: ProfilePage,
})

function ProfilePage() {
  const { user, refresh } = useAuth()
  const { tokens } = Route.useLoaderData()
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (user) setDisplayName(user.displayName)
  }, [user])

  if (!user) return null

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setMessage(null)
    setError(null)
    setSaving(true)
    try {
      await updateProfileFn({ data: { displayName: displayName.trim() } })
      await refresh()
      setMessage('A profil adatai sikeresen frissítve.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hiba történt a mentés során.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="narrow-container page-stack">
      <section className="card">
        <div className="auth-header">
          <div className="brand-icon">
            <UserIcon size={20} />
          </div>
          <div>
            <h1>Profilom</h1>
            <p>
              @{user.username}
              {user.email ? ` · ${user.email}` : ''} · {ROLE_LABELS[user.role]} · Regisztrált:{' '}
              {formatDateHu(user.createdAt)}
            </p>
          </div>
        </div>

        {message && <div className="alert alert-success">{message}</div>}
        {error && <div className="alert alert-error">{error}</div>}

        <form className="form-stack" onSubmit={(e) => void handleSubmit(e)}>
          <label className="field">
            <span>Megjelenített név</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={64}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
            <small className="field-hint">
              A bejelentkezést az AuthSCH kezeli; itt a recepteken megjelenő nevedet szabhatod
              testre.
            </small>
          </label>

          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Save size={15} /> {saving ? 'Mentés...' : 'Változtatások mentése'}
          </button>
        </form>
      </section>

      <McpSettingsSection initialTokens={tokens} />
    </div>
  )
}
