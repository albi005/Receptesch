import { createServerFn } from '@tanstack/react-start'
import { getCookie } from '@tanstack/react-start/server'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, users } from '~/db'
import { createMcpTokenSchema, updateProfileSchema } from '~/lib/schemas'
import type { CreatedMcpTokenDto, McpTokenDto, UserDto } from '~/lib/types'
import {
  clearSessionCookie,
  getCurrentUser,
  isDevAuthEnabled,
  isOidcConfigured,
  requireUser,
  revokeSessionToken,
  SESSION_COOKIE_NAME,
  toUserDto,
} from './auth'
import {
  createMcpTokenForUser,
  listMcpTokensForUser,
  revokeMcpTokenForUser,
} from './mcpTokens'

export interface AuthStateDto {
  user: UserDto | null
  oidcConfigured: boolean
  devAuthEnabled: boolean
}

export const getAuthStateFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<AuthStateDto> => {
    const user = await getCurrentUser()
    return {
      user,
      oidcConfigured: isOidcConfigured(),
      devAuthEnabled: isDevAuthEnabled(),
    }
  },
)

export const logoutFn = createServerFn({ method: 'POST' }).handler(async () => {
  const token = getCookie(SESSION_COOKIE_NAME)
  await revokeSessionToken(token)
  clearSessionCookie()
  return { ok: true }
})

export const updateProfileFn = createServerFn({ method: 'POST' })
  .validator(updateProfileSchema)
  .handler(async ({ data }): Promise<UserDto> => {
    const user = await requireUser()
    const [updated] = await db
      .update(users)
      .set({ displayName: data.displayName })
      .where(eq(users.id, user.id))
      .returning()
    return toUserDto(updated)
  })

export const listMcpTokensFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<McpTokenDto[]> => {
    const user = await requireUser()
    return listMcpTokensForUser(user.id)
  },
)

export const createMcpTokenFn = createServerFn({ method: 'POST' })
  .validator(createMcpTokenSchema)
  .handler(async ({ data }): Promise<CreatedMcpTokenDto> => {
    const user = await requireUser()
    return createMcpTokenForUser(user.id, data.name)
  })

export const revokeMcpTokenFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive() }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const user = await requireUser()
    await revokeMcpTokenForUser(user.id, data.id)
    return { ok: true }
  })
