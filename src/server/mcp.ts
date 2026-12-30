import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from '@modelcontextprotocol/server'
import { categories, db, recipes, tags } from '~/db'
import {
  DIFFICULTY_VALUES,
  INGREDIENT_UNIT_VALUES,
  RECIPE_SORT_VALUES,
  TAG_MATCH_MODE_VALUES,
  VISIBILITY_FILTER_VALUES,
  recipeIngredientInputSchema,
  recipeSourceInputSchema,
  recipeStepInputSchema,
} from '~/lib/schemas'
import type { RecipeDetailDto, UserDto } from '~/lib/types'
import { getBaseUrl } from './auth'
import { AppError } from './errors'
import {
  canModifyRecipe,
  createRecipe,
  deleteRecipe,
  getRecipeById,
  searchRecipes,
  setRecipeImage,
  updateRecipe,
} from './recipes'
import { deleteStoredImage, storeImageFromUrl } from './uploads'

const SERVER_NAME = 'receptesch'
const SERVER_VERSION = '0.2.0'

function buildRecipeWebUrl(baseUrl: string, recipeId: number): string {
  return `${baseUrl.replace(/\/+$/, '')}/recipes/${recipeId}`
}

function toolResult(data: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  }
}

function recipeWithWebUrl(recipe: RecipeDetailDto, baseUrl: string) {
  return {
    ...recipe,
    webUrl: buildRecipeWebUrl(baseUrl, recipe.id),
  }
}

function recipeDetailToInput(recipe: RecipeDetailDto) {
  return {
    title: recipe.title,
    description: recipe.description,
    baseServings: recipe.baseServings,
    prepTimeMin: recipe.prepTimeMin,
    cookTimeMin: recipe.cookTimeMin,
    difficulty: recipe.difficulty,
    isPrivate: recipe.isPrivate,
    categoryId: recipe.category.id,
    tagIds: recipe.tags.map((tag) => tag.id),
    sources: recipe.sources.map((source) => ({
      label: source.label,
      url: source.url,
    })),
    ingredients: recipe.ingredients.map((ingredient) => ({
      name: ingredient.name,
      amount: ingredient.amount,
      unit: ingredient.unit,
      scalable: ingredient.scalable,
      note: ingredient.note,
    })),
    steps: recipe.steps.map((step) => ({
      stepNumber: step.stepNumber,
      title: step.title,
      description: step.description,
      durationMin: step.durationMin,
      dependsOn: step.dependsOn,
      ingredients: step.ingredients.map((ing) => ({
        ingredientIndex: ing.ingredientIndex,
        amount: ing.amount,
        note: ing.note,
      })),
    })),
  }
}

async function assertCanModifyRecipe(id: number, user: UserDto): Promise<void> {
  const [existing] = await db
    .select({ id: recipes.id, authorId: recipes.authorId })
    .from(recipes)
    .where(eq(recipes.id, id))
    .limit(1)

  if (!existing) {
    throw new AppError(404, 'A recept nem található.')
  }
  if (!canModifyRecipe(existing, user)) {
    throw new AppError(
      403,
      'Csak a recept szerzője vagy adminisztrátor módosíthatja ezt a receptet.',
    )
  }
}

const sourceInputSchema = recipeSourceInputSchema.describe(
  'Recipe source/attribution (URL, cookbook, blog, YouTube video, etc.). Provide at least one of label or url.',
)

const ingredientInputSchema = recipeIngredientInputSchema.describe(
  'Recipe ingredient. Use unit values from list_categories_and_tags; scalable ingredients need a positive amount.',
)

const stepInputSchema = recipeStepInputSchema.describe(
  'Recipe step. stepNumber is 1-based; dependsOn lists earlier step numbers that must finish first; ingredients optionally links 0-based ingredientIndex values (and optional per-step partial amount/note) used in this step.',
)

const recipeCreateFields = {
  title: z
    .string()
    .trim()
    .min(3, 'A recept neve legalább 3 karakter legyen.')
    .max(120, 'A recept neve legfeljebb 120 karakter lehet.')
    .describe('Recipe title (3-120 characters).'),
  description: z
    .string()
    .trim()
    .max(2000)
    .default('')
    .describe('Short recipe description.'),
  baseServings: z
    .number()
    .int()
    .min(1)
    .max(99)
    .default(4)
    .describe('Number of servings the ingredient amounts are based on.'),
  prepTimeMin: z
    .number()
    .int()
    .min(0)
    .max(1440)
    .default(0)
    .describe('Preparation time in minutes.'),
  cookTimeMin: z
    .number()
    .int()
    .min(0)
    .max(1440)
    .default(0)
    .describe('Cooking time in minutes.'),
  difficulty: z
    .enum(DIFFICULTY_VALUES)
    .default('MEDIUM')
    .describe('Difficulty: EASY, MEDIUM or HARD.'),
  isPrivate: z
    .boolean()
    .default(false)
    .describe('Whether the recipe is only visible to its author (and admins).'),
  categoryId: z
    .number()
    .int()
    .positive()
    .describe('Category ID returned by list_categories_and_tags.'),
  tagIds: z
    .array(z.number().int().positive())
    .default([])
    .describe('Tag IDs returned by list_categories_and_tags.'),
  sources: z
    .array(sourceInputSchema)
    .max(20, 'Legfeljebb 20 forrás adható meg.')
    .default([])
    .describe('Optional list of recipe sources (URLs and/or labels like book or author credits).'),
  ingredients: z
    .array(ingredientInputSchema)
    .min(1, 'Legalább egy hozzávaló megadása kötelező.')
    .describe('Ingredient list (at least one ingredient is required).'),
  steps: z
    .array(stepInputSchema)
    .default([])
    .describe('Ordered preparation steps.'),
}

