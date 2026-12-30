import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { namedItemSchema } from '~/lib/schemas'
import type { CategoryDto, RecipeCategoryRef, RecipeTagRef, TagDto } from '~/lib/types'
import { getCurrentUser, requireAdmin } from './auth'
import {
  createCategory,
  createTag,
  deleteCategory,
  deleteTag,
  listCategories,
  listTags,
  listTaxonomyOptions,
  updateCategory,
  updateTag,
} from './taxonomy'

export const getTaxonomyFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<{ categories: CategoryDto[]; tags: TagDto[] }> => {
    const viewer = await getCurrentUser()
    const [categories, tags] = await Promise.all([listCategories(viewer), listTags(viewer)])
    return { categories, tags }
  },
)

export const getTaxonomyOptionsFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<{ categories: RecipeCategoryRef[]; tags: RecipeTagRef[] }> => {
    return listTaxonomyOptions()
  },
)

export const listCategoriesFn = createServerFn({ method: 'GET' })
  .validator(z.object({ includePrivateAll: z.boolean().optional() }).optional())
  .handler(async ({ data }): Promise<CategoryDto[]> => {
    const viewer = await getCurrentUser()
    const includeAll = Boolean(data?.includePrivateAll && viewer?.role === 'ADMIN')
    return listCategories(viewer, { includePrivateAll: includeAll })
  })

export const listTagsFn = createServerFn({ method: 'GET' })
  .validator(z.object({ includePrivateAll: z.boolean().optional() }).optional())
  .handler(async ({ data }): Promise<TagDto[]> => {
    const viewer = await getCurrentUser()
    const includeAll = Boolean(data?.includePrivateAll && viewer?.role === 'ADMIN')
    return listTags(viewer, { includePrivateAll: includeAll })
  })

export const createCategoryFn = createServerFn({ method: 'POST' })
  .validator(namedItemSchema)
  .handler(async ({ data }): Promise<CategoryDto> => {
    await requireAdmin()
    return createCategory(data.name)
  })

export const updateCategoryFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive(), name: namedItemSchema.shape.name }))
  .handler(async ({ data }): Promise<CategoryDto> => {
    await requireAdmin()
    return updateCategory(data.id, data.name)
  })

export const deleteCategoryFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      id: z.number().int().positive(),
      replacementCategoryId: z.number().int().positive().optional(),
    }),
  )
  .handler(async ({ data }): Promise<{ ok: true }> => {
    await requireAdmin()
    await deleteCategory(data.id, data.replacementCategoryId)
    return { ok: true }
  })

export const createTagFn = createServerFn({ method: 'POST' })
  .validator(namedItemSchema)
  .handler(async ({ data }): Promise<TagDto> => {
    await requireAdmin()
    return createTag(data.name)
  })

export const updateTagFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive(), name: namedItemSchema.shape.name }))
  .handler(async ({ data }): Promise<TagDto> => {
    await requireAdmin()
    return updateTag(data.id, data.name)
  })

export const deleteTagFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive() }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    await requireAdmin()
    await deleteTag(data.id)
    return { ok: true }
  })
