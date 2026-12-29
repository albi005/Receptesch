import { createFileRoute, redirect } from '@tanstack/react-router'
import { RecipeForm } from '~/components/RecipeForm'
import { getAuthStateFn } from '~/server/auth.functions'
import { listCategoriesFn, listTagsFn } from '~/server/taxonomy.functions'

export const Route = createFileRoute('/recipes/new')({
  beforeLoad: async () => {
    const auth = await getAuthStateFn()
    if (!auth.user) {
      throw redirect({ to: '/login', search: { returnTo: '/recipes/new' } })
    }
    return { user: auth.user }
  },
  loader: async () => {
    const [categories, tags] = await Promise.all([
      listCategoriesFn({ data: {} }),
      listTagsFn({ data: {} }),
    ])
    return { categories, tags }
  },
  head: () => ({ meta: [{ title: 'Új recept — Receptesch' }] }),
  component: NewRecipePage,
})

function NewRecipePage() {
  const { categories, tags } = Route.useLoaderData()
  return <RecipeForm categories={categories} tags={tags} />
}
