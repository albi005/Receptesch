import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import {
  categories,
  db,
  recipeIngredients,
  recipes,
  recipeSources,
  recipeStars,
  recipeStepDependencies,
  recipeStepIngredients,
  recipeSteps,
  recipeTags,
  tags,
  users,
} from '~/db'
import { validateStepDag } from '~/lib/dag'
import {
  recipeCreateUpdateSchema,
  recipeSearchSchema,
  type RecipeCreateUpdateInput,
  type RecipeSearchInput,
} from '~/lib/schemas'
import { compareHu, escapeLikePattern } from '~/lib/slug'
import type {
  Difficulty,
  PageResponse,
  RecipeDetailDto,
  RecipeSummaryDto,
  StarStatusResponse,
  UserDto,
} from '~/lib/types'
import { AppError } from './errors'
import { copyStoredImage, deleteStoredImage, toPublicImageUrl } from './uploads'

/**
 * Visibility predicate:
 * - Anonymous users see only public recipes (`is_private = false`).
 * - Signed-in users see public recipes OR their own private recipes.
 * - Admins see public recipes + their own private recipes in general browsing,
 *   and can access any recipe by ID when moderating.
 */
function buildVisibilityCondition(viewer: UserDto | null, visibility: 'ALL' | 'PUBLIC' | 'PRIVATE'): SQL {
  if (visibility === 'PUBLIC') {
    return eq(recipes.isPrivate, false)
  }
  if (visibility === 'PRIVATE') {
    if (!viewer) {
      throw new AppError(401, 'A privát receptek megtekintéséhez bejelentkezés szükséges.')
    }
    return and(eq(recipes.isPrivate, true), eq(recipes.authorId, viewer.id))!
  }
  if (!viewer) {
    return eq(recipes.isPrivate, false)
  }
  return or(eq(recipes.isPrivate, false), eq(recipes.authorId, viewer.id))!
}

export function canViewRecipe(
  recipe: { isPrivate: boolean; authorId: number },
  viewer: UserDto | null,
): boolean {
  if (!recipe.isPrivate) return true
  if (!viewer) return false
  return viewer.role === 'ADMIN' || viewer.id === recipe.authorId
}

export function canModifyRecipe(
  recipe: { authorId: number },
  user: UserDto,
): boolean {
  return user.role === 'ADMIN' || recipe.authorId === user.id
}

function buildFilterConditions(
  filter: RecipeSearchInput & { excludeId?: number },
  viewer: UserDto | null,
): SQL[] {
  const conditions: SQL[] = [buildVisibilityCondition(viewer, filter.visibility)]

  if (filter.starredOnly) {
    if (!viewer) {
      throw new AppError(401, 'A kedvenc receptek szűréséhez bejelentkezés szükséges.')
    }
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(recipeStars)
          .where(
            and(eq(recipeStars.recipeId, recipes.id), eq(recipeStars.userId, viewer.id)),
          ),
      ),
    )
  }

  const trimmedQuery = filter.q?.trim()
  if (trimmedQuery) {
    const pattern = `%${escapeLikePattern(trimmedQuery)}%`
    conditions.push(
      or(
        ilike(recipes.title, pattern),
        ilike(recipes.description, pattern),
        exists(
          db
            .select({ one: sql`1` })
            .from(recipeIngredients)
            .where(
              and(
                eq(recipeIngredients.recipeId, recipes.id),
                ilike(recipeIngredients.name, pattern),
              ),
            ),
        ),
        exists(
          db
            .select({ one: sql`1` })
            .from(recipeSources)
            .where(
              and(
                eq(recipeSources.recipeId, recipes.id),
                or(ilike(recipeSources.label, pattern), ilike(recipeSources.url, pattern)),
              ),
            ),
        ),
      )!,
    )
  }

  if (filter.categoryId) {
    conditions.push(eq(recipes.categoryId, filter.categoryId))
  }

  const distinctTags = [...new Set(filter.tagIds ?? [])]
  if (distinctTags.length > 0) {
    if (filter.tagMode === 'OR') {
      conditions.push(
        exists(
          db
            .select({ one: sql`1` })
            .from(recipeTags)
            .where(
              and(
                eq(recipeTags.recipeId, recipes.id),
                inArray(recipeTags.tagId, distinctTags),
              ),
            ),
        ),
      )
    } else {
      for (const tagId of distinctTags) {
        conditions.push(
          exists(
            db
              .select({ one: sql`1` })
              .from(recipeTags)
              .where(and(eq(recipeTags.recipeId, recipes.id), eq(recipeTags.tagId, tagId))),
          ),
        )
      }
    }
  }

  if (filter.difficulty) {
    conditions.push(eq(recipes.difficulty, filter.difficulty))
  }

  if (filter.maxTotalTimeMin != null) {
    conditions.push(lte(sql`${recipes.prepTimeMin} + ${recipes.cookTimeMin}`, filter.maxTotalTimeMin))
  }

  if (filter.authorId) {
    conditions.push(eq(recipes.authorId, filter.authorId))
  }

  if (filter.excludeId) {
    conditions.push(ne(recipes.id, filter.excludeId))
  }

  return conditions
}

