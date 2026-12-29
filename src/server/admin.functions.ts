import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { ROLE_VALUES } from '~/lib/schemas'
import type { AdminUserDto, PageResponse } from '~/lib/types'
import { requireAdmin } from './auth'
import { deleteUser, listAdminUsers, updateUserRole, updateUserStatus } from './admin'

export const listAdminUsersFn = createServerFn({ method: 'GET' })
  .validator(
    z.object({
      q: z.string().optional(),
      role: z.enum(ROLE_VALUES).optional(),
      enabled: z.boolean().optional(),
      page: z.number().int().min(0).default(0),
      size: z.number().int().min(1).max(50).default(15),
    }),
  )
  .handler(async ({ data }): Promise<PageResponse<AdminUserDto>> => {
    await requireAdmin()
    return listAdminUsers(data)
  })

export const updateUserRoleFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive(), role: z.enum(ROLE_VALUES) }))
  .handler(async ({ data }): Promise<AdminUserDto> => {
    await requireAdmin()
    return updateUserRole(data.id, data.role)
  })

export const updateUserStatusFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive(), enabled: z.boolean() }))
  .handler(async ({ data }): Promise<AdminUserDto> => {
    const admin = await requireAdmin()
    return updateUserStatus(data.id, data.enabled, admin.id)
  })

export const deleteAdminUserFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive(), deleteRecipes: z.boolean().default(false) }))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const admin = await requireAdmin()
    await deleteUser(data.id, data.deleteRecipes, admin.id)
    return { ok: true }
  })
