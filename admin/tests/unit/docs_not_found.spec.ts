import { test } from '@japa/runner'
import { DocsService } from '#services/docs_service'

/**
 * A slug that names no document used to be rewrapped as a 500, so a typo or a stale
 * bookmark rendered the server-error page and wrote a stack trace to the log.
 */
async function statusOf(run: () => Promise<unknown>): Promise<{ status?: number; code?: string }> {
  try {
    await run()
  } catch (error: any) {
    return { status: error.status, code: error.code }
  }
  throw new Error('expected parseFile to reject')
}

test.group('DocsService.parseFile', () => {
  test('an unknown slug is a 404, not a 500', async ({ assert }) => {
    const error = await statusOf(() => new DocsService().parseFile('does-not-exist'))
    assert.equal(error.status, 404)
    assert.equal(error.code, 'E_DOC_NOT_FOUND')
  })

  test('a slug that escapes the docs directory is a 404, not a 500', async ({ assert }) => {
    const error = await statusOf(() => new DocsService().parseFile('../package.json'))
    assert.equal(error.status, 404)
  })

  test('an empty slug is a 404', async ({ assert }) => {
    const error = await statusOf(() => new DocsService().parseFile(''))
    assert.equal(error.status, 404)
  })

  test('an existing document still renders', async ({ assert }) => {
    const content = await new DocsService().parseFile('home')
    assert.isOk(content)
  })
})
