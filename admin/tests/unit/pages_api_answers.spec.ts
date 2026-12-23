import * as assert from 'node:assert/strict'
import { createServer as createHttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'

/**
 * What the request helpers in inertia/lib/api.ts give a page when a request fails. The real
 * module is loaded through Vite (for its `~/` imports), and its client is pointed at a local
 * server that answers the way the Nomad server does.
 */

/** The next answer. Status 0 drops the connection instead: no answer at all. */
let answer = { status: 200, body: {} as unknown }
const requests: string[] = []
const server = createHttpServer((request, response) => {
  requests.push(`${request.method} ${request.url}`)
  if (answer.status === 0) {
    request.socket.destroy()
    return
  }
  response.writeHead(answer.status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(answer.body))
})

let vite: ViteDevServer
let api: any
const toasts: string[] = []

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const appRoot = new URL('../../', import.meta.url)
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(appRoot),
    cacheDir: join(tmpdir(), 'nomad-pages-api-answers-vite'),
    logLevel: 'error',
    appType: 'custom',
    resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  const apiModule = await vite.ssrLoadModule('/inertia/lib/api.ts')
  api = apiModule.default
  const util = await vite.ssrLoadModule('/inertia/lib/util.ts')
  util.setGlobalNotificationCallback((toast: { message: string }) => toasts.push(toast.message))
  const { port } = server.address() as AddressInfo
  api.client.defaults.baseURL = `http://127.0.0.1:${port}/api`
  api.client.defaults.proxy = false
})

after(async () => {
  await vite?.close()
  server.close()
})

/** Runs `request` against this answer: what it resolved to (or threw) and the toasts it showed. */
async function whenTheServerAnswers(
  status: number,
  body: unknown,
  request: () => Promise<unknown>
): Promise<{ result?: unknown; thrown?: unknown; toasts: string[] }> {
  answer = { status, body }
  toasts.length = 0
  // The generic toast also logs the error; keep that out of the test output.
  const log = console.error
  console.error = () => {}
  try {
    return { result: await request(), toasts: [...toasts] }
  } catch (thrown) {
    return { thrown, toasts: [...toasts] }
  } finally {
    console.error = log
  }
}

const refused = (message: string) => ({ success: false, message })

test("a custom app the server will not create, change or remove gets the server's reason", async () => {
  const app = { friendly_name: 'Wiki', image: 'nginx:1.27' }
  const cases: Array<[string, number, string, () => Promise<unknown>]> = [
    [
      'POST /api/system/services/custom',
      409,
      'A container named nomad_custom_wiki is left over from an earlier app. Remove that container on the host, or choose a different name.',
      () => api.createCustomApp(app),
    ],
    [
      'PUT /api/system/services/custom',
      400,
      'Reconfigure failed and was rolled back: port is already allocated',
      () => api.updateCustomApp({ service_name: 'nomad_custom_wiki', ...app }),
    ],
    [
      'DELETE /api/system/services/custom',
      500,
      'Could not remove the container of nomad_custom_wiki, so the app was kept. Check the server logs for details.',
      () => api.deleteCustomApp('nomad_custom_wiki'),
    ],
    [
      'POST /api/system/services/custom/update',
      400,
      'Reconfigure failed and was rolled back: pull access denied',
      () => api.updateCustomAppImage('nomad_custom_wiki'),
    ],
    [
      'POST /api/system/services/uninstall',
      500,
      'No such container: nomad_kiwix_server',
      () => api.uninstallService('nomad_kiwix_server'),
    ],
  ]
  for (const [route, status, message, request] of cases) {
    requests.length = 0
    const answered = await whenTheServerAnswers(status, refused(message), request)
    assert.deepEqual(requests, [route])
    // Supply Depot and the custom app form show `message` when `success` is false.
    assert.deepEqual(answered, { result: refused(message), toasts: [] }, route)
  }
})

test('a failure without a reason still gets the generic toast and resolves to undefined', async () => {
  const noReason: Array<[number, unknown]> = [
    [404, { error: 'Service nomad_custom_wiki not found' }],
    [409, { message: '  ' }],
    [500, {}],
    [0, null],
  ]
  for (const [status, body] of noReason) {
    const answered = await whenTheServerAnswers(status, body, () =>
      api.deleteCustomApp('nomad_custom_wiki')
    )
    assert.equal(answered.result, undefined, `${status} ${JSON.stringify(body)}`)
    assert.equal(answered.toasts.length, 1, `${status} ${JSON.stringify(body)}`)
    assert.match(answered.toasts[0], /^An internal error occurred\./)
  }
  // A request that works is handed on as it came.
  const created = { success: true, message: 'Installing', service_name: 'nomad_custom_wiki' }
  assert.deepEqual(
    await whenTheServerAnswers(200, created, () =>
      api.createCustomApp({ friendly_name: 'Wiki', image: 'nginx:1.27' })
    ),
    { result: created, toasts: [] }
  )
})

test('a global map lookup that fails, as it does offline, shows no toast', async () => {
  // Maps Manager hides the global map cards when the lookup fails; the query sees the failure.
  const answered = await whenTheServerAnswers(500, { message: 'Something went wrong.' }, () =>
    api.getGlobalMapInfo()
  )
  assert.ok(answered.thrown, 'the lookup fails')
  assert.deepEqual(answered.toasts, [])
})
