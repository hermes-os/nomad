/*
|--------------------------------------------------------------------------
| HTTP kernel file
|--------------------------------------------------------------------------
|
| The HTTP kernel file is used to register the middleware with the server
| or the router.
|
*/

import router from '@adonisjs/core/services/router'
import server from '@adonisjs/core/services/server'

/**
 * The error handler is used to convert an exception
 * to an HTTP response.
 */
server.errorHandler(() => import('#exceptions/handler'))

/**
 * The server middleware stack runs middleware on all the HTTP
 * requests, even if there is no route registered for
 * the request URL.
 */
server.use([
  () => import('#middleware/container_bindings_middleware'),
  // Answers 421 to a Host or X-Forwarded-Host name Nomad was not told it is reached at, which
  // closes DNS rebinding for reads and writes. Runs before every other middleware but the
  // container bindings, so it covers static files and pages too.
  () => import('#middleware/host_guard_middleware'),
  // Every /api request is answered in JSON, errors and unknown /api paths included. Server-level
  // so the router's 404 for an unmatched /api path is covered too.
  () => import('#middleware/force_json_response_middleware'),
  // Rejects writes a browser sent from another site, before anything else runs (there is no CSRF
  // token: Nomad has no session). Server-level so unmatched routes and static files are covered too.
  () => import('#middleware/cross_site_guard_middleware'),
  // Must precede @adonisjs/cors: it ends unmatched-origin preflights (#endPreFlight)
  // before this middleware would ever see them, since config/cors.ts allows no origin.
  () => import('#middleware/maps_cors_middleware'),
  () => import('@adonisjs/cors/cors_middleware'),
  () => import('@adonisjs/vite/vite_middleware'),
  () => import('@adonisjs/inertia/inertia_middleware'),
  () => import('@adonisjs/static/static_middleware'),
  () => import('#middleware/maps_static_middleware')
])

/**
 * The router middleware stack runs middleware on all the HTTP
 * requests with a registered route.
 */
router.use([
  // Deletes spooled multipart files the handler did not move into place. Ahead of the bodyparser
  // so it also cleans up after a body that failed to parse.
  () => import('#middleware/multipart_cleanup_middleware'),
  () => import('@adonisjs/core/bodyparser_middleware'),
  // () => import('@adonisjs/session/session_middleware'),
  () => import('@adonisjs/shield/shield_middleware'),
  () => import('#middleware/compression_middleware'),
])

/**
 * Named middleware collection must be explicitly assigned to
 * the routes or the routes group.
 */
export const middleware = router.named({})
