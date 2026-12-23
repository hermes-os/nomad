import { test } from '@japa/runner'
import { createServer as createHttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'

/**
 * What the request helpers in inertia/lib/api.ts that Supply Depot, the map and the chat use
 * give their caller when a request fails. The real module is loaded through Vite, and its
 * client is pointed at a local server that answers the way the Nomad server does.
 */

let answer = { status: 200, body: {} as unknown }
const server = createHttpServer((_request, response) => {
  response.writeHead(answer.status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(answer.body))
})

let vite: ViteDevServer
let api: any
const toasts: string[] = []

/** Runs `request` against this answer: what it resolved to and the toasts it showed. */
async function whenTheServerAnswers(
  status: number,
  body: unknown,
  request: () => Promise<unknown>
) {
  answer = { status, body }
  toasts.length = 0
  const quiet = [console.error, console.warn]
  console.error = console.warn = () => {}
  try {
    return { result: await request(), toasts: [...toasts] }
  } finally {
    ;[console.error, console.warn] = quiet
  }
}

test.group('api.ts: Supply Depot, map pin and chat requests that fail', (group) => {
  group.setup(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const appRoot = new URL('../../', import.meta.url)
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-depot-api-answers-vite'),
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
    return async () => {
      await vite.close()
      server.close()
    }
  })

  test("a versioned update the server refuses gets the server's reason", async ({ assert }) => {
    const refused = { success: false, message: 'Could not pull kiwix-serve:3.8.0' }
    assert.deepEqual(
      await whenTheServerAnswers(400, refused, () =>
        api.updateService('nomad_kiwix_server', '3.8.0')
      ),
      { result: refused, toasts: [] }
    )
    // Without a reason it is still reported as an internal error.
    const bare = await whenTheServerAnswers(500, {}, () =>
      api.updateService('nomad_kiwix_server', '3.8.0')
    )
    assert.isUndefined(bare.result)
    assert.lengthOf(bare.toasts, 1)
  })

  test('deleting a map pin says whether it worked', async ({ assert }) => {
    assert.deepEqual(await whenTheServerAnswers(200, {}, () => api.deleteMapMarker(7)), {
      result: true,
      toasts: [],
    })
    const failed = await whenTheServerAnswers(500, {}, () => api.deleteMapMarker(7))
    assert.isUndefined(failed.result)
    assert.lengthOf(failed.toasts, 1)
    assert.match(failed.toasts[0], /^An internal error occurred\./)
  })

  test('the knowledge base collections fail without a toast while Qdrant is down', async ({
    assert,
  }) => {
    assert.deepEqual(
      await whenTheServerAnswers(500, { message: 'connect ECONNREFUSED' }, () =>
        api.getKnowledgeCollections()
      ),
      { result: undefined, toasts: [] }
    )
    const listed = { collections: ['medical'] }
    assert.deepEqual(await whenTheServerAnswers(200, listed, () => api.getKnowledgeCollections()), {
      result: listed,
      toasts: [],
    })
  })
})
