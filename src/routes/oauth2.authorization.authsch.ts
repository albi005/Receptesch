import { createFileRoute } from '@tanstack/react-router'
import * as client from 'openid-client'
import {
  getBaseUrl,
  getOidcConfig,
  isOidcConfigured,
  OIDC_STATE_COOKIE_NAME,
  sanitizeReturnTo,
} from '~/server/auth'

export const Route = createFileRoute('/oauth2/authorization/authsch')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const reqUrl = new URL(request.url)
        const returnTo = sanitizeReturnTo(reqUrl.searchParams.get('returnTo'))

        if (!isOidcConfigured()) {
          return Response.redirect(
            new URL(`/login?error=not_configured&returnTo=${encodeURIComponent(returnTo)}`, getBaseUrl(request)),
            302,
          )
        }

        try {
          const config = await getOidcConfig()
          const state = client.randomState()
          const nonce = client.randomNonce()
          const redirectUri = `${getBaseUrl(request)}/login/oauth2/code/authsch`

          const authUrl = client.buildAuthorizationUrl(config, {
            redirect_uri: redirectUri,
            scope: 'openid profile email pek.sch.bme.hu:profile',
            state,
            nonce,
          })

          const payload = Buffer.from(
            JSON.stringify({ state, nonce, returnTo }),
            'utf8',
          ).toString('base64url')

          const isSecure =
            process.env.RECEPTESCH_COOKIE_SECURE === 'true' ||
            (process.env.RECEPTESCH_COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production')

          const cookieParts = [
            `${OIDC_STATE_COOKIE_NAME}=${payload}`,
            'Path=/',
            'HttpOnly',
            'SameSite=Lax',
            'Max-Age=600',
          ]
          if (isSecure) cookieParts.push('Secure')

          return new Response(null, {
            status: 302,
            headers: {
              Location: authUrl.href,
              'Set-Cookie': cookieParts.join('; '),
            },
          })
        } catch (err) {
          console.error('AuthSCH OIDC start error:', err)
          return Response.redirect(
            new URL('/login?error=auth_failed', getBaseUrl(request)),
            302,
          )
        }
      },
    },
  },
})
