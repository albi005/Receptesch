import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { Heart, RotateCcw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { Pagination } from '~/components/Pagination'
import { RecipeCard } from '~/components/RecipeCard'
import { getCachedTaxonomyOptions, primeTaxonomyOptionsCache } from '~/lib/clientCache'
import { DIFFICULTY_LABELS } from '~/lib/labels'
import { DIFFICULTY_VALUES } from '~/lib/schemas'
import type { Difficulty, PageResponse, RecipeSummaryDto } from '~/lib/types'
import { searchRecipesFn, toggleStarFn } from '~/server/recipes.functions'

const favoritesSearchSchema = z.object({
  q: z.string().optional(),
  categoryId: z.coerce.number().int().positive().optional().catch(undefined),
  difficulty: z.enum(DIFFICULTY_VALUES).optional().catch(undefined),
  page: z.coerce.number().int().min(0).optional().catch(undefined),
})

export const Route = createFileRoute('/favorites')({
  validateSearch: favoritesSearchSchema,
  beforeLoad: ({ context }) => {
    if (!context.auth.user) {
      throw redirect({ to: '/login', search: { returnTo: '/favorites' } })
    }
    return { user: context.auth.user }
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [taxonomy, data] = await Promise.all([
      getCachedTaxonomyOptions(),
      searchRecipesFn({
        data: {
          q: deps.q,
          categoryId: deps.categoryId,
          difficulty: deps.difficulty,
          starredOnly: true,
          sort: 'NEWEST',
          page: deps.page ?? 0,
          size: 12,
        },
      }),
    ])
    return { categories: taxonomy.categories, tags: taxonomy.tags, data }
  },
  head: () => ({ meta: [{ title: 'Kedvenceim — Receptesch' }] }),
  component: FavoritesPage,
})

function FavoritesPage() {
  const { categories, tags, data: initialData } = Route.useLoaderData()
  primeTaxonomyOptionsCache({ categories, tags })
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/favorites' })

  const [searchInput, setSearchInput] = useState(search.q ?? '')
  const [data, setData] = useState<PageResponse<RecipeSummaryDto>>(initialData)
  const [starBusyId, setStarBusyId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(initialData)
  }, [initialData])

  useEffect(() => {
    const trimmed = searchInput.trim() || undefined
    if (trimmed === search.q) return
    const t = window.setTimeout(() => {
      void navigate({ search: (prev) => ({ ...prev, q: trimmed, page: 0 }), replace: true })
    }, 250)
    return () => window.clearTimeout(t)
  }, [searchInput, search.q, navigate])

  const handleUnstar = async (recipe: RecipeSummaryDto) => {
    setStarBusyId(recipe.id)
    setError(null)
    try {
      await toggleStarFn({ data: { id: recipe.id, star: false } })
      setData((prev) => ({
        ...prev,
        totalElements: Math.max(0, prev.totalElements - 1),
        items: prev.items.filter((item) => item.id !== recipe.id),
      }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült eltávolítani a csillagot.')
    } finally {
      setStarBusyId(null)
    }
  }

  const hasFilters = Boolean(search.q || search.categoryId || search.difficulty)

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <h1 className="icon-heading">
            <Heart size={24} className="accent-icon" /> Kedvenc receptjeim
          </h1>
          <p className="muted-sm">A szeretett receptjeid egy helyen, csak neked.</p>
        </div>
        <span className="count-pill">{data.totalElements} kedvenc</span>
      </section>

      <section className="card filter-panel">
        <div className="favorites-filter-grid">
          <label className="search-input-wrap">
            <Search size={16} />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Keresés a kedvencek között..."
            />
          </label>

          <select
            value={search.categoryId ?? ''}
            onChange={(e) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  categoryId: e.target.value ? Number(e.target.value) : undefined,
                  page: 0,
                }),
              })
            }
            aria-label="Kategória"
          >
            <option value="">Minden kategória</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={search.difficulty ?? ''}
            onChange={(e) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  difficulty: (e.target.value || undefined) as Difficulty | undefined,
                  page: 0,
                }),
              })
            }
            aria-label="Nehézség"
          >
            <option value="">Minden nehézség</option>
            {(['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_LABELS[d]}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setSearchInput('')
                void navigate({ search: {} })
              }}
            >
              <RotateCcw size={13} /> Szűrők törlése
            </button>
          )}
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
                onToggleStar={(r) => void handleUnstar(r)}
                starPending={starBusyId === recipe.id}
              />
            ))}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            onPageChange={(next) =>
              void navigate({ search: (prev) => ({ ...prev, page: next }) })
            }
          />
        </>
      ) : (
        <div className="state-box">
          <p>
            {hasFilters
              ? 'Nincs a szűrésnek megfelelő kedvenc recepted.'
              : 'Még nem csillagoztál egyetlen receptet sem.'}
          </p>
          <Link to="/" className="btn btn-outline btn-sm">
            Receptek böngészése
          </Link>
        </div>
      )}
    </div>
  )
}
