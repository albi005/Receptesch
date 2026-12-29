import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { useAuth } from '~/components/AuthProvider'
import { Pagination } from '~/components/Pagination'
import { RecipeCard } from '~/components/RecipeCard'
import type { PageResponse, RecipeSummaryDto } from '~/lib/types'
import { getToplistFn, toggleStarFn } from '~/server/recipes.functions'

export const Route = createFileRoute('/toplist')({
  validateSearch: z.object({ page: z.coerce.number().int().min(0).optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ page: search.page ?? 0 }),
  loader: ({ deps }) => getToplistFn({ data: { page: deps.page, size: 12 } }),
  head: () => ({ meta: [{ title: 'Toplista — Receptesch' }] }),
  component: ToplistPage,
})

function ToplistPage() {
  const initialData = Route.useLoaderData()
  const { page = 0 } = Route.useSearch()
  const navigate = useNavigate({ from: '/toplist' })
  const { user } = useAuth()

  const [data, setData] = useState<PageResponse<RecipeSummaryDto>>(initialData)
  const [starBusyId, setStarBusyId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(initialData)
  }, [initialData])

  const handleToggleStar = async (recipe: RecipeSummaryDto) => {
    if (!user) return
    setStarBusyId(recipe.id)
    setError(null)
    try {
      const updated = await toggleStarFn({ data: { id: recipe.id, star: !recipe.starredByMe } })
      setData((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.id === recipe.id
            ? { ...item, starredByMe: updated.starred, starCount: updated.starCount }
            : item,
        ),
      }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült módosítani a csillagozást.')
    } finally {
      setStarBusyId(null)
    }
  }

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <h1 className="icon-heading">
            <Trophy size={24} className="accent-icon" /> Toplista
          </h1>
          <p className="muted-sm">A közösség legnépszerűbb nyilvános receptjei csillagok alapján.</p>
        </div>
        <span className="count-pill">{data.totalElements} recept</span>
      </section>

      {error && <div className="alert alert-error">{error}</div>}

      {data.items.length > 0 ? (
        <>
          <div className="recipe-grid">
            {data.items.map((recipe, idx) => (
              <RecipeCard
                key={recipe.id}
                recipe={recipe}
                rank={page * data.size + idx + 1}
                onToggleStar={user ? (r) => void handleToggleStar(r) : undefined}
                starPending={starBusyId === recipe.id}
              />
            ))}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            onPageChange={(next) => void navigate({ search: { page: next } })}
          />
        </>
      ) : (
        <div className="state-box">Még nincsenek nyilvános receptek.</div>
      )}
    </div>
  )
}
