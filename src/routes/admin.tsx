import { createFileRoute, redirect } from '@tanstack/react-router'
import { FolderTree, Shield, Tag as TagIcon, Users } from 'lucide-react'
import { useCallback, useState } from 'react'
import { AdminCategoriesTab } from '~/components/admin/AdminCategoriesTab'
import { AdminTagsTab } from '~/components/admin/AdminTagsTab'
import { AdminUsersTab } from '~/components/admin/AdminUsersTab'
import { getAuthStateFn } from '~/server/auth.functions'

type AdminTab = 'users' | 'categories' | 'tags'

export const Route = createFileRoute('/admin')({
  beforeLoad: async () => {
    const auth = await getAuthStateFn()
    if (!auth.user) {
      throw redirect({ to: '/login', search: { returnTo: '/admin' } })
    }
    if (auth.user.role !== 'ADMIN') {
      throw redirect({ to: '/' })
    }
    return { user: auth.user }
  },
  head: () => ({ meta: [{ title: 'Admin panel — Receptesch' }] }),
  component: AdminPage,
})

function AdminPage() {
  const { user } = Route.useRouteContext()
  const [tab, setTab] = useState<AdminTab>('users')
  const [bannerError, setBannerError] = useState<string | null>(null)
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null)

  const flashSuccess = useCallback((msg: string) => {
    setBannerError(null)
    setBannerSuccess(msg)
  }, [])

  const flashError = useCallback((err: unknown, fallback: string) => {
    setBannerSuccess(null)
    setBannerError(err instanceof Error ? err.message : fallback)
  }, [])

  const selectTab = (next: AdminTab) => {
    setTab(next)
    setBannerError(null)
    setBannerSuccess(null)
  }

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <h1 className="icon-heading">
            <Shield size={24} className="accent-icon" /> Admin panel
          </h1>
          <p className="muted-sm">Felhasználók, receptkategóriák és címkék központi kezelése.</p>
        </div>

        <div className="segmented-control" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'users'}
            className={tab === 'users' ? 'seg-active' : ''}
            onClick={() => selectTab('users')}
          >
            <Users size={14} /> Felhasználók
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'categories'}
            className={tab === 'categories' ? 'seg-active' : ''}
            onClick={() => selectTab('categories')}
          >
            <FolderTree size={14} /> Kategóriák
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tags'}
            className={tab === 'tags' ? 'seg-active' : ''}
            onClick={() => selectTab('tags')}
          >
            <TagIcon size={14} /> Címkék
          </button>
        </div>
      </section>

      {bannerSuccess && <div className="alert alert-success">{bannerSuccess}</div>}
      {bannerError && <div className="alert alert-error">{bannerError}</div>}

      {tab === 'users' && (
        <AdminUsersTab currentUserId={user.id} onSuccess={flashSuccess} onError={flashError} />
      )}
      {tab === 'categories' && (
        <AdminCategoriesTab onSuccess={flashSuccess} onError={flashError} />
      )}
      {tab === 'tags' && <AdminTagsTab onSuccess={flashSuccess} onError={flashError} />}
    </div>
  )
}
