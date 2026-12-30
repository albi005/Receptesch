import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Filter, Globe, Lock, RotateCcw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import { useAuth } from '~/components/AuthProvider'
import { Pagination } from '~/components/Pagination'
import { RecipeCard } from '~/components/RecipeCard'
import { getCachedTaxonomy, primeTaxonomyCache } from '~/lib/clientCache'
import { DIFFICULTY_LABELS, SORT_LABELS } from '~/lib/labels'
import {
  DIFFICULTY_VALUES,
  RECIPE_SORT_VALUES,
  TAG_MATCH_MODE_VALUES,
  VISIBILITY_FILTER_VALUES,
} from '~/lib/schemas'
import type {
  Difficulty,
  PageResponse,
  RecipeSort,
  RecipeSummaryDto,
  VisibilityFilter,
} from '~/lib/types'
import { searchRecipesFn, toggleStarFn } from '~/server/recipes.functions'

const homeSearchSchema = z.object({
  q: z.string().optional(),
  categoryId: z.coerce.number().int().positive().optional().catch(undefined),
  tagIds: z
    .union([z.array(z.coerce.number().int().positive()), z.coerce.number().int().positive()])
    .transform((v) => (Array.isArray(v) ? v : [v]))
    .optional()
    .catch(undefined),
  tagMode: z.enum(TAG_MATCH_MODE_VALUES).optional().catch(undefined),
  difficulty: z.enum(DIFFICULTY_VALUES).optional().catch(undefined),
  maxTotalTimeMin: z.coerce.number().int().positive().optional().catch(undefined),
  visibility: z.enum(VISIBILITY_FILTER_VALUES).optional().catch(undefined),
  sort: z.enum(RECIPE_SORT_VALUES).optional().catch(undefined),
  page: z.coerce.number().int().min(0).optional().catch(undefined),
})

export const Route = createFileRoute('/')({
  validateSearch: homeSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [taxonomy, data] = await Promise.all([
      getCachedTaxonomy(),
      searchRecipesFn({
        data: {
          q: deps.q,
          categoryId: deps.categoryId,
          tagIds: deps.tagIds,
          tagMode: deps.tagMode ?? 'AND',
          difficulty: deps.difficulty,
          maxTotalTimeMin: deps.maxTotalTimeMin,
          visibility: deps.visibility ?? 'ALL',
          sort: deps.sort ?? 'NEWEST',
          page: deps.page ?? 0,
          size: 12,
        },
      }),
    ])
    return { categories: taxonomy.categories, tags: taxonomy.tags, data }
  },
  head: () => ({ meta: [{ title: 'Receptesch — Receptek felfedezése' }] }),
  component: HomePage,
})

