import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { HttpContextFactory, RequestFactory, ResponseFactory } from '@adonisjs/core/factories/http'
import HttpExceptionHandler from '#exceptions/handler'
import KVStore from '#models/kv_store'
import { invalidateAssistantNameCache, resolveAssistantName } from '../../config/inertia.js'

// In production the status pages used to receive the raw exception, which Inertia serialised
// into the page: the stack trace (absolute paths, dependency versions) and, for axios errors,
// the outgoing request's URL and headers. Only a message and the status may reach the client.
// Development keeps the full error for debugging.

function axiosLikeError() {
  return Object.assign(new Error('connect ECONNREFUSED 10.0.0.9:443'), {
    status: 502,
    code: 'ECONNREFUSED',
    config: {
      url: 'https://upstream.example/base-assets.tar.gz',
      headers: { Authorization: 'Bearer sekrit' },
    },
  })
}

/**
 * A real HttpContext for a request with this Accept header, with Inertia stubbed. With
 * `renderFails`, the render rejects the way Inertia does when its shared data needs the database
 * and the database is down.
 */
function makeCtx(accept: string, renderFails = false) {
  const req = new IncomingMessage(new Socket())
  req.method = 'GET'
  req.url = '/maps'
  req.headers = { accept }
  const res = new ServerResponse(req)
  const ctx = new HttpContextFactory()
    .merge({
      request: new RequestFactory().merge({ req, res }).create(),
      response: new ResponseFactory().merge({ req, res }).create(),
    })
    .create()
  const rendered: { page?: string; props?: unknown } = {}
  ;(ctx as any).inertia = {
    async render(page: string, props: unknown) {
      if (renderFails) throw new Error('connect ECONNREFUSED 10.0.0.9:3306')
      rendered.page = page
      rendered.props = props
      return '<html>page</html>'
    },
  }
  return { ctx, rendered }
}

/** Run `fn` with app.inProduction forced to `value` (the handler reads it at construction). */
async function asEnvironment<T>(production: boolean, fn: () => Promise<T>): Promise<T> {
  Object.defineProperty(app, 'inProduction', { value: production, configurable: true })
  try {
    return await fn()
  } finally {
    delete (app as any).inProduction
  }
}

const leaks = (value: unknown) => {
  const text = JSON.stringify(value) ?? ''
  return ['sekrit', 'upstream.example', 'stack', 'config', 'node_modules', '10.0.0.9'].filter((s) =>
    text.includes(s)
  )
}

test.group('HttpExceptionHandler', () => {
  test('production: the 5xx page receives a generic message and the status only', async ({
    assert,
  }) => {
    const { ctx, rendered } = makeCtx('text/html')
    await asEnvironment(true, () => new HttpExceptionHandler().handle(axiosLikeError(), ctx))
    assert.equal(rendered.page, 'errors/server_error')
    assert.deepEqual(rendered.props, { error: { message: 'Something went wrong.', status: 502 } })
    assert.equal(ctx.response.getStatus(), 502)
    assert.deepEqual(leaks(ctx.response.getBody()), [])
  })

  test('production: a JSON client gets a JSON body with the generic message', async ({
    assert,
  }) => {
    const { ctx, rendered } = makeCtx('application/json, text/plain, */*')
    await asEnvironment(true, () => new HttpExceptionHandler().handle(axiosLikeError(), ctx))
    assert.isUndefined(rendered.page)
    assert.equal(ctx.response.getStatus(), 502)
    assert.deepEqual(ctx.response.getBody(), { message: 'Something went wrong.' })
  })

  test('production: the 404 page receives no error object at all', async ({ assert }) => {
    const { ctx, rendered } = makeCtx('text/html')
    const error = Object.assign(new Error('Request failed with status code 404'), {
      status: 404,
      config: { headers: { Authorization: 'Bearer sekrit' } },
    })
    await asEnvironment(true, () => new HttpExceptionHandler().handle(error, ctx))
    assert.equal(rendered.page, 'errors/not_found')
    assert.deepEqual(rendered.props, {})
    assert.equal(ctx.response.getStatus(), 404)
  })

  test('production: a 5xx page that cannot render falls back to a plain generic page', async ({
    assert,
  }) => {
    const { ctx } = makeCtx('text/html', true)
    await asEnvironment(true, () => new HttpExceptionHandler().handle(axiosLikeError(), ctx))
    assert.equal(ctx.response.getStatus(), 502)
    const body = String(ctx.response.getBody())
    assert.include(body, 'Something went wrong.')
    assert.notInclude(body, 'ECONNREFUSED')
    assert.deepEqual(leaks(body), [])
    assert.match(String(ctx.response.getHeader('content-type')), /^text\/html/)
  })

  test('production: a 404 page that cannot render falls back to a plain page', async ({
    assert,
  }) => {
    const { ctx } = makeCtx('text/html', true)
    const error = Object.assign(new Error('Cannot GET:/nowhere'), { status: 404 })
    await asEnvironment(true, () => new HttpExceptionHandler().handle(error, ctx))
    assert.equal(ctx.response.getStatus(), 404)
    const body = String(ctx.response.getBody())
    assert.include(body, 'Page not found.')
    assert.notInclude(body, 'ECONNREFUSED')
  })

  test('development: status pages stay off and the error keeps its stack for debugging', async ({
    assert,
  }) => {
    const { ctx, rendered } = makeCtx('application/json')
    await asEnvironment(false, () => new HttpExceptionHandler().handle(axiosLikeError(), ctx))
    assert.isUndefined(rendered.page)
    assert.equal(ctx.response.getStatus(), 502)
    const body = ctx.response.getBody()
    assert.equal(body.message, 'connect ECONNREFUSED 10.0.0.9:443')
    assert.isAbove(body.frames.length, 0)
  })
})

test.group('Inertia shared data without the database', (group) => {
  const original = KVStore.getValue
  group.each.setup(() => invalidateAssistantNameCache())
  group.each.teardown(() => {
    KVStore.getValue = original
    invalidateAssistantNameCache()
  })

  // Every page, the status pages included, resolves the assistant name. If that query throws
  // while the database is down, the 500 page for the outage cannot render either.
  test('the assistant name falls back to the default and is not cached', async ({ assert }) => {
    KVStore.getValue = (async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.9:3306')
    }) as typeof KVStore.getValue
    assert.equal(await resolveAssistantName(), 'AI Assistant')

    KVStore.getValue = (async () => 'Scout') as typeof KVStore.getValue
    assert.equal(await resolveAssistantName(), 'Scout')
  })
})
