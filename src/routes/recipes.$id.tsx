import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { RecipeDetailView } from '~/components/RecipeDetailView'
import { getCachedRecipeDetail, primeRecipeDetailCache } from '~/lib/clientCache'
import type { RecipeDetailDto } from '~/lib/types'

export const Route = createFileRoute('/recipes/$id')({
  loader: async ({ params }) => {
    const numericId = Number(params.id)
    if (!Number.isInteger(numericId) || numericId <= 0) {
      throw notFound()
    }
    const recipe = await getCachedRecipeDetail(numericId)
    if (!recipe) {
      throw notFound()
    }
    return { recipe }
  },
  head: ({ loaderData }) => {
    const recipe = loaderData?.recipe
    if (!recipe) return { meta: [{ title: 'Recept nem található — Receptesch' }] }
    if (recipe.isPrivate) {
      return {
        meta: [
          { title: `${recipe.title} (Privát) — Receptesch` },
          { name: 'robots', content: 'noindex, nofollow' },
        ],
      }
    }
    const desc =
      recipe.description ||
      `${recipe.category.name} · ${recipe.totalTimeMin} perc · ${recipe.baseServings} adag`
    return {
      meta: [
        { title: `${recipe.title} — Receptesch` },
        { name: 'description', content: desc },
        { property: 'og:title', content: `${recipe.title} — Receptesch` },
        { property: 'og:description', content: desc },
        { property: 'og:type', content: 'article' },
        ...(recipe.imageUrl ? [{ property: 'og:image', content: recipe.imageUrl }] : []),
      ],
    }
  },
  notFoundComponent: () => (
    <div className="state-box">
      <h2>A recept nem található</h2>
      <p className="muted-sm">Lehet, hogy törölték, vagy privát receptről van szó.</p>
      <Link to="/" className="btn btn-primary btn-sm">
        Vissza a receptekhez
      </Link>
    </div>
  ),
  component: RecipeDetailPage,
})

function RecipeDetailPage() {
  const { recipe: initialRecipe } = Route.useLoaderData()
  primeRecipeDetailCache(initialRecipe)
  const [recipe, setRecipe] = useState<RecipeDetailDto>(initialRecipe)

  useEffect(() => {
    setRecipe(initialRecipe)
  }, [initialRecipe])

  return (
    <div className="page-stack">
      <div>
        <Link to="/" className="back-link">
          <ArrowLeft size={15} /> Vissza a receptekhez
        </Link>
      </div>

      <RecipeDetailView recipe={recipe} onRecipeUpdated={setRecipe} />
    </div>
  )
}
