import { createFileRoute } from '@tanstack/react-router'
import { Dices, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { RecipeDetailView } from '~/components/RecipeDetailView'
import { getCachedTaxonomyOptions, primeTaxonomyOptionsCache } from '~/lib/clientCache'
import { DIFFICULTY_LABELS } from '~/lib/labels'
import type { Difficulty, RecipeDetailDto } from '~/lib/types'
import { getRandomRecipeFn } from '~/server/recipes.functions'

export const Route = createFileRoute('/random')({
  loader: async () => {
    const [taxonomy, initialRecipe] = await Promise.all([
      getCachedTaxonomyOptions(),
      getRandomRecipeFn({ data: {} }),
    ])
    return { categories: taxonomy.categories, tags: taxonomy.tags, initialRecipe }
  },
  head: () => ({ meta: [{ title: 'Véletlen recept — Receptesch' }] }),
  component: RandomPage,
})

function RandomPage() {
  const { categories, tags, initialRecipe } = Route.useLoaderData()
  primeTaxonomyOptionsCache({ categories, tags })
  const [categoryId, setCategoryId] = useState('')
  const [difficulty, setDifficulty] = useState<Difficulty | ''>('')
  const [maxTotalTime, setMaxTotalTime] = useState('')

  const [recipe, setRecipe] = useState<RecipeDetailDto | null>(initialRecipe)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const reqIdRef = useRef(0)
  const didMountRef = useRef(false)

  const rollRandom = useCallback(
    async (excludeId?: number) => {
      const currentReq = ++reqIdRef.current
      setLoading(true)
      setError(null)
      try {
        const next = await getRandomRecipeFn({
          data: {
            categoryId: categoryId ? Number(categoryId) : undefined,
            difficulty: difficulty || undefined,
            maxTotalTimeMin: maxTotalTime ? Number(maxTotalTime) : undefined,
            excludeId,
          },
        })
        if (currentReq !== reqIdRef.current) return
        if (!next) {
          setRecipe(null)
          setError('Nincs a szűrésnek megfelelő recept. Próbáld meg lazítani a szűrőket!')
        } else {
          setRecipe(next)
        }
      } catch (err) {
        if (currentReq !== reqIdRef.current) return
        setRecipe(null)
        setError(err instanceof Error ? err.message : 'Nem sikerült véletlen receptet választani.')
      } finally {
        if (currentReq === reqIdRef.current) setLoading(false)
      }
    },
    [categoryId, difficulty, maxTotalTime],
  )

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      return
    }
    void rollRandom()
  }, [rollRandom])

  return (
    <div className="page-stack">
      <section className="page-head">
        <div>
          <h1 className="icon-heading">
            <Dices size={24} className="accent-icon" /> Véletlen recept
          </h1>
          <p className="muted-sm">Nem tudod, mit főzz ma? Sorsolj egyet!</p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={loading}
          onClick={() => void rollRandom(recipe?.id)}
        >
          <RefreshCw size={15} /> Új véletlen recept
        </button>
      </section>

      <section className="card filter-panel">
        <div className="random-filter-grid">
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Kategória"
          >
            <option value="">Minden kategória</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as Difficulty | '')}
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
            value={maxTotalTime}
            onChange={(e) => setMaxTotalTime(e.target.value)}
            placeholder="Max. idő (perc)"
            aria-label="Maximum idő percben"
          />
        </div>
      </section>

      {loading ? (
        <div className="state-box">Véletlen recept sorsolása...</div>
      ) : error ? (
        <div className="state-box">
          <p>{error}</p>
        </div>
      ) : recipe ? (
        <RecipeDetailView
          recipe={recipe}
          onRecipeUpdated={setRecipe}
          onRecipeDeleted={() => void rollRandom()}
        />
      ) : (
        <div className="state-box">Nincs elérhető nyilvános recept.</div>
      )}
    </div>
  )
}
