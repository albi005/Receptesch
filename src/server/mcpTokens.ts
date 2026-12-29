import crypto from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { db, mcpTokens, users } from '~/db'
import { createMcpTokenSchema } from '~/lib/schemas'
import type { CreatedMcpTokenDto, McpTokenDto, UserDto } from '~/lib/types'
import { hashToken, toUserDto } from './auth'
import { AppError } from './errors'

function toMcpTokenDto(row: typeof mcpTokens.$inferSelect): McpTokenDto {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }
}

export async function listMcpTokensForUser(userId: number): Promise<McpTokenDto[]> {
  const rows = await db
    .select()
    .from(mcpTokens)
    .where(eq(mcpTokens.userId, userId))
    .orderBy(desc(mcpTokens.createdAt))
  return rows.map(toMcpTokenDto)
}

export async function createMcpTokenForUser(
  userId: number,
  rawName: string,
): Promise<CreatedMcpTokenDto> {
  const parsed = createMcpTokenSchema.safeParse({ name: rawName })
  if (!parsed.success) {
    throw new AppError(400, parsed.error.issues[0]?.message ?? 'Érvénytelen token név.')
  }

  const secretPart = crypto.randomBytes(24).toString('base64url')
  const rawToken = `rcp_${secretPart}`
  const tokenPrefix = rawToken.slice(0, 12)
  const tokenHash = hashToken(rawToken)

  const [created] = await db
    .insert(mcpTokens)
    .values({
      userId,
      name: parsed.data.name,
      tokenPrefix,
      tokenHash,
    })
    .returning()

  return {
    ...toMcpTokenDto(created),
    token: rawToken,
  }
}

export async function revokeMcpTokenForUser(userId: number, tokenId: number): Promise<void> {
  const deleted = await db
    .delete(mcpTokens)
    .where(and(eq(mcpTokens.id, tokenId), eq(mcpTokens.userId, userId)))
    .returning({ id: mcpTokens.id })

  if (deleted.length === 0) {
    throw new AppError(404, 'A token nem található.')
  }
}

export async function verifyMcpBearerToken(authHeader: string | null): Promise<UserDto | null> {
  if (!authHeader) return null
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  if (!match) return null
  const rawToken = match[1].trim()
  if (!rawToken.startsWith('rcp_')) return null

  const tokenHash = hashToken(rawToken)
  const rows = await db
    .select({
      tokenId: mcpTokens.id,
      user: users,
    })
    .from(mcpTokens)
    .innerJoin(users, eq(mcpTokens.userId, users.id))
    .where(eq(mcpTokens.tokenHash, tokenHash))
    .limit(1)

  const hit = rows[0]
  if (!hit || !hit.user.enabled) return null

  // Update last_used_at asynchronously (non-blocking)
  void db
    .update(mcpTokens)
    .set({ lastUsedAt: new Date() })
    .where(eq(mcpTokens.id, hit.tokenId))
    .catch(() => {})

  return toUserDto(hit.user)
}
