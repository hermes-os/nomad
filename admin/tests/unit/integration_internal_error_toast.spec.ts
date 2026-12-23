import { test } from '@japa/runner'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'

/**
 * The generic "An internal error occurred" toast is an error, so it stays as long as every
 * other error toast (NotificationProvider's error default), not the 5 s of an info toast.
 */

let vite: ViteDevServer

test.group('Internal error toast | duration', (group) => {
  group.setup(async () => {
    const appRoot = new URL('../../', import.meta.url)
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-integration-internal-error-vite'),
      logLevel: 'error',
      appType: 'custom',
      resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    return () => vite.close()
  })

  test('the internal error toast gets the error default', async ({ assert }) => {
    const util = await vite.ssrLoadModule('/inertia/lib/util.ts')
    const provider = await vite.ssrLoadModule('/inertia/providers/NotificationProvider.tsx')
    const shown: Array<{ type: string; duration?: number }> = []
    util.setGlobalNotificationCallback((toast: { type: string; duration?: number }) =>
      shown.push(toast)
    )
    const original = console.error
    console.error = () => {}
    try {
      util.reportInternalError(new Error('boom'))
    } finally {
      console.error = original
    }
    assert.lengthOf(shown, 1)
    assert.equal(shown[0].type, 'error')
    assert.equal(provider.toastDuration(shown[0]), provider.DEFAULT_DURATION_MS.error)
    assert.isAbove(provider.toastDuration(shown[0]), 5000)
  })
})
