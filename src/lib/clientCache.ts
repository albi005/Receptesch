import type {
  CategoryDto,
  RecipeCategoryRef,
  RecipeDetailDto,
  RecipeTagRef,
  TagDto,
} from '~/lib/types'
import { getAuthStateFn, type AuthStateDto } from '~/server/auth.functions'
import { getRecipeByIdFn, getRecipeEditDataFn } from '~/server/recipes.functions'
import { getTaxonomyFn, getTaxonomyOptionsFn } from '~/server/taxonomy.functions'

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

const AUTH_KEY = 'auth'
const TAXONOMY_COUNTS_KEY = 'taxonomy:counts'
const TAXONOMY_OPTIONS_KEY = 'taxonomy:options'
const RECIPE_PREFIX = 'recipe:'

const AUTH_TTL_MS = 5 * 60_000
const TAXONOMY_OPTIONS_TTL_MS = 5 * 60_000
const TAXONOMY_COUNTS_TTL_MS = 60_000
const RECIPE_DETAIL_TTL_MS = 60_000

const cache = new Map<string, CacheEntry<unknown>>()
const inflight = new Map<string, Promise<unknown>>()

const isBrowser = () => typeof window !== 'undefined'

function readFresh<T>(key: string): T | undefined {
  if (!isBrowser()) return undefined
  const entry = cache.get(key)
  if (!entry) return undefined
  if (Date.now() >= entry.expiresAt) {
    cache.delete(key)
    return undefined
  }
  return entry.value as T
}

function writeCache<T>(key: string, value: T, ttlMs: number): void {
  if (!isBrowser()) return
  cache.set(key, { value, expiresAt: Date.now() + ttlMs })
}

async function cachedFetch<T>(key: string, ttlMs: number, fetcher: () => Promise<T>): Promise<T> {
  if (!isBrowser()) return fetcher()

  const hit = readFresh<T>(key)
  if (hit !== undefined) return hit

  const existing = inflight.get(key)
  if (existing) return existing as Promise<T>

  const promise = fetcher()
    .then((value) => {
      writeCache(key, value, ttlMs)
      return value
    })
    .finally(() => {
      inflight.delete(key)
    })

  inflight.set(key, promise)
  return promise
}

export function clearClientCache(): void {
  if (!isBrowser()) return
  cache.clear()
  inflight.clear()
}

export function primeAuthCache(auth: AuthStateDto): void {
  writeCache(AUTH_KEY, auth, AUTH_TTL_MS)
}

export function invalidateAuthCache(): void {
  if (!isBrowser()) return
  cache.delete(AUTH_KEY)
  inflight.delete(AUTH_KEY)
}

export function getCachedAuthState(): Promise<AuthStateDto> {
  return cachedFetch(AUTH_KEY, AUTH_TTL_MS, () => getAuthStateFn())
}

export function primeTaxonomyOptionsCache(data: {
  categories: RecipeCategoryRef[]
  tags: RecipeTagRef[]
}): void {
  writeCache(TAXONOMY_OPTIONS_KEY, data, TAXONOMY_OPTIONS_TTL_MS)
}

export function primeTaxonomyCache(data: { categories: CategoryDto[]; tags: TagDto[] }): void {
  writeCache(TAXONOMY_COUNTS_KEY, data, TAXONOMY_COUNTS_TTL_MS)
  primeTaxonomyOptionsCache({
    categories: data.categories.map(({ id, name, slug }) => ({ id, name, slug })),
    tags: data.tags.map(({ id, name, slug }) => ({ id, name, slug })),
  })
}

export function invalidateTaxonomyCache(): void {
  if (!isBrowser()) return
  cache.delete(TAXONOMY_COUNTS_KEY)
  cache.delete(TAXONOMY_OPTIONS_KEY)
  inflight.delete(TAXONOMY_COUNTS_KEY)
  inflight.delete(TAXONOMY_OPTIONS_KEY)
}

export function invalidateTaxonomyCountsCache(): void {
  if (!isBrowser()) return
  cache.delete(TAXONOMY_COUNTS_KEY)
  inflight.delete(TAXONOMY_COUNTS_KEY)
}

export async function getCachedTaxonomy(): Promise<{ categories: CategoryDto[]; tags: TagDto[] }> {
  const data = await cachedFetch(TAXONOMY_COUNTS_KEY, TAXONOMY_COUNTS_TTL_MS, () => getTaxonomyFn())
  primeTaxonomyOptionsCache({
    categories: data.categories.map(({ id, name, slug }) => ({ id, name, slug })),
    tags: data.tags.map(({ id, name, slug }) => ({ id, name, slug })),
  })
  return data
}

export function getCachedTaxonomyOptions(): Promise<{
  categories: RecipeCategoryRef[]
  tags: RecipeTagRef[]
}> {
  return cachedFetch(TAXONOMY_OPTIONS_KEY, TAXONOMY_OPTIONS_TTL_MS, () => getTaxonomyOptionsFn())
}

export function primeRecipeDetailCache(recipe: RecipeDetailDto): void {
  writeCache(`${RECIPE_PREFIX}${recipe.id}`, recipe, RECIPE_DETAIL_TTL_MS)
}

export function invalidateRecipeDetailCache(id?: number): void {
  if (!isBrowser()) return
  if (id != null) {
    cache.delete(`${RECIPE_PREFIX}${id}`)
    inflight.delete(`${RECIPE_PREFIX}${id}`)
    return
  }
  for (const key of cache.keys()) {
    if (key.startsWith(RECIPE_PREFIX)) cache.delete(key)
  }
  for (const key of inflight.keys()) {
    if (key.startsWith(RECIPE_PREFIX)) inflight.delete(key)
  }
}

export function getCachedRecipeDetail(id: number): Promise<RecipeDetailDto | null> {
  return cachedFetch(`${RECIPE_PREFIX}${id}`, RECIPE_DETAIL_TTL_MS, () =>
    getRecipeByIdFn({ data: { id } }),
  )
}

export async function getCachedRecipeEditData(id: number): Promise<{
  categories: RecipeCategoryRef[]
  tags: RecipeTagRef[]
  recipe: RecipeDetailDto | null
}> {
  if (isBrowser()) {
    const cachedRecipe = readFresh<RecipeDetailDto | null>(`${RECIPE_PREFIX}${id}`)
    const cachedTaxonomy = readFresh<{
      categories: RecipeCategoryRef[]
      tags: RecipeTagRef[]
    }>(TAXONOMY_OPTIONS_KEY)
    if (cachedRecipe !== undefined && cachedTaxonomy !== undefined) {
      return {
        categories: cachedTaxonomy.categories,
        tags: cachedTaxonomy.tags,
        recipe: cachedRecipe,
      }
    }
  }

  const data = await getRecipeEditDataFn({ data: { id } })
  primeTaxonomyOptionsCache({ categories: data.categories, tags: data.tags })
  if (data.recipe) {
    primeRecipeDetailCache(data.recipe)
  }
  return data
}