function HomePage() {
  const { categories, tags, data: initialData } = Route.useLoaderData()
  primeTaxonomyCache({ categories, tags })
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/' })
  const { user } = useAuth()

  const [searchInput, setSearchInput] = useState(search.q ?? '')
  const [maxTimeInput, setMaxTimeInput] = useState(
    search.maxTotalTimeMin != null ? String(search.maxTotalTimeMin) : '',
  )
  const [data, setData] = useState<PageResponse<RecipeSummaryDto>>(initialData)
  const [starBusyId, setStarBusyId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(initialData)
  }, [initialData])

  useEffect(() => {
    setSearchInput(search.q ?? '')
  }, [search.q])

  useEffect(() => {
    setMaxTimeInput(search.maxTotalTimeMin != null ? String(search.maxTotalTimeMin) : '')
  }, [search.maxTotalTimeMin])

  useEffect(() => {
    const trimmed = searchInput.trim() || undefined
    if (trimmed === search.q) return
    const timer = window.setTimeout(() => {
      void navigate({
        search: (prev) => ({ ...prev, q: trimmed, page: 0 }),
        replace: true,
      })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [searchInput, search.q, navigate])

  const selectedTagIds = search.tagIds ?? []

  const updateSearch = (patch: Partial<z.infer<typeof homeSearchSchema>>) => {
    void navigate({
      search: (prev) => ({ ...prev, ...patch, page: patch.page ?? 0 }),
    })
  }

  const toggleTag = (id: number) => {
    const next = selectedTagIds.includes(id)
      ? selectedTagIds.filter((item) => item !== id)
      : [...selectedTagIds, id]
    updateSearch({ tagIds: next.length > 0 ? next : undefined })
  }

  const resetFilters = () => {
    setSearchInput('')
    setMaxTimeInput('')
    void navigate({ search: {} })
  }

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

  const activeTagMode = search.tagMode ?? 'AND'
  const activeVisibility = search.visibility ?? 'ALL'
  const activeSort = search.sort ?? 'NEWEST'

  const hasActiveFilters = Boolean(
    search.q ||
      search.categoryId ||
      selectedTagIds.length > 0 ||
      search.difficulty ||
      search.maxTotalTimeMin ||
      (user && activeVisibility !== 'ALL'),
  )

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <h1>Receptek felfedezése</h1>
          <p className="muted-sm">Mit ennél szívesen? Keresd meg a magadnak valót!</p>
        </div>
        <span className="count-pill">{data.totalElements} találat</span>
      </section>

      <section className="card filter-panel">
        <div className="filter-grid">
          <label className="search-input-wrap">
            <Search size={16} />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Keresés receptnév vagy hozzávaló alapján..."
            />
          </label>

          <select
            value={search.categoryId ?? ''}
            onChange={(e) =>
              updateSearch({ categoryId: e.target.value ? Number(e.target.value) : undefined })
            }
            aria-label="Kategória"
          >
            <option value="">Minden kategória</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name} ({cat.recipeCount})
              </option>
            ))}
          </select>

          <select
            value={search.difficulty ?? ''}
            onChange={(e) =>
              updateSearch({
                difficulty: (e.target.value || undefined) as Difficulty | undefined,
              })
            }
            aria-label="Nehézség"
          >
            <option value="">Minden nehézség</option>
            {(['EASY', 'MEDIUM', 'HARD'] as Difficulty[]).map((diff) => (
              <option key={diff} value={diff}>
                {DIFFICULTY_LABELS[diff]}
              </option>
            ))}
          </select>

          <input
            type="number"
            min={5}
            max={1440}
            value={maxTimeInput}
            onChange={(e) => {
              setMaxTimeInput(e.target.value)
              const parsed = e.target.value ? Number(e.target.value) : undefined
              updateSearch({
                maxTotalTimeMin: parsed && parsed > 0 ? parsed : undefined,
              })
            }}
            placeholder="Max. idő (perc)"
            aria-label="Maximum elkészítési idő percben"
          />

          <select
            value={activeSort}
            onChange={(e) => updateSearch({ sort: e.target.value as RecipeSort })}
            aria-label="Rendezés"
          >
            {(['NEWEST', 'MOST_STARRED', 'FASTEST', 'TITLE_ASC'] as RecipeSort[]).map((s) => (
              <option key={s} value={s}>
                {SORT_LABELS[s]}
              </option>
            ))}
          </select>
        </div>

        <div className="tag-filter-row">
          {user && (
            <div className="segmented-control seg-sm" aria-label="Láthatóság">
              {(['ALL', 'PUBLIC', 'PRIVATE'] as VisibilityFilter[]).map((vis) => (
                <button
                  key={vis}
                  type="button"
                  className={activeVisibility === vis ? 'seg-active' : ''}
                  onClick={() => updateSearch({ visibility: vis === 'ALL' ? undefined : vis })}
                >
                  {vis === 'ALL' ? (
                    'Mind'
                  ) : vis === 'PUBLIC' ? (
                    <>
                      <Globe size={12} /> Nyilvános
                    </>
                  ) : (
                    <>
                      <Lock size={12} /> Saját privát
                    </>
                  )}
                </button>
              ))}
            </div>
          )}

          {tags.length > 0 && (
            <>
              <span className="filter-label">
                <Filter size={13} /> Címkék:
              </span>
              <div className="tag-chip-list">
                {tags.map((tag) => {
                  const selected = selectedTagIds.includes(tag.id)
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      className={`filter-chip ${selected ? 'selected' : ''}`}
                      onClick={() => toggleTag(tag.id)}
                    >
                      #{tag.name}
                    </button>
                  )
                })}
              </div>

              {selectedTagIds.length > 1 && (
                <div className="segmented-control seg-sm">
                  <button
                    type="button"
                    className={activeTagMode === 'AND' ? 'seg-active' : ''}
                    onClick={() => updateSearch({ tagMode: 'AND' })}
                  >
                    Mind (ÉS)
                  </button>
                  <button
                    type="button"
                    className={activeTagMode === 'OR' ? 'seg-active' : ''}
                    onClick={() => updateSearch({ tagMode: 'OR' })}
                  >
                    Bármelyik (VAGY)
                  </button>
                </div>
              )}
            </>
          )}

          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetFilters}>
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
                onToggleStar={user ? (r) => void handleToggleStar(r) : undefined}
                starPending={starBusyId === recipe.id}
              />
            ))}
          </div>
          <Pagination
            page={data.page}
            totalPages={data.totalPages}
            onPageChange={(next) => updateSearch({ page: next })}
          />
        </>
      ) : (
        <div className="state-box">
          <p>Nincs a keresési feltételeknek megfelelő recept.</p>
          {hasActiveFilters && (
            <button type="button" className="btn btn-outline btn-sm" onClick={resetFilters}>
              Szűrők törlése
            </button>
          )}
        </div>
      )}
    </div>
  )
}
