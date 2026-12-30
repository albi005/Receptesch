import { createFileRoute, Link, notFound, redirect } from '@tanstack/react-router'
import { RecipeForm } from '~/components/RecipeForm'
import {
  getCachedRecipeEditData,
  primeRecipeDetailCache,
  primeTaxonomyOptionsCache,
} from '~/lib/clientCache'

export const Route = createFileRoute('/recipes/$id_/edit')({
  beforeLoad: ({ context, params }) => {
    if (!context.auth.user) {
      throw redirect({ to: '/login', search: { returnTo: `/recipes/${params.id}/edit` } })
    }
    return { user: context.auth.user }
  },
  loader: async ({ params, context }) => {
    const numericId = Number(params.id)
    if (!Number.isInteger(numericId) || numericId <= 0) {
      throw notFound()
    }
    const { categories, tags, recipe } = await getCachedRecipeEditData(numericId)
    if (!recipe) {
      throw notFound()
    }
    const canModify =
      context.user.role === 'ADMIN' || recipe.author.id === context.user.id
    return { categories, tags, recipe, canModify }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData?.recipe
          ? `Szerkesztés: ${loaderData.recipe.title} — Receptesch`
          : 'Recept szerkesztése — Receptesch',
      },
    ],
  }),
  component: EditRecipePage,
})

function EditRecipePage() {
  const { categories, tags, recipe, canModify } = Route.useLoaderData()
  primeTaxonomyOptionsCache({ categories, tags })
  primeRecipeDetailCache(recipe)
  if (!canModify) {
    return (
      <div className="state-box">
        <p>Csak a saját receptjeidet szerkesztheted.</p>
        <Link to="/recipes/$id" params={{ id: String(recipe.id) }} className="btn btn-outline btn-sm">
          Vissza a recepthez
        </Link>
      </div>
    )
  }
  return <RecipeForm categories={categories} tags={tags} existingRecipe={recipe} />
}