/**
 * Hydrates recipe summaries in constant number of SQL queries (zero N+1):
 * 1 query for recipes+category+author, 1 for tags, 1 for star counts,
 * 1 for starredByMe (if signed in), 1 for hasFlowchart.
 */
async function hydrateSummaries(
  recipeIds: number[],
  viewer: UserDto | null,
): Promise<RecipeSummaryDto[]> {
  if (recipeIds.length === 0) return []

  const [baseRows, tagRows, starCountRows, starredRows, flowchartRows] = await Promise.all([
    db
      .select({
        recipe: recipes,
        category: categories,
        author: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        },
      })
      .from(recipes)
      .innerJoin(categories, eq(recipes.categoryId, categories.id))
      .innerJoin(users, eq(recipes.authorId, users.id))
      .where(inArray(recipes.id, recipeIds)),

    db
      .select({
        recipeId: recipeTags.recipeId,
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
      })
      .from(recipeTags)
      .innerJoin(tags, eq(recipeTags.tagId, tags.id))
      .where(inArray(recipeTags.recipeId, recipeIds)),

    db
      .select({
        recipeId: recipeStars.recipeId,
        cnt: count(),
      })
      .from(recipeStars)
      .where(inArray(recipeStars.recipeId, recipeIds))
      .groupBy(recipeStars.recipeId),

    viewer
      ? db
          .select({ recipeId: recipeStars.recipeId })
          .from(recipeStars)
          .where(
            and(
              eq(recipeStars.userId, viewer.id),
              inArray(recipeStars.recipeId, recipeIds),
            ),
          )
      : Promise.resolve([]),

    db
      .selectDistinct({ recipeId: recipeSteps.recipeId })
      .from(recipeSteps)
      .where(inArray(recipeSteps.recipeId, recipeIds)),
  ])

  const tagsByRecipe = new Map<number, Array<{ id: number; name: string; slug: string }>>()
  for (const row of tagRows) {
    const list = tagsByRecipe.get(row.recipeId) ?? []
    list.push({ id: row.id, name: row.name, slug: row.slug })
    tagsByRecipe.set(row.recipeId, list)
  }

  const starsByRecipe = new Map<number, number>(starCountRows.map((r) => [r.recipeId, Number(r.cnt)]))
  const starredSet = new Set(starredRows.map((r) => r.recipeId))
  const flowchartSet = new Set(flowchartRows.map((r) => r.recipeId))
  const baseById = new Map(baseRows.map((r) => [r.recipe.id, r]))

  return recipeIds
    .map((id) => baseById.get(id))
    .filter((r): r is NonNullable<typeof r> => r != null)
    .map(({ recipe, category, author }) => ({
      id: recipe.id,
      title: recipe.title,
      description: recipe.description,
      baseServings: recipe.baseServings,
      prepTimeMin: recipe.prepTimeMin,
      cookTimeMin: recipe.cookTimeMin,
      totalTimeMin: recipe.prepTimeMin + recipe.cookTimeMin,
      difficulty: recipe.difficulty,
      imageUrl: toPublicImageUrl(recipe.imageFilename),
      isPrivate: recipe.isPrivate,
      category: { id: category.id, name: category.name, slug: category.slug },
      tags: (tagsByRecipe.get(recipe.id) ?? []).sort((a, b) => compareHu(a.name, b.name)),
      author,
      starCount: starsByRecipe.get(recipe.id) ?? 0,
      starredByMe: starredSet.has(recipe.id),
      hasFlowchart: flowchartSet.has(recipe.id),
      createdAt: recipe.createdAt.toISOString(),
      updatedAt: recipe.updatedAt.toISOString(),
    }))
}

