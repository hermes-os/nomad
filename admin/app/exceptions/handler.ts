import app from '@adonisjs/core/services/app'
import { Exception } from '@adonisjs/core/exceptions'
import { HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'
import axios from 'axios'
import { isApiPath } from '#middleware/force_json_response_middleware'

/**
 * A call Nomad made to another server failed. Nomad answers 502 when that server answered with an
 * error and 503 when it could not be reached, never with the remote server's own status: a 403
 * from the Kiwix catalogue must not read as if the browser were not allowed to ask. The message is
 * built here and names only the service, so it is safe to show in production too.
 */
export class RemoteServiceError extends Exception {}

/**
 * The RemoteServiceError for a failed outbound axios call to `service` (for example "The Kiwix
 * catalogue"), or null when `error` is not one. Without `service`, the server is named by its host.
 */
export function toRemoteServiceError(error: unknown, service?: string): RemoteServiceError | null {
  if (error instanceof RemoteServiceError) return error
  if (!axios.isAxiosError(error)) return null
  const name = service ?? remoteServiceName(error.config?.url, error.config?.baseURL)
  const status = error.response?.status
  if (status !== undefined) {
    return new RemoteServiceError(`${name} answered with an error (HTTP ${status}).`, {
      status: 502,
      code: 'E_REMOTE_SERVICE_FAILED',
      cause: error,
    })
  }
  return new RemoteServiceError(`${name} could not be reached.`, {
    status: 503,
    code: 'E_REMOTE_SERVICE_UNREACHABLE',
    cause: error,
  })
}

/** "The remote server at <host>", or "A remote server" when the URL has no readable host. */
function remoteServiceName(url: string | undefined, baseURL: string | undefined): string {
  const host = url && URL.canParse(url, baseURL) ? new URL(url, baseURL).hostname : ''
  return host ? `The remote server at ${host}` : 'A remote server'
}

export default class HttpExceptionHandler extends ExceptionHandler {
  /**
   * In debug mode, the exception handler will display verbose errors
   * with pretty printed stack traces.
   */
  protected debug = !app.inProduction

  /**
   * Status pages are used to display a custom HTML pages for certain error
   * codes. You might want to enable them in production only, but feel
   * free to enable them in development as well.
   */
  protected renderStatusPages = app.inProduction

  /**
   * Status pages is a collection of error code range and a callback
   * to return the HTML contents to send as a response.
   */
  protected statusPages: Record<StatusPageRange, StatusPageRenderer> = {
    // Only a message and the status leave the server. The raw exception, serialised into the page,
    // would carry its stack trace (absolute paths, dependency versions) and, for an axios error,
    // the outgoing request's URL and headers. report() has already logged all of that.
    // An /api path answers JSON, also when no route matches it.
    '404': (error, ctx) => {
      if (isApiPath(ctx.request.url())) {
        return ctx.response.status(404).send({ message: error.message })
      }
      return ctx.inertia.render('errors/not_found', {})
    },
    '500..599': (error, ctx) => {
      const status = typeof error.status === 'number' ? error.status : 500
      const message =
        app.inProduction && !(error instanceof RemoteServiceError)
          ? 'Something went wrong.'
          : error.message
      if (isApiPath(ctx.request.url()) || ctx.request.accepts(['html', 'json']) === 'json') {
        return ctx.response.status(status).send({ message })
      }
      return ctx.inertia.render('errors/server_error', { error: { message, status } })
    },
  }

  /**
   * The method is used for handling errors and returning
   * response to the client
   */
  async handle(error: unknown, ctx: HttpContext) {
    return super.handle(toRemoteServiceError(error) ?? error, ctx)
  }

  /**
   * The method is used to report error to the logging service or
   * the a third party error monitoring service.
   *
   * @note You should not attempt to send a response from this method.
   */
  async report(error: unknown, ctx: HttpContext) {
    // A failed outbound call is logged as the 502 or 503 it answers, with the server it named.
    return super.report(toRemoteServiceError(error) ?? error, ctx)
  }
}
