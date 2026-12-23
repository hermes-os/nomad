import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { HttpContextFactory, RequestFactory, ResponseFactory } from '@adonisjs/core/factories/http'
import { AxiosError, AxiosHeaders } from 'axios'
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
 * A real HttpContext for a request with this Accept header (none when undefined), with Inertia
 * stubbed. With `renderFails`, the render rejects the way Inertia does when its shared data needs
 * the database and the database is down.
 */
function makeCtx(accept: string | undefined, { url = '/maps', renderFails = false } = {}) {
  const req = new IncomingMessage(new Socket())
  req.method = 'GET'
  req.url = url
  req.headers = accept === undefined ? {} : { accept }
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
    const { ctx } = makeCtx('text/html', { renderFails: true })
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
    const { ctx } = makeCtx('text/html', { renderFails: true })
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

/** A real AxiosError for a call to `url`: answered with `status`, or never answered. */
function outboundAxiosError(url: string, status?: number) {
  const config = { url, headers: new AxiosHeaders({ Authorization: 'Bearer sekrit' }) }
  return new AxiosError(
    status ? `Request failed with status code ${status}` : 'connect ECONNREFUSED 10.0.0.9:443',
    status ? 'ERR_BAD_REQUEST' : 'ECONNREFUSED',
    config,
    {},
    status ? { status, statusText: '', headers: {}, config, data: 'denied' } : undefined
  )
}

// An unknown /api path used to get the HTML 404 page, and a failed outbound call answered with the
// remote server's status (a 403 from a catalogue read as the browser being refused).
test.group('HttpExceptionHandler: /api and outbound calls', () => {
  test('production: a 404 on an /api path is JSON, even with no Accept header', async ({
    assert,
  }) => {
    for (const accept of [undefined, 'text/html']) {
      const { ctx, rendered } = makeCtx(accept, { url: '/api/no-such-endpoint' })
      const error = Object.assign(new Error('Cannot GET:/api/no-such-endpoint'), { status: 404 })
      await asEnvironment(true, () => new HttpExceptionHandler().handle(error, ctx))
      assert.isUndefined(rendered.page, String(accept))
      assert.equal(ctx.response.getStatus(), 404)
      assert.deepEqual(ctx.response.getBody(), { message: 'Cannot GET:/api/no-such-endpoint' })
    }
  })

  test('production: a 5xx on an /api path is JSON, even with no Accept header', async ({
    assert,
  }) => {
    const { ctx, rendered } = makeCtx(undefined, { url: '/api/system/info' })
    await asEnvironment(true, () => new HttpExceptionHandler().handle(new Error('boom'), ctx))
    assert.isUndefined(rendered.page)
    assert.equal(ctx.response.getStatus(), 500)
    assert.deepEqual(ctx.response.getBody(), { message: 'Something went wrong.' })
  })

  test('production: a remote 403 answers 502 naming the remote host, and nothing else', async ({
    assert,
  }) => {
    const { ctx } = makeCtx('application/json', { url: '/api/content-updates/check' })
    const error = outboundAxiosError('https://catalog.example.org/v2/entries?key=abc', 403)
    await asEnvironment(true, () => new HttpExceptionHandler().handle(error, ctx))
    assert.equal(ctx.response.getStatus(), 502)
    assert.deepEqual(ctx.response.getBody(), {
      message: 'The remote server at catalog.example.org answered with an error (HTTP 403).',
    })
    assert.deepEqual(leaks(ctx.response.getBody()), [])
  })

  test('production: an unreachable remote server answers 503', async ({ assert }) => {
    const { ctx } = makeCtx('application/json', { url: '/api/maps/styles' })
    const error = outboundAxiosError('https://catalog.example.org/v2/entries')
    await asEnvironment(true, () => new HttpExceptionHandler().handle(error, ctx))
    assert.equal(ctx.response.getStatus(), 503)
    assert.deepEqual(ctx.response.getBody(), {
      message: 'The remote server at catalog.example.org could not be reached.',
    })
  })

  test('production: a remote 404 is a 502 too, not the not-found page', async ({ assert }) => {
    const { ctx, rendered } = makeCtx('text/html', { url: '/settings/maps' })
    const error = outboundAxiosError('https://catalog.example.org/missing.json', 404)
    await asEnvironment(true, () => new HttpExceptionHandler().handle(error, ctx))
    assert.equal(rendered.page, 'errors/server_error')
    assert.deepEqual(rendered.props, {
      error: {
        message: 'The remote server at catalog.example.org answered with an error (HTTP 404).',
        status: 502,
      },
    })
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