export async function searchRecipes(
  rawInput: Partial<RecipeSearchInput>,
  viewer: UserDto | null,
): Promise<PageResponse<RecipeSummaryDto>> {
  const input = recipeSearchSchema.parse(rawInput)
  const conditions = buildFilterConditions(input, viewer)
  const whereClause = and(...conditions)

  const [{ total }] = await db
    .select({ total: count() })
    .from(recipes)
    .where(whereClause)

  const totalElements = Number(total)
  const totalPages = totalElements === 0 ? 0 : Math.ceil(totalElements / input.size)
  const offset = input.page * input.size

  if (totalElements === 0 || offset >= totalElements) {
    return {
      items: [],
      page: input.page,
      size: input.size,
      totalElements,
      totalPages,
    }
  }

  let pageIds: number[]

  if (input.sort === 'TITLE_ASC') {
    // Project only lightweight (id, title) pairs for exact Hungarian collation without hydrating full entities
    const rows = await db
      .select({ id: recipes.id, title: recipes.title })
      .from(recipes)
      .where(whereClause)
    rows.sort((a, b) => compareHu(a.title, b.title) || b.id - a.id)
    pageIds = rows.slice(offset, offset + input.size).map((r) => r.id)
  } else if (input.sort === 'MOST_STARRED') {
    const starCountExpr = sql<number>`(SELECT COUNT(*) FROM recipe_stars rs WHERE rs.recipe_id = ${recipes.id})`
    const rows = await db
      .select({ id: recipes.id })
      .from(recipes)
      .where(whereClause)
      .orderBy(desc(starCountExpr), desc(recipes.createdAt), desc(recipes.id))
      .limit(input.size)
      .offset(offset)
    pageIds = rows.map((r) => r.id)
  } else if (input.sort === 'FASTEST') {
    const rows = await db
      .select({ id: recipes.id })
      .from(recipes)
      .where(whereClause)
      .orderBy(
        asc(sql`${recipes.prepTimeMin} + ${recipes.cookTimeMin}`),
        desc(recipes.createdAt),
        desc(recipes.id),
      )
      .limit(input.size)
      .offset(offset)
    pageIds = rows.map((r) => r.id)
  } else {
    const rows = await db
      .select({ id: recipes.id })
      .from(recipes)
      .where(whereClause)
      .orderBy(desc(recipes.createdAt), desc(recipes.id))
      .limit(input.size)
      .offset(offset)
    pageIds = rows.map((r) => r.id)
  }

  const items = await hydrateSummaries(pageIds, viewer)
  return {
    items,
    page: input.page,
    size: input.size,
    totalElements,
    totalPages,
  }
}

