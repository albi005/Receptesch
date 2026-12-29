import { and, count, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm'
import { db, recipes, users } from '~/db'
import { ROLE_VALUES } from '~/lib/schemas'
import { escapeLikePattern } from '~/lib/slug'
import type { AdminUserDto, PageResponse, UserRole } from '~/lib/types'
import { revokeAllUserSessions, toUserDto } from './auth'
import { AppError } from './errors'
import { deleteRecipeInternal } from './recipes'

export interface ListAdminUsersParams {
  q?: string | null
  role?: UserRole | null
  enabled?: boolean | null
  page?: number
  size?: number
}

function toAdminUserDto(
  row: typeof users.$inferSelect,
  recipeCount: number,
): AdminUserDto {
  return {
    ...toUserDto(row),
    recipeCount,
  }
}

async function findUserOrThrow(userId: number): Promise<typeof users.$inferSelect> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user) {
    throw new AppError(404, 'A felhasználó nem található.')
  }
  return user
}

async function countActiveAdmins(): Promise<number> {
  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(users)
    .where(and(eq(users.role, 'ADMIN'), eq(users.enabled, true)))
  return Number(cnt)
}

async function countRecipesForAuthor(userId: number): Promise<number> {
  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(recipes)
    .where(eq(recipes.authorId, userId))
  return Number(cnt)
}

export async function listAdminUsers(
  params: ListAdminUsersParams = {},
): Promise<PageResponse<AdminUserDto>> {
  const page =
    typeof params.page === 'number' && Number.isFinite(params.page)
      ? Math.max(0, Math.floor(params.page))
      : 0
  const size =
    typeof params.size === 'number' && Number.isFinite(params.size)
      ? Math.min(50, Math.max(1, Math.floor(params.size)))
      : 20

  const conditions: SQL[] = []

  const trimmedQuery = params.q?.trim()
  if (trimmedQuery) {
    const pattern = `%${escapeLikePattern(trimmedQuery)}%`
    conditions.push(
      or(
        ilike(users.username, pattern),
        ilike(users.displayName, pattern),
        ilike(sql`coalesce(${users.email}, '')`, pattern),
      )!,
    )
  }

  if (params.role != null) {
    if (!(ROLE_VALUES as readonly string[]).includes(params.role)) {
      throw new AppError(400, 'Érvénytelen szerepkör.')
    }
    conditions.push(eq(users.role, params.role))
  }

  if (params.enabled != null) {
    conditions.push(eq(users.enabled, params.enabled))
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined

  const [{ total }] = await db
    .select({ total: count() })
    .from(users)
    .where(whereClause)

  const totalElements = Number(total)
  const totalPages = totalElements === 0 ? 0 : Math.ceil(totalElements / size)
  const offset = page * size

  if (totalElements === 0 || offset >= totalElements) {
    return {
      items: [],
      page,
      size,
      totalElements,
      totalPages,
    }
  }

  const rows = await db
    .select()
    .from(users)
    .where(whereClause)
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(size)
    .offset(offset)

  const userIds = rows.map((row) => row.id)
  const countRows =
    userIds.length > 0
      ? await db
          .select({
            authorId: recipes.authorId,
            cnt: count(),
          })
          .from(recipes)
          .where(inArray(recipes.authorId, userIds))
          .groupBy(recipes.authorId)
      : []

  const countByUserId = new Map(countRows.map((row) => [row.authorId, Number(row.cnt)]))

  return {
    items: rows.map((row) => toAdminUserDto(row, countByUserId.get(row.id) ?? 0)),
    page,
    size,
    totalElements,
    totalPages,
  }
}

export async function updateUserRole(userId: number, role: UserRole): Promise<AdminUserDto> {
  if (!(ROLE_VALUES as readonly string[]).includes(role)) {
    throw new AppError(400, 'Érvénytelen szerepkör.')
  }

  const target = await findUserOrThrow(userId)

  if (target.role === 'ADMIN' && target.enabled && role !== 'ADMIN') {
    if ((await countActiveAdmins()) <= 1) {
      throw new AppError(409, 'Az utolsó aktív adminisztrátor nem fokozható le.')
    }
  }

  const [updated] = await db
    .update(users)
    .set({ role })
    .where(eq(users.id, userId))
    .returning()
  if (!updated) {
    throw new AppError(404, 'A felhasználó nem található.')
  }

  if (target.role === 'ADMIN' && role !== 'ADMIN') {
    await revokeAllUserSessions(userId)
  }

  const recipeCount = await countRecipesForAuthor(userId)
  return toAdminUserDto(updated, recipeCount)
}

export async function updateUserStatus(
  userId: number,
  enabled: boolean,
  currentAdminId: number,
): Promise<AdminUserDto> {
  const target = await findUserOrThrow(userId)

  if (!enabled) {
    if (target.id === currentAdminId) {
      throw new AppError(400, 'A saját fiókodat nem tilthatod le.')
    }
    if (target.role === 'ADMIN' && target.enabled) {
      if ((await countActiveAdmins()) <= 1) {
        throw new AppError(409, 'Az utolsó aktív adminisztrátor fiókja nem tiltható le.')
      }
    }
  }

  const [updated] = await db
    .update(users)
    .set({ enabled })
    .where(eq(users.id, userId))
    .returning()
  if (!updated) {
    throw new AppError(404, 'A felhasználó nem található.')
  }

  if (!enabled) {
    await revokeAllUserSessions(userId)
  }

  const recipeCount = await countRecipesForAuthor(userId)
  return toAdminUserDto(updated, recipeCount)
}

export async function deleteUser(
  userId: number,
  deleteRecipes: boolean,
  currentAdminId: number,
): Promise<void> {
  const target = await findUserOrThrow(userId)

  if (target.id === currentAdminId) {
    throw new AppError(400, 'A saját fiókodat nem törölheted.')
  }
  if (target.role === 'ADMIN' && target.enabled) {
    if ((await countActiveAdmins()) <= 1) {
      throw new AppError(409, 'Az utolsó aktív adminisztrátor fiókja nem törölhető.')
    }
  }

  const authoredRecipes = await db
    .select({ id: recipes.id })
    .from(recipes)
    .where(eq(recipes.authorId, userId))

  if (authoredRecipes.length > 0 && !deleteRecipes) {
    throw new AppError(
      409,
      'A felhasználóhoz még tartoznak receptek. Törléshez add meg a deleteRecipes=true paramétert.',
    )
  }

  for (const recipe of authoredRecipes) {
    await deleteRecipeInternal(recipe.id)
  }

  await db.delete(users).where(eq(users.id, userId))
}
