import { z } from 'zod'

export const DIFFICULTY_VALUES = ['EASY', 'MEDIUM', 'HARD'] as const
export const INGREDIENT_UNIT_VALUES = [
  'G',
  'KG',
  'ML',
  'DL',
  'L',
  'DB',
  'EK',
  'TK',
  'CSIPET',
  'CSOMAG',
  'IZLES_SZERINT',
] as const
export const RECIPE_SORT_VALUES = ['NEWEST', 'MOST_STARRED', 'FASTEST', 'TITLE_ASC'] as const
export const TAG_MATCH_MODE_VALUES = ['AND', 'OR'] as const
export const VISIBILITY_FILTER_VALUES = ['ALL', 'PUBLIC', 'PRIVATE'] as const
export const ROLE_VALUES = ['USER', 'ADMIN'] as const

export const recipeIngredientInputSchema = z
  .object({
    name: z.string().trim().min(1, 'A hozzávaló neve kötelező.').max(100),
    amount: z.number().positive('A mennyiség pozitív szám legyen.').nullable().optional(),
    unit: z.enum(INGREDIENT_UNIT_VALUES),
    scalable: z.boolean().default(true),
    note: z.string().trim().max(255).nullable().optional(),
  })
  .superRefine((ing, ctx) => {
    if (ing.scalable && ing.unit !== 'IZLES_SZERINT') {
      if (ing.amount == null || ing.amount <= 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['amount'],
          message: `A skálázható hozzávalóhoz ('${ing.name}') pozitív mennyiség szükséges.`,
        })
      }
    }
  })

export const stepIngredientInputSchema = z.object({
  ingredientIndex: z.number().int().min(0),
  amount: z.number().positive('A mennyiség pozitív szám legyen.').nullable().optional(),
  note: z.string().trim().max(120).nullable().optional(),
})

export type StepIngredientInput = z.infer<typeof stepIngredientInputSchema>

export const recipeStepInputSchema = z.object({
  stepNumber: z.number().int().min(1, 'A lépés sorszáma legalább 1 legyen.'),
  title: z.string().trim().min(1, 'A lépés címe kötelező.').max(80),
  description: z.string().trim().max(1000).default(''),
  durationMin: z.number().int().min(0).max(1440).default(0),
  dependsOn: z.array(z.number().int().min(1)).default([]),
  ingredients: z.array(stepIngredientInputSchema).default([]),
})

export const recipeSourceInputSchema = z
  .object({
    label: z.string().trim().max(120, 'A forrás neve legfeljebb 120 karakter lehet.').nullable().optional(),
    url: z.string().trim().max(2048, 'A forrás linkje túl hosszú.').nullable().optional(),
  })
  .superRefine((src, ctx) => {
    const label = src.label?.trim() || ''
    const url = src.url?.trim() || ''
    if (!label && !url) {
      ctx.addIssue({
        code: 'custom',
        path: ['label'],
        message: 'A forráshoz adj meg megnevezést vagy linket.',
      })
      return
    }
    if (url) {
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          ctx.addIssue({
            code: 'custom',
            path: ['url'],
            message: 'A forrás linkje http:// vagy https:// címmel kezdődjön.',
          })
        }
      } catch {
        ctx.addIssue({
          code: 'custom',
          path: ['url'],
          message: 'A forrás linkje érvényes URL legyen (pl. https://...).',
        })
      }
    }
  })

export type RecipeSourceInput = z.infer<typeof recipeSourceInputSchema>

export const recipeCreateUpdateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'A recept neve legalább 3 karakter legyen.')
    .max(120, 'A recept neve legfeljebb 120 karakter lehet.'),
  description: z.string().trim().max(2000).default(''),
  baseServings: z.number().int().min(1).max(99).default(4),
  prepTimeMin: z.number().int().min(0).max(1440).default(0),
  cookTimeMin: z.number().int().min(0).max(1440).default(0),
  difficulty: z.enum(DIFFICULTY_VALUES).default('MEDIUM'),
  isPrivate: z.boolean().default(false),
  categoryId: z.number().int().positive(),
  tagIds: z.array(z.number().int().positive()).default([]),
  sources: z
    .array(recipeSourceInputSchema)
    .max(20, 'Legfeljebb 20 forrás adható meg.')
    .default([]),
  ingredients: z
    .array(recipeIngredientInputSchema)
    .min(1, 'Legalább egy hozzávaló megadása kötelező.'),
  steps: z.array(recipeStepInputSchema).default([]),
})

export type RecipeCreateUpdateInput = z.infer<typeof recipeCreateUpdateSchema>

export const recipeSearchSchema = z.object({
  q: z.string().optional(),
  categoryId: z.number().int().positive().optional(),
  tagIds: z.array(z.number().int().positive()).optional(),
  tagMode: z.enum(TAG_MATCH_MODE_VALUES).default('AND'),
  difficulty: z.enum(DIFFICULTY_VALUES).optional(),
  maxTotalTimeMin: z.number().int().positive().optional(),
  authorId: z.number().int().positive().optional(),
  starredOnly: z.boolean().default(false),
  visibility: z.enum(VISIBILITY_FILTER_VALUES).default('ALL'),
  sort: z.enum(RECIPE_SORT_VALUES).default('NEWEST'),
  page: z.number().int().min(0).default(0),
  size: z.number().int().min(1).max(50).default(12),
})

export type RecipeSearchInput = z.infer<typeof recipeSearchSchema>

export const namedItemSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'A név legalább 2 karakter legyen.')
    .max(64, 'A név legfeljebb 64 karakter lehet.'),
})

export const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'A megjelenített név legalább 2 karakter hosszú legyen.')
    .max(64, 'A megjelenített név legfeljebb 64 karakter lehet.'),
})

export const createMcpTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'A token neve legalább 2 karakter legyen.')
    .max(64, 'A token neve legfeljebb 64 karakter lehet.'),
})
