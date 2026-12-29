import { createFileRoute } from '@tanstack/react-router'
import { errorResponse } from '~/server/errors'
import { loadImageBytes } from '~/server/uploads'

export const Route = createFileRoute('/api/uploads/$filename')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const { bytes, mediaType } = await loadImageBytes(params.filename)
          return new Response(bytes as unknown as BodyInit, {
            status: 200,
            headers: {
              'Content-Type': mediaType,
              'Cache-Control': 'public, max-age=86400',
              'X-Content-Type-Options': 'nosniff',
            },
          })
        } catch (err) {
          return errorResponse(err)
        }
      },
    },
  },
})
