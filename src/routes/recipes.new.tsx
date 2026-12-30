import { createFileRoute, redirect } from '@tanstack/react-router'
import { RecipeForm } from '~/components/RecipeForm'
import { getCachedTaxonomyOptions, primeTaxonomyOptionsCache } from '~/lib/clientCache'

export const Route = createFileRoute('/recipes/new')({
  beforeLoad: ({ context }) => {
    if (!context.auth.user) {
      throw redirect({ to: '/login', search: { returnTo: '/recipes/new' } })
    }
    return { user: context.auth.user }
  },
  loader: async () => {
    return getCachedTaxonomyOptions()
  },
  head: () => ({ meta: [{ title: 'Új recept — Receptesch' }] }),
  component: NewRecipePage,
})

function NewRecipePage() {
  const { categories, tags } = Route.useLoaderData()
  primeTaxonomyOptionsCache({ categories, tags })
  return <RecipeForm categories={categories} tags={tags} />
}
