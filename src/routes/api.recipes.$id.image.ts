import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '~/server/auth'
import { AppError, errorResponse } from '~/server/errors'
import { setRecipeImage } from '~/server/recipes'
import { storeUploadedFile } from '~/server/uploads'

export const Route = createFileRoute('/api/recipes/$id/image')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const user = await requireUser(request)
          const id = Number(params.id)
          if (!Number.isInteger(id) || id <= 0) {
            throw new AppError(400, 'Érvénytelen recept azonosító.')
          }
          const formData = await request.formData()
          const file = formData.get('file')
          if (!(file instanceof File)) {
            throw new AppError(400, 'Hiányzó képfájl.')
          }
          const filename = await storeUploadedFile(file)
          const res = await setRecipeImage(id, filename, user)
          return Response.json(res, { status: 200 })
        } catch (err) {
          return errorResponse(err)
        }
      },
      DELETE: async ({ request, params }) => {
        try {
          const user = await requireUser(request)
          const id = Number(params.id)
          if (!Number.isInteger(id) || id <= 0) {
            throw new AppError(400, 'Érvénytelen recept azonosító.')
          }
          await setRecipeImage(id, null, user)
          return new Response(null, { status: 204 })
        } catch (err) {
          return errorResponse(err)
        }
      },
    },
  },
})
