import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * True for `/api` and every path under it. `url` is a path (`request.url()`), without the query
 * string.
 */
export function isApiPath(url: string): boolean {
  return url === '/api' || url.startsWith('/api/')
}

/**
 * Makes every `/api` request accept only `application/json`, whatever Accept header it came with,
 * so the framework answers it in JSON: validation errors (which render as HTML for a request with no
 * Accept header), the router's 404 for an unknown path and every other error the exception handler
 * renders. Pages outside `/api` keep their content negotiation and their HTML error pages.
 *
 * Registered as server middleware, so it also runs for an `/api` path no route matches.
 */
export default class ForceJsonResponseMiddleware {
  async handle({ request }: HttpContext, next: NextFn) {
    if (isApiPath(request.url())) {
      request.request.headers.accept = 'application/json'
    }
    return next()
  }
}
