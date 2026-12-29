import { createFileRoute } from '@tanstack/react-router'
import { getBaseUrl } from '~/server/auth'
import { errorResponse } from '~/server/errors'
import { createMcpServerForUser } from '~/server/mcp'
import { verifyMcpBearerToken } from '~/server/mcpTokens'

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Max-Age': '86400',
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    headers.set(key, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function unauthorizedResponse(): Response {
  return withCors(
    Response.json(
      {
        status: 401,
        error: 'unauthorized',
        detail: 'Érvényes Bearer token szükséges.',
      },
      {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer' },
      },
    ),
  )
}

async function handleRequest(request: Request): Promise<Response> {
  try {
    const user = await verifyMcpBearerToken(request.headers.get('authorization'))
    if (!user) {
      return unauthorizedResponse()
    }

    const { transport } = await createMcpServerForUser(user, {
      baseUrl: getBaseUrl(request),
    })
    const response = await transport.handleRequest(request)
    return withCors(response)
  } catch (err) {
    return withCors(errorResponse(err))
  }
}

function preflightResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      ...CORS_HEADERS,
      Allow: 'GET, POST, DELETE, OPTIONS',
    },
  })
}

export const Route = createFileRoute('/mcp')({
  server: {
    handlers: {
      GET: async ({ request }) => handleRequest(request),
      POST: async ({ request }) => handleRequest(request),
      DELETE: async ({ request }) => handleRequest(request),
      OPTIONS: async () => preflightResponse(),
    },
  },
})
