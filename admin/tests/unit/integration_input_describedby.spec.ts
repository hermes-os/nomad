import { test } from '@japa/runner'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import { createServer, type ViteDevServer } from 'vite'

/**
 * Input describes its field by its help text. A caller that adds its own description (an
 * error message, a preview) must keep the help text read out as well.
 */

let vite: ViteDevServer
let Input: React.FC<Record<string, unknown>>

const describedBy = (html: string) => /<input[^>]*aria-describedby="([^"]*)"/.exec(html)?.[1]

test.group('Input | aria-describedby', (group) => {
  group.setup(async () => {
    const appRoot = new URL('../../', import.meta.url)
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-integration-input-vite'),
      logLevel: 'error',
      appType: 'custom',
      esbuild: { jsx: 'automatic' },
      resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    const module = await vite.ssrLoadModule('/inertia/components/inputs/Input.tsx')
    Input = module.default
    return () => vite.close()
  })

  const render = (props: Record<string, unknown>) =>
    ReactDOMServer.renderToStaticMarkup(
      React.createElement(Input, { name: 'url', label: 'URL', ...props })
    )

  test("the help text and the caller's description are both read", ({ assert }) => {
    const html = render({ 'helpText': 'Where the app lives', 'aria-describedby': 'url-error' })
    assert.equal(describedBy(html), 'url-help url-error')
  })

  test('either alone is kept, and none gives no attribute', ({ assert }) => {
    assert.equal(describedBy(render({ helpText: 'Where the app lives' })), 'url-help')
    assert.equal(describedBy(render({ 'aria-describedby': 'url-preview' })), 'url-preview')
    assert.isUndefined(describedBy(render({})))
  })

  test('the help text is named once when the caller lists it too', ({ assert }) => {
    // The Advanced settings page passed "url-help url-error", which came out as
    // "url-help url-help url-error", so a screen reader read the help text twice.
    const html = render({
      'helpText': 'Where the app lives',
      'aria-describedby': 'url-help  url-error',
    })
    assert.equal(describedBy(html), 'url-help url-error')
  })
})
