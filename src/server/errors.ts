export class AppError extends Error {
  readonly status: number
  readonly fieldErrors?: Record<string, string>

  constructor(status: number, message: string, fieldErrors?: Record<string, string>) {
    super(message)
    this.name = 'AppError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

export function errorResponse(err: unknown): Response {
  if (err instanceof AppError) {
    return Response.json(
      {
        status: err.status,
        detail: err.message,
        ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
      },
      { status: err.status },
    )
  }
  console.error('Unhandled server error:', err)
  return Response.json(
    { status: 500, detail: 'Váratlan szerverhiba történt.' },
    { status: 500 },
  )
}
