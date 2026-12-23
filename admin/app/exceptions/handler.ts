import app from '@adonisjs/core/services/app'
import { HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'

const GENERIC_MESSAGE = 'Something went wrong.'

/**
 * Render a status page, or send a plain self-contained page when rendering fails. The Inertia
 * page resolves shared data and the Vite manifest; if one of those fails too (the database being
 * down is the usual case), Adonis would otherwise answer with the render error's raw message as
 * plain text, e.g. the database host and port.
 */
async function renderOrFallback(
  ctx: HttpContext,
  status: number,
  message: string,
  render: () => unknown
) {
  try {
    return await render()
  } catch (renderError) {
    ctx.logger.error({ err: renderError }, 'Status page could not render; sent the plain fallback')
    const html =
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta name="color-scheme" content="light dark"><title>Nomad</title></head>' +
      '<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5">' +
      `<h1>${status}</h1><p>${message}</p><p><a href="/home">Go to the home page</a></p>` +
      '</body></html>'
    return ctx.response.status(status).header('content-type', 'text/html; charset=utf-8').send(html)
  }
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
    '404': (_error, ctx) =>
      renderOrFallback(ctx, 404, 'Page not found.', () =>
        ctx.inertia.render('errors/not_found', {})
      ),
    '500..599': (error, ctx) => {
      const status = typeof error.status === 'number' ? error.status : 500
      const message = app.inProduction ? GENERIC_MESSAGE : error.message
      if (ctx.request.accepts(['html', 'json']) === 'json') {
        return ctx.response.status(status).send({ message })
      }
      return renderOrFallback(ctx, status, GENERIC_MESSAGE, () =>
        ctx.inertia.render('errors/server_error', { error: { message, status } })
      )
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
