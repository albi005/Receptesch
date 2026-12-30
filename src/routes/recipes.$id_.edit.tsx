import { createFileRoute, Link, notFound, redirect } from '@tanstack/react-router'
import { RecipeForm } from '~/components/RecipeForm'
import { getAuthStateFn } from '~/server/auth.functions'
import { getRecipeByIdFn } from '~/server/recipes.functions'
import { listCategoriesFn, listTagsFn } from '~/server/taxonomy.functions'

export const Route = createFileRoute('/recipes/$id_/edit')({
  beforeLoad: async ({ params }) => {
    const auth = await getAuthStateFn()
    if (!auth.user) {
      throw redirect({ to: '/login', search: { returnTo: `/recipes/${params.id}/edit` } })
    }
    return { user: auth.user }
  },
  loader: async ({ params, context }) => {
    const numericId = Number(params.id)
    if (!Number.isInteger(numericId) || numericId <= 0) {
      throw notFound()
    }
    const [categories, tags, recipe] = await Promise.all([
      listCategoriesFn({ data: {} }),
      listTagsFn({ data: {} }),
      getRecipeByIdFn({ data: { id: numericId } }),
    ])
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
