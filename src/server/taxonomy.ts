import { and, count, eq, ne, or, type SQL } from 'drizzle-orm'
import { categories, db, recipes, recipeTags, tags } from '~/db'
import { namedItemSchema } from '~/lib/schemas'
import { compareHu, toSlug } from '~/lib/slug'
import type { CategoryDto, RecipeCategoryRef, RecipeTagRef, TagDto, UserDto } from '~/lib/types'
import { AppError } from './errors'

export interface ListTaxonomyOptions {
  includePrivateAll?: boolean
}

export async function listTaxonomyOptions(): Promise<{
  categories: RecipeCategoryRef[]
  tags: RecipeTagRef[]
}> {
  const [catRows, tagRows] = await Promise.all([
    db.select({ id: categories.id, name: categories.name, slug: categories.slug }).from(categories),
    db.select({ id: tags.id, name: tags.name, slug: tags.slug }).from(tags),
  ])

  return {
    categories: catRows.sort((a, b) => compareHu(a.name, b.name) || a.id - b.id),
    tags: tagRows.sort((a, b) => compareHu(a.name, b.name) || a.id - b.id),
  }
}

function buildRecipeVisibilityCondition(viewer: UserDto | null): SQL {
  if (!viewer) {
    return eq(recipes.isPrivate, false)
  }
  return or(eq(recipes.isPrivate, false), eq(recipes.authorId, viewer.id))!
}

function parseName(rawName: string): string {
  if (typeof rawName !== 'string') {
    throw new AppError(400, 'A név megadása kötelező.')
  }
  const parsed = namedItemSchema.safeParse({ name: rawName })
  if (!parsed.success) {
    throw new AppError(400, parsed.error.issues[0]?.message ?? 'Érvénytelen név.')
  }
  return parsed.data.name
}

function resolveIncludePrivateAll(options?: ListTaxonomyOptions | boolean): boolean {
  if (typeof options === 'boolean') return options
  return Boolean(options?.includePrivateAll)
}

export async function listCategories(
  viewer?: UserDto | null,
  options?: ListTaxonomyOptions | boolean,
): Promise<CategoryDto[]> {
  const includePrivateAll = resolveIncludePrivateAll(options)
  const visibility = includePrivateAll
    ? undefined
    : buildRecipeVisibilityCondition(viewer ?? null)

  const recipeJoin = visibility
    ? and(eq(recipes.categoryId, categories.id), visibility)!
    : eq(recipes.categoryId, categories.id)

  const rows = await db
    .select({
      id: categories.id,
      name: categories.name,
      slug: categories.slug,
      recipeCount: count(recipes.id),
    })
    .from(categories)
    .leftJoin(recipes, recipeJoin)
    .groupBy(categories.id, categories.name, categories.slug)

  return rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      recipeCount: Number(row.recipeCount),
    }))
    .sort((a, b) => compareHu(a.name, b.name) || a.id - b.id)
}

export async function createCategory(name: string): Promise<CategoryDto> {
  const trimmedName = parseName(name)
  const slug = toSlug(trimmedName)

  const [existing] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.slug, slug))
    .limit(1)
  if (existing) {
    throw new AppError(409, 'Ez a kategória már létezik.')
  }

  const [created] = await db
    .insert(categories)
    .values({ name: trimmedName, slug })
    .returning()

  return {
    id: created.id,
    name: created.name,
    slug: created.slug,
    recipeCount: 0,
  }
}

export async function updateCategory(id: number, name: string): Promise<CategoryDto> {
  const trimmedName = parseName(name)
  const slug = toSlug(trimmedName)

  const [category] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, id))
    .limit(1)
  if (!category) {
    throw new AppError(404, 'A kategória nem található.')
  }

  const [conflict] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.slug, slug), ne(categories.id, id)))
    .limit(1)
  if (conflict) {
    throw new AppError(409, 'Ez a kategória már létezik.')
  }

  const [updated] = await db
    .update(categories)
    .set({ name: trimmedName, slug })
    .where(eq(categories.id, id))
    .returning()

  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(recipes)
    .where(eq(recipes.categoryId, id))

  return {
    id: updated.id,
    name: updated.name,
    slug: updated.slug,
    recipeCount: Number(cnt),
  }
}

