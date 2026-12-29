import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { BookOpen, Globe, Lock, PlusCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { Pagination } from '~/components/Pagination'
import { RecipeCard } from '~/components/RecipeCard'
import { VISIBILITY_FILTER_VALUES } from '~/lib/schemas'
import type { PageResponse, RecipeSummaryDto, VisibilityFilter } from '~/lib/types'
import { getAuthStateFn } from '~/server/auth.functions'
import { searchRecipesFn, toggleStarFn } from '~/server/recipes.functions'

export const Route = createFileRoute('/my-recipes')({
  validateSearch: z.object({
    page: z.coerce.number().int().min(0).optional().catch(undefined),
    visibility: z.enum(VISIBILITY_FILTER_VALUES).optional().catch(undefined),
  }),
  beforeLoad: async () => {
    const auth = await getAuthStateFn()
    if (!auth.user) {
      throw redirect({ to: '/login', search: { returnTo: '/my-recipes' } })
    }
    return { user: auth.user }
  },
  loaderDeps: ({ search }) => search,
  loader: ({ deps, context }) =>
    searchRecipesFn({
      data: {
        authorId: context.user.id,
        visibility: deps.visibility ?? 'ALL',
        sort: 'NEWEST',
        page: deps.page ?? 0,
        size: 12,
      },
    }),
  head: () => ({ meta: [{ title: 'Saját receptjeim — Receptesch' }] }),
  component: MyRecipesPage,
})

function MyRecipesPage() {
  const initialData = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/my-recipes' })

  const [data, setData] = useState<PageResponse<RecipeSummaryDto>>(initialData)
  const [starBusyId, setStarBusyId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(initialData)
  }, [initialData])

  const handleToggleStar = async (recipe: RecipeSummaryDto) => {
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

  const activeVisibility = search.visibility ?? 'ALL'

  const setVisibility = (visibility: VisibilityFilter) => {
    void navigate({ search: { visibility: visibility === 'ALL' ? undefined : visibility } })
  }

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <h1 className="icon-heading">
            <BookOpen size={24} className="accent-icon" /> Saját receptjeim
          </h1>
          <p className="muted-sm">
            Az általad létrehozott nyilvános és privát receptek kezelése.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="segmented-control" aria-label="Láthatóság szűrés">
            <button
              type="button"
              className={activeVisibility === 'ALL' ? 'seg-active' : ''}
              onClick={() => setVisibility('ALL')}
            >
              Mind
            </button>
            <button
              type="button"
              className={activeVisibility === 'PUBLIC' ? 'seg-active' : ''}
              onClick={() => setVisibility('PUBLIC')}
            >
              <Globe size={13} /> Nyilvános
            </button>
            <button
              type="button"
              className={activeVisibility === 'PRIVATE' ? 'seg-active' : ''}
              onClick={() => setVisibility('PRIVATE')}
            >
              <Lock size={13} /> Privát
            </button>
          </div>
          <Link to="/recipes/new" className="btn btn-primary btn-sm">
            <PlusCircle size={15} /> Új recept
          </Link>
        </div>
      </section>

      {error && <div className="alert alert-error">{error}</div>}

      {data.items.length > 0 ? (
        <>
          <div className="recipe-grid">
            {data.items.map((recipe) => (
              <RecipeCard
                key={recipe.id}
                recipe={recipe}
                onToggleStar={(r) => void handleToggleStar(r)}
                starPending={starBusyId === recipe.id}
              />
            ))}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            onPageChange={(next) => void navigate({ search: { ...search, page: next } })}
          />
        </>
      ) : (
        <div className="state-box">
          <p>
            {search.visibility === 'PRIVATE'
              ? 'Még nincs privát recepted.'
              : 'Még nem készítettél saját receptet.'}
          </p>
          <Link to="/recipes/new" className="btn btn-primary btn-sm">
            <PlusCircle size={15} /> Új recept létrehozása
          </Link>
        </div>
      )}
    </div>
  )
}
