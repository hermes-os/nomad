import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AxiosError, AxiosHeaders } from 'axios'
import { ZimService } from '#services/zim_service'

// The /api contract, through the real HTTP stack (start/kernel.ts, start/routes.ts and the
// exception handler): every /api error is answered in JSON, unknown /api paths included, while
// pages outside /api keep their HTML error pages. Before the force-JSON middleware was registered,
// an unknown /api path got the HTML 404 page and a validation failure sent with no Accept header
// rendered as HTML. Only GET requests are sent, and nothing reaches a database or the network:
// each request either fails validation, matches no route, or reaches a stubbed service.

function kiwixRefused(status?: number) {
  const config = {
    url: 'https://opds.library.kiwix.org/catalog/v2/entries',
    headers: new AxiosHeaders(),
  }
  return new AxiosError(
    status ? `Request failed with status code ${status}` : 'connect ECONNREFUSED',
    status ? 'ERR_BAD_REQUEST' : 'ECONNREFUSED',
    config,
    {},
    status ? { status, statusText: '', headers: {}, config, data: 'refused' } : undefined
  )
}

test.group('/api error contract over HTTP', (group) => {
  let base = ''

  group.setup(async () => {
    const server = await app.container.make('server')
    await server.boot()
    const httpServer: Server = createServer(server.handle.bind(server))
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`
    return () => new Promise<void>((resolve) => httpServer.close(() => resolve()))
  })

  group.each.teardown(() => app.container.restore(ZimService))

  /** GET `path` with exactly these headers (fetch adds `accept: *\/*` unless one is given). */
  async function get(path: string, headers: Record<string, string> = {}) {
    const res = await fetch(`${base}${path}`, { headers })
    return {
      status: res.status,
      type: res.headers.get('content-type') ?? '',
      text: await res.text(),
    }
  }

  test('an unknown /api path answers a JSON 404, whatever the Accept header', async ({
    assert,
  }) => {
    for (const accept of ['*/*', 'text/html', 'text/html,application/xhtml+xml']) {
      const res = await get('/api/no-such-endpoint', { accept })
      assert.equal(res.status, 404, accept)
      assert.include(res.type, 'application/json', accept)
      assert.include(JSON.parse(res.text).message, '/api/no-such-endpoint', accept)
    }
  })

  test('a validation failure on /api is a JSON 422 even with an HTML Accept header', async ({
    assert,
  }) => {
    for (const accept of ['*/*', 'text/html']) {
      const res = await get('/api/zim/list-remote?count=abc', { accept })
      assert.equal(res.status, 422, accept)
      assert.include(res.type, 'application/json', accept)
      assert.equal(JSON.parse(res.text).errors[0].field, 'count', accept)
    }
  })

  test('a page outside /api keeps its HTML error page', async ({ assert }) => {
    const res = await get('/no-such-page', { accept: 'text/html' })
    assert.equal(res.status, 404)
    assert.include(res.type, 'text/html')
  })

  test('the health route still answers', async ({ assert }) => {
    const res = await get('/api/health')
    assert.equal(res.status, 200)
    assert.deepEqual(JSON.parse(res.text), { status: 'ok' })
  })

  test('a Kiwix catalogue refusal answers 502 naming the catalogue, not its 403', async ({
    assert,
  }) => {
    app.container.swap(
      ZimService,
      () => ({ listRemote: () => Promise.reject(kiwixRefused(403)) }) as any
    )
    const res = await get('/api/zim/list-remote?start=0&count=12', { accept: 'application/json' })
    assert.equal(res.status, 502)
    assert.include(res.type, 'application/json')
    assert.equal(
      JSON.parse(res.text).message,
      'The Kiwix catalogue answered with an error (HTTP 403).'
    )
  })

  test('an unreachable Kiwix catalogue answers 503', async ({ assert }) => {
    app.container.swap(
      ZimService,
      () => ({ listRemote: () => Promise.reject(kiwixRefused()) }) as any
    )
    const res = await get('/api/zim/list-remote?start=0&count=12', { accept: 'application/json' })
    assert.equal(res.status, 503)
    assert.equal(JSON.parse(res.text).message, 'The Kiwix catalogue could not be reached.')
  })

  test('a Kiwix answer that is not an OPDS feed answers 502 naming the catalogue', async ({
    assert,
  }) => {
    app.container.swap(
      ZimService,
      () =>
        ({
          listRemote: () =>
            Promise.reject(new Error('Invalid response format from remote library')),
        }) as any
    )
    const res = await get('/api/zim/list-remote?start=0&count=12', { accept: 'application/json' })
    assert.equal(res.status, 502)
    assert.include(res.type, 'application/json')
    assert.equal(
      JSON.parse(res.text).message,
      'The Kiwix catalogue sent an answer Nomad could not read.'
    )
  })
})