const createRecipeInputSchema = z.object({
  ...recipeCreateFields,
  imageUrl: z
    .url()
    .optional()
    .describe('Optional public HTTP(S) image URL; downloaded and stored as the recipe cover image.'),
})

const updateRecipeInputSchema = z.object({
  id: z.number().int().positive().describe('ID of the recipe to update.'),
  title: z
    .string()
    .trim()
    .min(3, 'A recept neve legalább 3 karakter legyen.')
    .max(120, 'A recept neve legfeljebb 120 karakter lehet.')
    .optional()
    .describe('New recipe title (3-120 characters).'),
  description: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .describe('New recipe description.'),
  baseServings: z
    .number()
    .int()
    .min(1)
    .max(99)
    .optional()
    .describe('New base serving count.'),
  prepTimeMin: z
    .number()
    .int()
    .min(0)
    .max(1440)
    .optional()
    .describe('New preparation time in minutes.'),
  cookTimeMin: z
    .number()
    .int()
    .min(0)
    .max(1440)
    .optional()
    .describe('New cooking time in minutes.'),
  difficulty: z
    .enum(DIFFICULTY_VALUES)
    .optional()
    .describe('New difficulty: EASY, MEDIUM or HARD.'),
  isPrivate: z
    .boolean()
    .optional()
    .describe('New privacy setting.'),
  categoryId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('New category ID from list_categories_and_tags.'),
  tagIds: z
    .array(z.number().int().positive())
    .optional()
    .describe('Replacement tag ID list from list_categories_and_tags.'),
  sources: z
    .array(sourceInputSchema)
    .max(20, 'Legfeljebb 20 forrás adható meg.')
    .optional()
    .describe('Replacement source list (URLs and/or labels).'),
  ingredients: z
    .array(ingredientInputSchema)
    .min(1, 'Legalább egy hozzávaló megadása kötelező.')
    .optional()
    .describe('Replacement ingredient list (at least one ingredient).'),
  steps: z
    .array(stepInputSchema)
    .optional()
    .describe('Replacement step list.'),
  imageUrl: z
    .url()
    .optional()
    .describe('Optional public HTTP(S) image URL; downloaded and stored as the new cover image.'),
})

const searchRecipesInputSchema = z.object({
  q: z
    .string()
    .optional()
    .describe('Free-text search in recipe title, description and ingredients.'),
  categoryId: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Filter by category ID from list_categories_and_tags.'),
  tagIds: z
    .array(z.number().int().positive())
    .optional()
    .describe('Filter by tag IDs from list_categories_and_tags.'),
  tagMode: z
    .enum(TAG_MATCH_MODE_VALUES)
    .default('AND')
    .describe('How tagIds are combined: AND (all tags) or OR (any tag).'),
  difficulty: z
    .enum(DIFFICULTY_VALUES)
    .optional()
    .describe('Filter by difficulty: EASY, MEDIUM or HARD.'),
  visibility: z
    .enum(VISIBILITY_FILTER_VALUES)
    .default('ALL')
    .describe(
      'Visibility filter: ALL, PUBLIC or PRIVATE (PRIVATE returns only your own private recipes).',
    ),
  sort: z
    .enum(RECIPE_SORT_VALUES)
    .default('NEWEST')
    .describe('Sort order: NEWEST, MOST_STARRED, FASTEST or TITLE_ASC.'),
  page: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe('Zero-based page index.'),
  size: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(12)
    .describe('Page size (1-50).'),
})

const recipeIdInputSchema = z.object({
  id: z.number().int().positive().describe('Recipe ID.'),
})

/**
 * Creates a stateless, per-request MCP server scoped to the authenticated user and
 * connected to a Web Standard Streamable HTTP transport.
 */
