/**
 * The API Reference page (/reference) must keep the browser on this server. Scalar's defaults
 * reach Scalar's own services even with telemetry off: its default fonts come from
 * fonts.scalar.com, and on localhost the Ask AI agent queries api.scalar.com as the page loads,
 * while Generate MCP and the developer toolbar upload the API document to Scalar when clicked.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import OpenApiController from '#controllers/openapi_controller'

async function referencePage(): Promise<string> {
  let body = ''
  const response = {
    header: () => response,
    send: (value: string) => {
      body = value
    },
  }
  await new OpenApiController().reference({ response } as unknown as HttpContext)
  return body
}

/** The object passed to Scalar.createApiReference, evaluated as the browser would. */
function scalarConfiguration(html: string): Record<string, unknown> {
  const match = html.match(/Scalar\.createApiReference\('#app', (\{[\s\S]*?\})\)/)
  if (!match) throw new Error('the page does not call Scalar.createApiReference')
  return runInNewContext(`(${match[1]})`)
}

test.group('API Reference privacy', () => {
  test('the page loads its script and document from this server only', async ({ assert }) => {
    const html = await referencePage()
    assert.notMatch(html, /\b(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i)
    assert.include(html, '<script src="/reference/assets/standalone.js"></script>')
    assert.equal(scalarConfiguration(html).url, '/api/openapi.json')
  })

  test('Scalar fonts, telemetry, agent, MCP and developer tools are off', async ({ assert }) => {
    const config = scalarConfiguration(await referencePage())
    assert.isFalse(config.withDefaultFonts)
    assert.isFalse(config.telemetry)
    assert.deepEqual(config.agent, { disabled: true })
    assert.deepEqual(config.mcp, { disabled: true })
    assert.equal(config.showDeveloperTools, 'never')
  })

  test('the bundled Scalar still reads those options', ({ assert }) => {
    // A Scalar upgrade that renames one of them would bring the requests back silently.
    const require = createRequire(import.meta.url)
    const bundle = readFileSync(
      join(dirname(require.resolve('@scalar/api-reference')), 'browser', 'standalone.js'),
      'utf-8'
    )
    for (const option of [
      'withDefaultFonts:',
      'agent?.disabled',
      'mcp?.disabled',
      'showDeveloperTools:',
    ]) {
      assert.include(bundle, option, `re-check the Scalar options: ${option} is gone`)
    }
  })
})
