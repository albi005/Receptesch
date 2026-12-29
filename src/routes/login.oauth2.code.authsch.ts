import { createFileRoute } from '@tanstack/react-router'
import * as client from 'openid-client'
import {
  buildClearCookieHeader,
  buildSessionCookieHeader,
  createSessionForUser,
  getBaseUrl,
  getOidcConfig,
  OIDC_STATE_COOKIE_NAME,
  parseCookieFromHeader,
  sanitizeReturnTo,
  upsertOidcUser,
} from '~/server/auth'
import { AppError } from '~/server/errors'

export const Route = createFileRoute('/login/oauth2/code/authsch')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const baseUrl = getBaseUrl(request)
        const clearOidcCookie = buildClearCookieHeader(OIDC_STATE_COOKIE_NAME)

        try {
          const rawStateCookie = parseCookieFromHeader(
            request.headers.get('cookie'),
            OIDC_STATE_COOKIE_NAME,
          )
          if (!rawStateCookie) {
            return new Response(null, {
              status: 302,
              headers: {
                Location: `${baseUrl}/login?error=auth_failed`,
                'Set-Cookie': clearOidcCookie,
              },
            })
          }

          const parsed = JSON.parse(
            Buffer.from(rawStateCookie, 'base64url').toString('utf8'),
          ) as { state?: string; nonce?: string; returnTo?: string }

          if (!parsed.state || !parsed.nonce) {
            throw new Error('Invalid OIDC state cookie')
          }

          const config = await getOidcConfig()
          const incomingUrl = new URL(request.url)
          const currentUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, baseUrl)

          const tokens = await client.authorizationCodeGrant(config, currentUrl, {
            expectedState: parsed.state,
            expectedNonce: parsed.nonce,
          })

          const idClaims = tokens.claims()
          if (!idClaims?.sub) {
            throw new Error('Missing sub claim in ID token')
          }

          let userInfo: Record<string, unknown> = {}
          if (tokens.access_token) {
            try {
              userInfo = (await client.fetchUserInfo(
                config,
                tokens.access_token,
                idClaims.sub,
              )) as Record<string, unknown>
            } catch (err) {
              console.warn('AuthSCH userinfo fetch failed, falling back to ID token claims:', err)
            }
          }

          const mergedClaims = {
            ...idClaims,
            ...userInfo,
            sub: idClaims.sub,
          }

          const user = await upsertOidcUser(mergedClaims as Parameters<typeof upsertOidcUser>[0])
          const sessionToken = await createSessionForUser(user.id)
          const returnTo = sanitizeReturnTo(parsed.returnTo)

          const headers = new Headers({
            Location: `${baseUrl}${returnTo}`,
          })
          headers.append('Set-Cookie', clearOidcCookie)
          headers.append('Set-Cookie', buildSessionCookieHeader(sessionToken))

          return new Response(null, { status: 302, headers })
        } catch (err) {
          const errorCode =
            err instanceof AppError && err.message === 'account_disabled'
              ? 'disabled'
              : 'auth_failed'
          if (errorCode !== 'disabled') {
            console.error('AuthSCH OIDC callback error:', err)
          }
          return new Response(null, {
            status: 302,
            headers: {
              Location: `${baseUrl}/login?error=${errorCode}`,
              'Set-Cookie': clearOidcCookie,
            },
          })
        }
      },
    },
  },
})
