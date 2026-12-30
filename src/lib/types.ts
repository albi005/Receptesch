import type { Difficulty, IngredientUnit, UserRole } from '~/db/schema'

export type { Difficulty, IngredientUnit, UserRole }
export type Role = UserRole
export type RecipeSort = 'NEWEST' | 'MOST_STARRED' | 'FASTEST' | 'TITLE_ASC'
export type TagMatchMode = 'AND' | 'OR'
export type VisibilityFilter = 'ALL' | 'PUBLIC' | 'PRIVATE'

export interface UserDto {
  id: number
  username: string
  displayName: string
  email: string | null
  role: Role
  enabled: boolean
  createdAt: string
}

export interface AdminUserDto extends UserDto {
  recipeCount: number
}

export interface CategoryDto {
  id: number
  name: string
  slug: string
  recipeCount: number
}

export interface TagDto {
  id: number
  name: string
  slug: string
  recipeCount: number
}

export interface RecipeCategoryRef {
  id: number
  name: string
  slug: string
}

export interface RecipeTagRef {
  id: number
  name: string
  slug: string
}

export interface RecipeAuthorRef {
  id: number
  username: string
  displayName: string
}

export interface ForkedFromRef {
  id: number
  title: string
  authorDisplayName: string
}

export interface RecipeIngredientDto {
  id: number
  name: string
  amount: number | null
  unit: IngredientUnit
  scalable: boolean
  note: string | null
}

export interface RecipeSourceDto {
  id: number
  label: string | null
  url: string | null
}

export interface StepIngredientRef {
  ingredientId: number
  ingredientIndex: number
  /** Optional partial amount used in this step (at baseServings); null means the full ingredient amount. */
  amount: number | null
  note: string | null
}

export interface RecipeStepDto {
  stepNumber: number
  title: string
  description: string
  durationMin: number
  dependsOn: number[]
  ingredients: StepIngredientRef[]
}

export interface RecipeSummaryDto {
  id: number
  title: string
  description: string
  baseServings: number
  prepTimeMin: number
  cookTimeMin: number
  totalTimeMin: number
  difficulty: Difficulty
  imageUrl: string | null
  isPrivate: boolean
  category: RecipeCategoryRef
  tags: RecipeTagRef[]
  author: RecipeAuthorRef
  starCount: number
  starredByMe: boolean
  hasFlowchart: boolean
  createdAt: string
  updatedAt: string
}

export interface RecipeDetailDto extends Omit<RecipeSummaryDto, 'hasFlowchart'> {
  forkedFrom: ForkedFromRef | null
  sources: RecipeSourceDto[]
  ingredients: RecipeIngredientDto[]
  steps: RecipeStepDto[]
}

export interface PageResponse<T> {
  items: T[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}

export interface StarStatusResponse {
  starred: boolean
  starCount: number
}

export interface McpTokenDto {
  id: number
  name: string
  tokenPrefix: string
  lastUsedAt: string | null
  createdAt: string
}

export interface CreatedMcpTokenDto extends McpTokenDto {
  token: string
}