export async function getRecipeById(
  id: number,
  viewer: UserDto | null,
): Promise<RecipeDetailDto> {
  const rows = await db
    .select({
      recipe: recipes,
      category: categories,
      author: {
        id: users.id,
        username: users.username,
        displayName: users.displayName,
      },
    })
    .from(recipes)
    .innerJoin(categories, eq(recipes.categoryId, categories.id))
    .innerJoin(users, eq(recipes.authorId, users.id))
    .where(eq(recipes.id, id))
    .limit(1)

  const hit = rows[0]
  if (!hit || !canViewRecipe(hit.recipe, viewer)) {
    throw new AppError(404, 'A recept nem található.')
  }

  const [tagRows, sourceRows, ingredientRows, stepRows, starCountRows, starredRows, forkedFromRows] =
    await Promise.all([
      db
        .select({ id: tags.id, name: tags.name, slug: tags.slug })
        .from(recipeTags)
        .innerJoin(tags, eq(recipeTags.tagId, tags.id))
        .where(eq(recipeTags.recipeId, id)),

      db
        .select()
        .from(recipeSources)
        .where(eq(recipeSources.recipeId, id))
        .orderBy(asc(recipeSources.sortOrder), asc(recipeSources.id)),

      db
        .select()
        .from(recipeIngredients)
        .where(eq(recipeIngredients.recipeId, id))
        .orderBy(asc(recipeIngredients.sortOrder), asc(recipeIngredients.id)),

      db
        .select()
        .from(recipeSteps)
        .where(eq(recipeSteps.recipeId, id))
        .orderBy(asc(recipeSteps.stepNumber)),

      db
        .select({ cnt: count() })
        .from(recipeStars)
        .where(eq(recipeStars.recipeId, id)),

      viewer
        ? db
            .select({ recipeId: recipeStars.recipeId })
            .from(recipeStars)
            .where(and(eq(recipeStars.userId, viewer.id), eq(recipeStars.recipeId, id)))
            .limit(1)
        : Promise.resolve([]),

      hit.recipe.forkedFromId
        ? db
            .select({
              id: recipes.id,
              title: recipes.title,
              isPrivate: recipes.isPrivate,
              authorId: recipes.authorId,
              authorDisplayName: users.displayName,
            })
            .from(recipes)
            .innerJoin(users, eq(recipes.authorId, users.id))
            .where(eq(recipes.id, hit.recipe.forkedFromId))
            .limit(1)
        : Promise.resolve([]),
    ])

  const stepIds = stepRows.map((s) => s.id)
  const [depRows, stepIngRows] =
    stepIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(recipeStepDependencies)
            .where(inArray(recipeStepDependencies.stepId, stepIds)),
          db
            .select()
            .from(recipeStepIngredients)
            .where(inArray(recipeStepIngredients.stepId, stepIds)),
        ])
      : [[], []]

  const stepNumById = new Map(stepRows.map((s) => [s.id, s.stepNumber]))
  const depsByStepId = new Map<number, number[]>()
  for (const dep of depRows) {
    const depNum = stepNumById.get(dep.dependsOnStepId)
    if (depNum == null) continue
    const list = depsByStepId.get(dep.stepId) ?? []
    list.push(depNum)
    depsByStepId.set(dep.stepId, list)
  }

  const ingIndexById = new Map(ingredientRows.map((ing, idx) => [ing.id, idx]))
  const ingsByStepId = new Map<
    number,
    Array<{ ingredientId: number; ingredientIndex: number; amount: number | null; note: string | null }>
  >()
  for (const link of stepIngRows) {
    const idx = ingIndexById.get(link.ingredientId)
    if (idx == null) continue
    const list = ingsByStepId.get(link.stepId) ?? []
    list.push({
      ingredientId: link.ingredientId,
      ingredientIndex: idx,
      amount: link.amount != null ? Number(link.amount) : null,
      note: link.note ?? null,
    })
    ingsByStepId.set(link.stepId, list)
  }

  const orig = forkedFromRows[0]
  const visibleOrig = orig && canViewRecipe(orig, viewer) ? orig : null

  return {
    id: hit.recipe.id,
    title: hit.recipe.title,
    description: hit.recipe.description,
    baseServings: hit.recipe.baseServings,
    prepTimeMin: hit.recipe.prepTimeMin,
    cookTimeMin: hit.recipe.cookTimeMin,
    totalTimeMin: hit.recipe.prepTimeMin + hit.recipe.cookTimeMin,
    difficulty: hit.recipe.difficulty,
    imageUrl: toPublicImageUrl(hit.recipe.imageFilename),
    isPrivate: hit.recipe.isPrivate,
    category: {
      id: hit.category.id,
      name: hit.category.name,
      slug: hit.category.slug,
    },
    tags: tagRows.sort((a, b) => compareHu(a.name, b.name)),
    author: hit.author,
    forkedFrom: visibleOrig
      ? {
          id: visibleOrig.id,
          title: visibleOrig.title,
          authorDisplayName: visibleOrig.authorDisplayName,
        }
      : null,
    starCount: Number(starCountRows[0]?.cnt ?? 0),
    starredByMe: starredRows.length > 0,
    sources: sourceRows.map((src) => ({
      id: src.id,
      label: src.label ?? null,
      url: src.url ?? null,
    })),
    ingredients: ingredientRows.map((ing) => ({
      id: ing.id,
      name: ing.name,
      amount: ing.amount != null ? Number(ing.amount) : null,
      unit: ing.unit,
      scalable: ing.scalable,
      note: ing.note ?? null,
    })),
    steps: stepRows.map((step) => ({
      stepNumber: step.stepNumber,
      title: step.title,
      description: step.description,
      durationMin: step.durationMin,
      dependsOn: (depsByStepId.get(step.id) ?? []).sort((a, b) => a - b),
      ingredients: (ingsByStepId.get(step.id) ?? []).sort(
        (a, b) => a.ingredientIndex - b.ingredientIndex,
      ),
    })),
    createdAt: hit.recipe.createdAt.toISOString(),
    updatedAt: hit.recipe.updatedAt.toISOString(),
  }
}

