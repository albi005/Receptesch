import { createFileRoute } from '@tanstack/react-router'
import { eq } from 'drizzle-orm'
import { db, users } from '~/db'
import {
  buildSessionCookieHeader,
  createSessionForUser,
  isDevAuthEnabled,
  toUserDto,
} from '~/server/auth'

export const Route = createFileRoute('/api/auth/dev-login')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isDevAuthEnabled()) {
          return Response.json({ status: 404, detail: 'Nem elérhető.' }, { status: 404 })
        }

        const body = (await request.json().catch(() => ({}))) as { role?: 'ADMIN' | 'USER' }
        const role = body.role === 'ADMIN' ? 'ADMIN' : 'USER'
        const externalId = role === 'ADMIN' ? 'dev-admin-local' : 'dev-user-local'
        const username = role === 'ADMIN' ? 'dev_admin' : 'dev_chef'
        const displayName = role === 'ADMIN' ? 'Dev Admin' : 'Dev Séf'

        let [user] = await db
          .select()
          .from(users)
          .where(eq(users.externalId, externalId))
          .limit(1)

        if (!user) {
          ;[user] = await db
            .insert(users)
            .values({
              externalId,
              username,
              displayName,
              email: `${username}@localhost.test`,
              role,
              enabled: true,
            })
            .returning()
        }

        const sessionToken = await createSessionForUser(user.id)
        return new Response(JSON.stringify(toUserDto(user)), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Set-Cookie': buildSessionCookieHeader(sessionToken),
          },
        })
      },
    },
  },
})