export async function deleteCategory(
  id: number,
  replacementCategoryId?: number | null,
): Promise<void> {
  const [category] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, id))
    .limit(1)
  if (!category) {
    throw new AppError(404, 'A kategória nem található.')
  }

  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(recipes)
    .where(eq(recipes.categoryId, id))
  const recipeCount = Number(cnt)

  if (recipeCount > 0) {
    if (replacementCategoryId == null) {
      throw new AppError(
        409,
        'A kategóriához még tartoznak receptek. Adj meg egy helyettesítő kategóriát a törléshez.',
      )
    }
    if (replacementCategoryId === id) {
      throw new AppError(
        400,
        'A helyettesítő kategória nem egyezhet meg a törlendő kategóriával.',
      )
    }
    const [replacement] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, replacementCategoryId))
      .limit(1)
    if (!replacement) {
      throw new AppError(404, 'A helyettesítő kategória nem található.')
    }

    await db.transaction(async (tx) => {
      await tx
        .update(recipes)
        .set({ categoryId: replacementCategoryId })
        .where(eq(recipes.categoryId, id))
      await tx.delete(categories).where(eq(categories.id, id))
    })
    return
  }

  await db.delete(categories).where(eq(categories.id, id))
}

export async function listTags(
  viewer?: UserDto | null,
  options?: ListTaxonomyOptions | boolean,
): Promise<TagDto[]> {
  const includePrivateAll = resolveIncludePrivateAll(options)
  const visibility = includePrivateAll
    ? undefined
    : buildRecipeVisibilityCondition(viewer ?? null)

  const recipeJoin = visibility
    ? and(eq(recipeTags.recipeId, recipes.id), visibility)!
    : eq(recipeTags.recipeId, recipes.id)

  const rows = await db
    .select({
      id: tags.id,
      name: tags.name,
      slug: tags.slug,
      recipeCount: count(recipes.id),
    })
    .from(tags)
    .leftJoin(recipeTags, eq(recipeTags.tagId, tags.id))
    .leftJoin(recipes, recipeJoin)
    .groupBy(tags.id, tags.name, tags.slug)

  return rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      recipeCount: Number(row.recipeCount),
    }))
    .sort((a, b) => compareHu(a.name, b.name) || a.id - b.id)
}

export async function createTag(name: string): Promise<TagDto> {
  const trimmedName = parseName(name)
  const slug = toSlug(trimmedName)

  const [existing] = await db
    .select({ id: tags.id })
    .from(tags)
    .where(eq(tags.slug, slug))
    .limit(1)
  if (existing) {
    throw new AppError(409, 'Ez a címke már létezik.')
  }

  const [created] = await db
    .insert(tags)
    .values({ name: trimmedName, slug })
    .returning()

  return {
    id: created.id,
    name: created.name,
    slug: created.slug,
    recipeCount: 0,
  }
}

export async function updateTag(id: number, name: string): Promise<TagDto> {
  const trimmedName = parseName(name)
  const slug = toSlug(trimmedName)

  const [tag] = await db
    .select({ id: tags.id })
    .from(tags)
    .where(eq(tags.id, id))
    .limit(1)
  if (!tag) {
    throw new AppError(404, 'A címke nem található.')
  }

  const [conflict] = await db
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.slug, slug), ne(tags.id, id)))
    .limit(1)
  if (conflict) {
    throw new AppError(409, 'Ez a címke már létezik.')
  }

  const [updated] = await db
    .update(tags)
    .set({ name: trimmedName, slug })
    .where(eq(tags.id, id))
    .returning()

  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(recipeTags)
    .where(eq(recipeTags.tagId, id))

  return {
    id: updated.id,
    name: updated.name,
    slug: updated.slug,
    recipeCount: Number(cnt),
  }
}

export async function deleteTag(id: number): Promise<void> {
  const [tag] = await db
    .select({ id: tags.id })
    .from(tags)
    .where(eq(tags.id, id))
    .limit(1)
  if (!tag) {
    throw new AppError(404, 'A címke nem található.')
  }

  await db.transaction(async (tx) => {
    await tx.delete(recipeTags).where(eq(recipeTags.tagId, id))
    await tx.delete(tags).where(eq(tags.id, id))
  })
}