export async function getRandomRecipe(
  params: {
    categoryId?: number
    difficulty?: Difficulty
    maxTotalTimeMin?: number
    excludeId?: number
  },
  viewer: UserDto | null,
): Promise<RecipeDetailDto> {
  const baseFilter: RecipeSearchInput & { excludeId?: number } = {
    categoryId: params.categoryId,
    difficulty: params.difficulty,
    maxTotalTimeMin: params.maxTotalTimeMin,
    excludeId: params.excludeId,
    tagMode: 'AND',
    starredOnly: false,
    visibility: 'PUBLIC',
    sort: 'NEWEST',
    page: 0,
    size: 1,
  }

  let whereClause = and(...buildFilterConditions(baseFilter, viewer))
  let [{ total }] = await db.select({ total: count() }).from(recipes).where(whereClause)

  if (Number(total) === 0 && params.excludeId) {
    whereClause = and(...buildFilterConditions({ ...baseFilter, excludeId: undefined }, viewer))
    ;[{ total }] = await db.select({ total: count() }).from(recipes).where(whereClause)
  }

  const totalCount = Number(total)
  if (totalCount === 0) {
    throw new AppError(404, 'Nincs a szűrésnek megfelelő recept.')
  }

  const offset = Math.floor(Math.random() * totalCount)
  const [chosen] = await db
    .select({ id: recipes.id })
    .from(recipes)
    .where(whereClause)
    .orderBy(asc(recipes.id))
    .limit(1)
    .offset(offset)

  if (!chosen) throw new AppError(404, 'Nincs a szűrésnek megfelelő recept.')
  return getRecipeById(chosen.id, viewer)
}

function validateAndParseRecipeInput(raw: unknown): RecipeCreateUpdateInput {
  const parsed = recipeCreateUpdateSchema.safeParse(raw)
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path.join('.') || 'form'
      if (!fieldErrors[key]) fieldErrors[key] = issue.message
    }
    throw new AppError(400, parsed.error.issues[0]?.message ?? 'Érvénytelen bemeneti adatok.', fieldErrors)
  }
  try {
    validateStepDag(parsed.data.steps)
  } catch (err) {
    throw new AppError(400, err instanceof Error ? err.message : 'Érvénytelen lépés gráf.')
  }
  return parsed.data
}

async function validateTaxonomyRefs(categoryId: number, tagIds: number[]) {
  const [cat] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId)).limit(1)
  if (!cat) {
    throw new AppError(400, 'A megadott kategória nem létezik.')
  }

  const uniqueTags = [...new Set(tagIds)]
  if (uniqueTags.length > 0) {
    const foundTags = await db.select({ id: tags.id }).from(tags).where(inArray(tags.id, uniqueTags))
    if (foundTags.length !== uniqueTags.length) {
      throw new AppError(400, 'Egy vagy több megadott címke nem létezik.')
    }
  }
  return uniqueTags
}

