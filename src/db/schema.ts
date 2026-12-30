import {
  type AnyPgColumn,
  bigint,
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core'

export type UserRole = 'USER' | 'ADMIN'
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD'
export type IngredientUnit =
  | 'G'
  | 'KG'
  | 'ML'
  | 'DL'
  | 'L'
  | 'DB'
  | 'EK'
  | 'TK'
  | 'CSIPET'
  | 'CSOMAG'
  | 'IZLES_SZERINT'

export const users = pgTable('users', {
  id: bigint('id', { mode: 'number' }).generatedByDefaultAsIdentity().primaryKey(),
  externalId: varchar('external_id', { length: 64 }).unique(),
  username: varchar('username', { length: 32 }).notNull().unique(),
  displayName: varchar('display_name', { length: 64 }).notNull(),
  email: varchar('email', { length: 255 }),
  role: varchar('role', { length: 16 }).$type<UserRole>().notNull().default('USER'),
  enabled: boolean('enabled').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const sessions = pgTable(
  'sessions',
  {
    id: varchar('id', { length: 128 }).primaryKey(),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_sessions_user').on(t.userId), index('idx_sessions_expires').on(t.expiresAt)],
)

export const mcpTokens = pgTable(
  'mcp_tokens',
  {
    id: bigint('id', { mode: 'number' }).generatedByDefaultAsIdentity().primaryKey(),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 64 }).notNull(),
    tokenPrefix: varchar('token_prefix', { length: 20 }).notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_mcp_tokens_user').on(t.userId)],
)

export const categories = pgTable('categories', {
  id: bigint('id', { mode: 'number' }).generatedByDefaultAsIdentity().primaryKey(),
  name: varchar('name', { length: 64 }).notNull(),
  slug: varchar('slug', { length: 64 }).notNull().unique(),
})

export const tags = pgTable('tags', {
  id: bigint('id', { mode: 'number' }).generatedByDefaultAsIdentity().primaryKey(),
  name: varchar('name', { length: 64 }).notNull(),
  slug: varchar('slug', { length: 64 }).notNull().unique(),
})

export const recipes = pgTable(
  'recipes',
  {
    id: bigint('id', { mode: 'number' }).generatedByDefaultAsIdentity().primaryKey(),
    title: varchar('title', { length: 120 }).notNull(),
    description: varchar('description', { length: 2000 }).notNull().default(''),
    baseServings: integer('base_servings').notNull().default(4),
    prepTimeMin: integer('prep_time_min').notNull().default(0),
    cookTimeMin: integer('cook_time_min').notNull().default(0),
    difficulty: varchar('difficulty', { length: 16 }).$type<Difficulty>().notNull().default('MEDIUM'),
    imageFilename: varchar('image_filename', { length: 255 }),
    isPrivate: boolean('is_private').notNull().default(false),
    categoryId: bigint('category_id', { mode: 'number' })
      .notNull()
      .references(() => categories.id),
    authorId: bigint('author_id', { mode: 'number' })
      .notNull()
      .references(() => users.id),
    forkedFromId: bigint('forked_from_id', { mode: 'number' }).references(
      (): AnyPgColumn => recipes.id,
      { onDelete: 'set null' },
    ),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_recipes_category').on(t.categoryId),
    index('idx_recipes_author').on(t.authorId),
    index('idx_recipes_created_at').on(t.createdAt),
    index('idx_recipes_difficulty').on(t.difficulty),
    index('idx_recipes_private_author').on(t.isPrivate, t.authorId),
  ],
)

export const recipeTags = pgTable(
  'recipe_tags',
  {
    recipeId: bigint('recipe_id', { mode: 'number' })
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    tagId: bigint('tag_id', { mode: 'number' })
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.recipeId, t.tagId] })],
)

export const recipeSources = pgTable(
  'recipe_sources',
  {
    id: bigint('id', { mode: 'number' }).generatedByDefaultAsIdentity().primaryKey(),
    recipeId: bigint('recipe_id', { mode: 'number' })
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    label: varchar('label', { length: 120 }),
    url: varchar('url', { length: 2048 }),
  },
  (t) => [index('idx_sources_recipe').on(t.recipeId, t.sortOrder)],
)

export const recipeIngredients = pgTable(
  'recipe_ingredients',
  {
    id: bigint('id', { mode: 'number' }).generatedByDefaultAsIdentity().primaryKey(),
    recipeId: bigint('recipe_id', { mode: 'number' })
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    name: varchar('name', { length: 100 }).notNull(),
    amount: numeric('amount', { precision: 10, scale: 3 }),
    unit: varchar('unit', { length: 24 }).$type<IngredientUnit>().notNull(),
    scalable: boolean('scalable').notNull().default(true),
    note: varchar('note', { length: 255 }),
  },
  (t) => [index('idx_ingredients_recipe').on(t.recipeId, t.sortOrder)],
)

export const recipeSteps = pgTable(
  'recipe_steps',
  {
    id: bigint('id', { mode: 'number' }).generatedByDefaultAsIdentity().primaryKey(),
    recipeId: bigint('recipe_id', { mode: 'number' })
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    stepNumber: integer('step_number').notNull(),
    title: varchar('title', { length: 80 }).notNull(),
    description: varchar('description', { length: 1000 }).notNull().default(''),
    durationMin: integer('duration_min').notNull().default(0),
  },
  (t) => [uniqueIndex('uq_steps_recipe_number').on(t.recipeId, t.stepNumber)],
)

export const recipeStepDependencies = pgTable(
  'recipe_step_dependencies',
  {
    stepId: bigint('step_id', { mode: 'number' })
      .notNull()
      .references(() => recipeSteps.id, { onDelete: 'cascade' }),
    dependsOnStepId: bigint('depends_on_step_id', { mode: 'number' })
      .notNull()
      .references(() => recipeSteps.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.stepId, t.dependsOnStepId] })],
)

export const recipeStepIngredients = pgTable(
  'recipe_step_ingredients',
  {
    stepId: bigint('step_id', { mode: 'number' })
      .notNull()
      .references(() => recipeSteps.id, { onDelete: 'cascade' }),
    ingredientId: bigint('ingredient_id', { mode: 'number' })
      .notNull()
      .references(() => recipeIngredients.id, { onDelete: 'cascade' }),
    amount: numeric('amount', { precision: 10, scale: 3 }),
    note: varchar('note', { length: 120 }),
  },
  (t) => [
    primaryKey({ columns: [t.stepId, t.ingredientId] }),
    index('idx_step_ingredients_ingredient').on(t.ingredientId),
  ],
)

export const recipeStars = pgTable(
  'recipe_stars',
  {
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    recipeId: bigint('recipe_id', { mode: 'number' })
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.recipeId] }),
    index('idx_stars_recipe').on(t.recipeId),
  ],
)
