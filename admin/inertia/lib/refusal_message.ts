/**
 * The reason the server gave for refusing a request: the `message` of a 4xx JSON answer, or the
 * first message of a validation error list. Null for anything else (no answer at all, a 5xx, a
 * body without a message), which stays a generic failure.
 */
export function refusalMessage(error: unknown): string | null {
  const response = (error as { response?: { status?: unknown; data?: unknown } } | null)?.response
  const status = response?.status
  if (typeof status !== 'number' || status < 400 || status >= 500) return null

  const data = response?.data as { message?: unknown; errors?: Array<{ message?: unknown }> } | null
  const message = data?.message ?? (Array.isArray(data?.errors) ? data.errors[0]?.message : null)
  return typeof message === 'string' && message.trim() ? message.trim() : null
}