async function insertChildren(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  recipeId: number,
  tagIds: number[],
  sources: RecipeCreateUpdateInput['sources'],
  ingredients: RecipeCreateUpdateInput['ingredients'],
  steps: RecipeCreateUpdateInput['steps'],
) {
  if (tagIds.length > 0) {
    await tx.insert(recipeTags).values(tagIds.map((tagId) => ({ recipeId, tagId })))
  }

  if (sources.length > 0) {
    await tx.insert(recipeSources).values(
      sources.map((src, idx) => ({
        recipeId,
        sortOrder: idx,
        label: src.label?.trim() || null,
        url: src.url?.trim() || null,
      })),
    )
  }

  let insertedIngredientIds: number[] = []
  if (ingredients.length > 0) {
    const insertedIngs = await tx
      .insert(recipeIngredients)
      .values(
        ingredients.map((ing, idx) => ({
          recipeId,
          sortOrder: idx,
          name: ing.name.trim(),
          amount:
            ing.unit === 'IZLES_SZERINT' || ing.amount == null ? null : String(ing.amount),
          unit: ing.unit,
          scalable: ing.unit === 'IZLES_SZERINT' ? false : ing.scalable,
          note: ing.note?.trim() || null,
        })),
      )
      .returning({ id: recipeIngredients.id, sortOrder: recipeIngredients.sortOrder })

    insertedIngredientIds = insertedIngs
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((r) => r.id)
  }

  if (steps.length > 0) {
    const sortedSteps = [...steps].sort((a, b) => a.stepNumber - b.stepNumber)
    const inserted = await tx
      .insert(recipeSteps)
      .values(
        sortedSteps.map((s) => ({
          recipeId,
          stepNumber: s.stepNumber,
          title: s.title.trim(),
          description: s.description.trim(),
          durationMin: s.durationMin,
        })),
      )
      .returning({ id: recipeSteps.id, stepNumber: recipeSteps.stepNumber })

    const idByNumber = new Map(inserted.map((r) => [r.stepNumber, r.id]))
    const depRows: Array<{ stepId: number; dependsOnStepId: number }> = []
    const stepIngLinkRows: Array<{
      stepId: number
      ingredientId: number
      amount: string | null
      note: string | null
    }> = []

    for (const step of sortedSteps) {
      const targetId = idByNumber.get(step.stepNumber)!
      for (const depNum of [...new Set(step.dependsOn)]) {
        const depId = idByNumber.get(depNum)
        if (depId) depRows.push({ stepId: targetId, dependsOnStepId: depId })
      }

      const seenIngIds = new Set<number>()
      for (const ingRef of step.ingredients ?? []) {
        const ingId = insertedIngredientIds[ingRef.ingredientIndex]
        if (!ingId || seenIngIds.has(ingId)) continue
        seenIngIds.add(ingId)
        stepIngLinkRows.push({
          stepId: targetId,
          ingredientId: ingId,
          amount: ingRef.amount != null ? String(ingRef.amount) : null,
          note: ingRef.note?.trim() || null,
        })
      }
    }
    if (depRows.length > 0) {
      await tx.insert(recipeStepDependencies).values(depRows)
    }
    if (stepIngLinkRows.length > 0) {
      await tx.insert(recipeStepIngredients).values(stepIngLinkRows)
    }
  }
}

export async function createRecipe(
  rawInput: unknown,
  author: UserDto,
  imageFilename?: string | null,
): Promise<RecipeDetailDto> {
  const input = validateAndParseRecipeInput(rawInput)
  const uniqueTags = await validateTaxonomyRefs(input.categoryId, input.tagIds)

  const recipeId = await db.transaction(async (tx) => {
    const now = new Date()
    const [created] = await tx
      .insert(recipes)
      .values({
        title: input.title,
        description: input.description,
        baseServings: input.baseServings,
        prepTimeMin: input.prepTimeMin,
        cookTimeMin: input.cookTimeMin,
        difficulty: input.difficulty,
        isPrivate: input.isPrivate,
        imageFilename: imageFilename ?? null,
        categoryId: input.categoryId,
        authorId: author.id,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: recipes.id })

    await insertChildren(tx, created.id, uniqueTags, input.sources, input.ingredients, input.steps)
    return created.id
  })

  return getRecipeById(recipeId, author)
}

