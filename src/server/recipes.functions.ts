import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  DIFFICULTY_VALUES,
  recipeCreateUpdateSchema,
  recipeSearchSchema,
} from '~/lib/schemas'
import type {
  PageResponse,
  RecipeCategoryRef,
  RecipeDetailDto,
  RecipeSummaryDto,
  RecipeTagRef,
  StarStatusResponse,
} from '~/lib/types'
import { getCurrentUser, requireUser } from './auth'
import { listTaxonomyOptions } from './taxonomy'
import {
  createRecipe,
  deleteRecipe,
  forkRecipe,
  getRandomRecipe,
  getRecipeById,
  searchRecipes,
  setRecipePrivacy,
  starRecipe,
  unstarRecipe,
  updateRecipe,
} from './recipes'

export const searchRecipesFn = createServerFn({ method: 'GET' })
  .validator(recipeSearchSchema.partial())
  .handler(async ({ data }): Promise<PageResponse<RecipeSummaryDto>> => {
    const viewer = await getCurrentUser()
    return searchRecipes(data, viewer)
  })

export const getToplistFn = createServerFn({ method: 'GET' })
  .validator(z.object({ page: z.number().int().min(0).default(0), size: z.number().int().min(1).max(50).default(12) }))
  .handler(async ({ data }): Promise<PageResponse<RecipeSummaryDto>> => {
    const viewer = await getCurrentUser()
    return searchRecipes({ sort: 'MOST_STARRED', visibility: 'PUBLIC', page: data.page, size: data.size }, viewer)
  })

export const getRecentFn = createServerFn({ method: 'GET' })
  .validator(z.object({ page: z.number().int().min(0).default(0), size: z.number().int().min(1).max(50).default(12) }))
  .handler(async ({ data }): Promise<PageResponse<RecipeSummaryDto>> => {
    const viewer = await getCurrentUser()
    return searchRecipes({ sort: 'NEWEST', visibility: 'PUBLIC', page: data.page, size: data.size }, viewer)
  })

export const getRandomRecipeFn = createServerFn({ method: 'GET' })
  .validator(
    z.object({
      categoryId: z.number().int().positive().optional(),
      difficulty: z.enum(DIFFICULTY_VALUES).optional(),
      maxTotalTimeMin: z.number().int().positive().optional(),
      excludeId: z.number().int().positive().optional(),
    }),
  )
  .handler(async ({ data }): Promise<RecipeDetailDto | null> => {
    const viewer = await getCurrentUser()
    try {
      return await getRandomRecipe(data, viewer)
    } catch {
      return null
    }
  })

export const getRecipeByIdFn = createServerFn({ method: 'GET' })
  .validator(z.object({ id: z.number().int().positive() }))
  .handler(async ({ data }): Promise<RecipeDetailDto | null> => {
    const viewer = await getCurrentUser()
    try {
      return await getRecipeById(data.id, viewer)
    } catch {
      return null
    }
  })

export const getRecipeEditDataFn = createServerFn({ method: 'GET' })
  .validator(z.object({ id: z.number().int().positive() }))
  .handler(
    async ({
      data,
    }): Promise<{
      categories: RecipeCategoryRef[]
      tags: RecipeTagRef[]
      recipe: RecipeDetailDto | null
    }> => {
      const viewer = await getCurrentUser()
      const [taxonomy, recipe] = await Promise.all([
        listTaxonomyOptions(),
        getRecipeById(data.id, viewer).catch(() => null),
      ])
      return {
        categories: taxonomy.categories,
        tags: taxonomy.tags,
        recipe,
      }
    },
  )

export const createRecipeFn = createServerFn({ method: 'POST' })
  .validator(recipeCreateUpdateSchema)
  .handler(async ({ data }): Promise<RecipeDetailDto> => {
    const user = await requireUser()
    return createRecipe(data, user)
  })

export const updateRecipeFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive(), payload: recipeCreateUpdateSchema }))
  .handler(async ({ data }): Promise<RecipeDetailDto> => {
    const user = await requireUser()
    return updateRecipe(data.id, data.payload, user)
  })

export const setRecipePrivacyFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive(), isPrivate: z.boolean() }))
  .handler(async ({ data }): Promise<RecipeDetailDto> => {
    const user = await requireUser()
    return setRecipePrivacy(data.id, data.isPrivate, user)
  })

export const deleteRecipeFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive() }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const user = await requireUser()
    await deleteRecipe(data.id, user)
    return { ok: true }
  })

export const forkRecipeFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive() }))
  .handler(async ({ data }): Promise<RecipeDetailDto> => {
    const user = await requireUser()
    return forkRecipe(data.id, user)
  })

export const toggleStarFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive(), star: z.boolean() }))
  .handler(async ({ data }): Promise<StarStatusResponse> => {
    const user = await requireUser()
    return data.star ? starRecipe(data.id, user) : unstarRecipe(data.id, user)
  })
