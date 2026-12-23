import app from '@adonisjs/core/services/app'
import { HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'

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
    '404': (_error, { inertia }) => inertia.render('errors/not_found', {}),
    '500..599': (error, ctx) => {
      const status = typeof error.status === 'number' ? error.status : 500
      const message = app.inProduction ? 'Something went wrong.' : error.message
      if (ctx.request.accepts(['html', 'json']) === 'json') {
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
    return super.handle(error, ctx)
  }

  /**
   * The method is used to report error to the logging service or
   * the a third party error monitoring service.
   *
   * @note You should not attempt to send a response from this method.
   */
  async report(error: unknown, ctx: HttpContext) {
    return super.report(error, ctx)
  }
}