export async function updateRecipe(
  id: number,
  rawInput: unknown,
  user: UserDto,
): Promise<RecipeDetailDto> {
  const [existing] = await db.select().from(recipes).where(eq(recipes.id, id)).limit(1)
  if (!existing) throw new AppError(404, 'A recept nem található.')
  if (!canModifyRecipe(existing, user)) {
    throw new AppError(403, 'Csak a recept szerzője vagy adminisztrátor módosíthatja ezt a receptet.')
  }

  const input = validateAndParseRecipeInput(rawInput)
  const uniqueTags = await validateTaxonomyRefs(input.categoryId, input.tagIds)

  await db.transaction(async (tx) => {
    await tx
      .update(recipes)
      .set({
        title: input.title,
        description: input.description,
        baseServings: input.baseServings,
        prepTimeMin: input.prepTimeMin,
        cookTimeMin: input.cookTimeMin,
        difficulty: input.difficulty,
        isPrivate: input.isPrivate,
        categoryId: input.categoryId,
        updatedAt: new Date(),
      })
      .where(eq(recipes.id, id))

    await tx.delete(recipeTags).where(eq(recipeTags.recipeId, id))
    await tx.delete(recipeSources).where(eq(recipeSources.recipeId, id))
    await tx.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, id))
    await tx.delete(recipeSteps).where(eq(recipeSteps.recipeId, id))

    await insertChildren(tx, id, uniqueTags, input.sources, input.ingredients, input.steps)
  })

  return getRecipeById(id, user)
}

export async function setRecipePrivacy(
  id: number,
  isPrivate: boolean,
  user: UserDto,
): Promise<RecipeDetailDto> {
  const [existing] = await db.select().from(recipes).where(eq(recipes.id, id)).limit(1)
  if (!existing) throw new AppError(404, 'A recept nem található.')
  if (!canModifyRecipe(existing, user)) {
    throw new AppError(403, 'Csak a recept szerzője vagy adminisztrátor módosíthatja ezt a receptet.')
  }

  await db
    .update(recipes)
    .set({ isPrivate, updatedAt: new Date() })
    .where(eq(recipes.id, id))

  return getRecipeById(id, user)
}

export async function deleteRecipeInternal(id: number): Promise<void> {
  const [existing] = await db
    .select({ id: recipes.id, imageFilename: recipes.imageFilename })
    .from(recipes)
    .where(eq(recipes.id, id))
    .limit(1)
  if (!existing) return

  await db.transaction(async (tx) => {
    await tx.update(recipes).set({ forkedFromId: null }).where(eq(recipes.forkedFromId, id))
    await tx.delete(recipes).where(eq(recipes.id, id))
  })

  // Delete image only AFTER DB transaction commits successfully
  await deleteStoredImage(existing.imageFilename)
}

export async function deleteRecipe(id: number, user: UserDto): Promise<void> {
  const [existing] = await db
    .select({ id: recipes.id, authorId: recipes.authorId })
    .from(recipes)
    .where(eq(recipes.id, id))
    .limit(1)
  if (!existing) throw new AppError(404, 'A recept nem található.')
  if (!canModifyRecipe(existing, user)) {
    throw new AppError(403, 'Csak a recept szerzője vagy adminisztrátor módosíthatja ezt a receptet.')
  }
  await deleteRecipeInternal(id)
}