export async function createMcpServerForUser(
  user: UserDto,
  options: { baseUrl?: string } = {},
): Promise<{ server: McpServer; transport: WebStandardStreamableHTTPServerTransport }> {
  const baseUrl = (options.baseUrl ?? getBaseUrl()).replace(/\/+$/, '')

  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        'Use these tools to browse and manage Receptesch recipes. Call list_categories_and_tags first to discover valid category IDs, tag IDs, ingredient units and difficulty values.',
    },
  )

  server.registerTool(
    'list_categories_and_tags',
    {
      title: 'List categories, tags and enum values',
      description:
        'Returns all categories (id, name, slug), all tags (id, name, slug), valid IngredientUnit values and valid Difficulty values. Call this before creating/updating recipes or filtering searches so you can use valid IDs and enum values.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      const [categoryRows, tagRows] = await Promise.all([
        db
          .select({ id: categories.id, name: categories.name, slug: categories.slug })
          .from(categories)
          .orderBy(asc(categories.id)),
        db
          .select({ id: tags.id, name: tags.name, slug: tags.slug })
          .from(tags)
          .orderBy(asc(tags.id)),
      ])

      return toolResult({
        categories: categoryRows,
        tags: tagRows,
        ingredientUnits: [...INGREDIENT_UNIT_VALUES],
        difficulties: [...DIFFICULTY_VALUES],
      })
    },
  )

  server.registerTool(
    'search_recipes',
    {
      title: 'Search recipes',
      description:
        'Search and filter recipes visible to the authenticated user. Supports free-text query (q), categoryId, tagIds (with tagMode AND/OR), difficulty, visibility (ALL, PUBLIC, PRIVATE), sorting, and pagination (page, size). Private recipes belonging to other users are never returned.',
      inputSchema: searchRecipesInputSchema,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      const result = await searchRecipes(args, user)
      return toolResult(result as unknown as Record<string, unknown>)
    },
  )

  server.registerTool(
    'get_recipe',
    {
      title: 'Get recipe details',
      description:
        'Returns the full details of a recipe by ID (ingredients, steps, tags, category, author, image URL, times, difficulty, privacy, star count), including its web URL. Private recipes are only visible to their owner and administrators.',
      inputSchema: recipeIdInputSchema,
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      const recipe = await getRecipeById(id, user)
      return toolResult(recipeWithWebUrl(recipe, baseUrl))
    },
  )

  server.registerTool(
    'create_recipe',
    {
      title: 'Create recipe',
      description:
        'Creates a new recipe owned by the authenticated user. Requires title, categoryId and at least one ingredient. Use list_categories_and_tags to get valid categoryId/tagIds, ingredient units and difficulty values. Optionally pass imageUrl to download and store a cover image. Returns the created recipe details and its web URL.',
      inputSchema: createRecipeInputSchema,
    },
    async (args) => {
      const { imageUrl, ...recipeInput } = args
      let imageFilename: string | null = null
      if (imageUrl) {
        imageFilename = await storeImageFromUrl(imageUrl)
      }

      try {
        const recipe = await createRecipe(recipeInput, user, imageFilename)
        return toolResult(recipeWithWebUrl(recipe, baseUrl))
      } catch (err) {
        if (imageFilename) {
          await deleteStoredImage(imageFilename)
        }
        throw err
      }
    },
  )

  server.registerTool(
    'update_recipe',
    {
      title: 'Update recipe',
      description:
        'Updates an existing recipe. Only the recipe owner or an administrator may update it. Any provided field replaces the existing value; omitted fields keep their current value. Providing ingredients or steps replaces that whole list. Optionally pass imageUrl to replace the cover image. Returns the updated recipe details and its web URL.',
      inputSchema: updateRecipeInputSchema,
    },
    async (args) => {
      const { id, imageUrl, ...overrides } = args
      await assertCanModifyRecipe(id, user)

      const existing = await getRecipeById(id, user)
      const definedOverrides = Object.fromEntries(
        Object.entries(overrides).filter(([, value]) => value !== undefined),
      )
      const mergedInput = { ...recipeDetailToInput(existing), ...definedOverrides }

      let newImageFilename: string | null = null
      if (imageUrl) {
        newImageFilename = await storeImageFromUrl(imageUrl)
      }

      try {
        await updateRecipe(id, mergedInput, user)
      } catch (err) {
        if (newImageFilename) {
          await deleteStoredImage(newImageFilename)
        }
        throw err
      }

      if (newImageFilename) {
        await setRecipeImage(id, newImageFilename, user)
      }

      const updated = await getRecipeById(id, user)
      return toolResult(recipeWithWebUrl(updated, baseUrl))
    },
  )

  server.registerTool(
    'delete_recipe',
    {
      title: 'Delete recipe',
      description:
        'Deletes an existing recipe (and its stored image). Only the recipe owner or an administrator may delete it.',
      inputSchema: recipeIdInputSchema,
      annotations: { destructiveHint: true },
    },
    async ({ id }) => {
      await deleteRecipe(id, user)
      return toolResult({ deleted: true, id })
    },
  )

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })

  await server.connect(transport)

  return { server, transport }
}

export const createRecepteschMcpServer = createMcpServerForUser