export async function forkRecipe(id: number, user: UserDto): Promise<RecipeDetailDto> {
  const original = await getRecipeById(id, user)
  const [origRow] = await db
    .select({ imageFilename: recipes.imageFilename })
    .from(recipes)
    .where(eq(recipes.id, id))
    .limit(1)

  const suffix = ' (saját verzió)'
  const forkTitle = `${original.title.slice(0, 120 - suffix.length)}${suffix}`
  const copiedImage = await copyStoredImage(origRow?.imageFilename)

  try {
    const newId = await db.transaction(async (tx) => {
      const now = new Date()
      const [created] = await tx
        .insert(recipes)
        .values({
          title: forkTitle,
          description: original.description,
          baseServings: original.baseServings,
          prepTimeMin: original.prepTimeMin,
          cookTimeMin: original.cookTimeMin,
          difficulty: original.difficulty,
          isPrivate: original.isPrivate,
          imageFilename: copiedImage,
          categoryId: original.category.id,
          authorId: user.id,
          forkedFromId: original.id,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: recipes.id })

      await insertChildren(
        tx,
        created.id,
        original.tags.map((t) => t.id),
        original.sources.map((s) => ({
          label: s.label,
          url: s.url,
        })),
        original.ingredients.map((i) => ({
          name: i.name,
          amount: i.amount,
          unit: i.unit,
          scalable: i.scalable,
          note: i.note,
        })),
        original.steps.map((s) => ({
          stepNumber: s.stepNumber,
          title: s.title,
          description: s.description,
          durationMin: s.durationMin,
          dependsOn: s.dependsOn,
          ingredients: s.ingredients.map((i) => ({
            ingredientIndex: i.ingredientIndex,
            amount: i.amount,
            note: i.note,
          })),
        })),
      )
      return created.id
    })

    return getRecipeById(newId, user)
  } catch (err) {
    await deleteStoredImage(copiedImage)
    throw err
  }
}

export async function starRecipe(id: number, user: UserDto): Promise<StarStatusResponse> {
  const [existing] = await db
    .select({ id: recipes.id, isPrivate: recipes.isPrivate, authorId: recipes.authorId })
    .from(recipes)
    .where(eq(recipes.id, id))
    .limit(1)
  if (!existing || !canViewRecipe(existing, user)) {
    throw new AppError(404, 'A recept nem található.')
  }

  await db
    .insert(recipeStars)
    .values({ userId: user.id, recipeId: id })
    .onConflictDoNothing()

  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(recipeStars)
    .where(eq(recipeStars.recipeId, id))

  return { starred: true, starCount: Number(cnt) }
}

export async function unstarRecipe(id: number, user: UserDto): Promise<StarStatusResponse> {
  const [existing] = await db
    .select({ id: recipes.id, isPrivate: recipes.isPrivate, authorId: recipes.authorId })
    .from(recipes)
    .where(eq(recipes.id, id))
    .limit(1)
  if (!existing || !canViewRecipe(existing, user)) {
    throw new AppError(404, 'A recept nem található.')
  }

  await db
    .delete(recipeStars)
    .where(and(eq(recipeStars.userId, user.id), eq(recipeStars.recipeId, id)))

  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(recipeStars)
    .where(eq(recipeStars.recipeId, id))

  return { starred: false, starCount: Number(cnt) }
}

export async function setRecipeImage(
  id: number,
  newFilename: string | null,
  user: UserDto,
): Promise<{ imageUrl: string | null }> {
  const [existing] = await db
    .select({ id: recipes.id, authorId: recipes.authorId, imageFilename: recipes.imageFilename })
    .from(recipes)
    .where(eq(recipes.id, id))
    .limit(1)

  if (!existing) {
    if (newFilename) await deleteStoredImage(newFilename)
    throw new AppError(404, 'A recept nem található.')
  }
  if (!canModifyRecipe(existing, user)) {
    if (newFilename) await deleteStoredImage(newFilename)
    throw new AppError(403, 'Csak a recept szerzője vagy adminisztrátor módosíthatja ezt a receptet.')
  }

  try {
    await db
      .update(recipes)
      .set({ imageFilename: newFilename, updatedAt: new Date() })
      .where(eq(recipes.id, id))
  } catch (err) {
    if (newFilename) await deleteStoredImage(newFilename)
    throw err
  }

  if (existing.imageFilename && existing.imageFilename !== newFilename) {
    await deleteStoredImage(existing.imageFilename)
  }

  return { imageUrl: toPublicImageUrl(newFilename) }
}
