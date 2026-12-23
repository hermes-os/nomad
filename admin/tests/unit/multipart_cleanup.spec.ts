import { test } from '@japa/runner'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HttpContextFactory, RequestFactory, ResponseFactory } from '@adonisjs/core/factories/http'
import { BodyParserMiddleware } from '@adonisjs/bodyparser/bodyparser_middleware'
import type { HttpContext } from '@adonisjs/core/http'
import bodyParserConfig from '#config/bodyparser'
import MultipartCleanupMiddleware, {
  leftoverTmpPaths,
} from '#middleware/multipart_cleanup_middleware'

// The bodyparser spools multipart parts to the OS temp dir and never deletes them. Two layers
// keep that from filling the disk: only the upload routes spool at all, and whatever a handler
// did not move() is deleted when the response ends.

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false
  )

const BOUNDARY = 'nomad-test-boundary'

function multipartBody(fieldName: string, bytes: Buffer) {
  return Buffer.concat([
    Buffer.from(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="blob.bin"\r\n` +
        'Content-Type: application/octet-stream\r\n\r\n'
    ),
    bytes,
    Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
  ])
}

/** A POST to `routePattern` carrying `body`, with a raw response whose events the test controls. */
function makeContext(routePattern: string, contentType: string, body: Buffer) {
  const req = new IncomingMessage(new Socket())
  req.method = 'POST'
  req.url = routePattern
  req.headers = { 'content-type': contentType, 'content-length': String(body.length) }
  req.push(body)
  req.push(null)
  req.complete = true // A fully received body: without it Node reports the stream as aborted.
  const res = new ServerResponse(req)
  const ctx = new HttpContextFactory()
    .merge({
      request: new RequestFactory().merge({ req, res }).create(),
      response: new ResponseFactory().merge({ req, res }).create(),
    })
    .create()
  ctx.route = { pattern: routePattern } as HttpContext['route']
  return { ctx, res }
}

/** Cleanup middleware, then the real bodyparser with the app's config, then `handler`. */
async function runStack(ctx: HttpContext, handler: () => Promise<void> | void) {
  const bodyparser = new BodyParserMiddleware(bodyParserConfig)
  await new MultipartCleanupMiddleware().handle(ctx, () =>
    bodyparser.handle(ctx, async () => {
      await handler()
    })
  )
}

async function waitUntilGone(path: string) {
  for (let i = 0; i < 50 && (await exists(path)); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

test.group('multipart spooling', () => {
  test('only the routes that read uploads auto-process multipart bodies', async ({ assert }) => {
    assert.deepEqual(bodyParserConfig.multipart.autoProcess, [
      '/api/rag/upload',
      '/api/ollama/chat',
    ])
    assert.deepEqual(bodyParserConfig.multipart.processManually, ['/api/zim/upload'])
    // The lists hold route patterns: a renamed route would silently stop receiving its files.
    // Routes stay uncommitted (router.routes) until the HTTP server boots, which unit runs skip.
    const { default: router } = await import('@adonisjs/core/services/router')
    const flatten = (routes: any[]): { pattern: string; methods: string[] }[] =>
      routes.flatMap((route) => {
        if ('routes' in route) return flatten(route.routes) // group or resource
        if ('route' in route) return route.route ? [route.route.toJSON()] : [] // brisk route
        return [route.toJSON()]
      })
    const postPatterns = [...flatten(router.routes), ...Object.values(router.toJSON()).flat()]
      .filter((route) => route.methods.includes('POST'))
      .map((route) => route.pattern)
    for (const pattern of ['/api/rag/upload', '/api/ollama/chat', '/api/zim/upload']) {
      assert.include(postPatterns, pattern)
    }
  })

  test('an upload sent to a route that reads no files is never spooled', async ({ assert }) => {
    const { ctx } = makeContext(
      '/api/system/services/links',
      `multipart/form-data; boundary=${BOUNDARY}`,
      multipartBody('file', Buffer.alloc(4096, 1))
    )
    let files: unknown
    await runStack(ctx, () => {
      files = ctx.request.allFiles()
    })
    assert.deepEqual(files, {})
  })

  test('an upload route deletes the parts its handler did not move once the response ends', async ({
    assert,
  }) => {
    const { ctx, res } = makeContext(
      '/api/rag/upload',
      `multipart/form-data; boundary=${BOUNDARY}`,
      multipartBody('stray[field]', Buffer.alloc(4096, 2))
    )
    let spooled: string[] = []
    await runStack(ctx, () => {
      spooled = leftoverTmpPaths(ctx.request.allFiles())
    })
    assert.lengthOf(spooled, 1)
    assert.isTrue(await exists(spooled[0]))

    res.emit('finish')
    await waitUntilGone(spooled[0])
    assert.isFalse(await exists(spooled[0]))
  })

  test('a urlencoded body (what a cross-site form sends) is not parsed', async ({ assert }) => {
    const { ctx } = makeContext(
      '/api/system/services/custom',
      'application/x-www-form-urlencoded',
      Buffer.from('image=busybox&volumes[0][host_path]=/root&force=true')
    )
    let body: unknown
    await runStack(ctx, () => {
      body = ctx.request.body()
    })
    assert.deepEqual(body, {})
  })
})

test.group('leftoverTmpPaths', () => {
  const spool = '/spool'

  test('lists unmoved parts across single, array and nested fields', ({ assert }) => {
    const paths = leftoverTmpPaths(
      {
        file: { tmpPath: '/spool/a', state: 'moved' },
        images: [
          { tmpPath: '/spool/b', state: 'consumed' },
          { tmpPath: '/spool/c', state: 'moved' },
          { tmpPath: undefined, state: 'idle' },
        ],
        nested: { deeper: [{ tmpPath: '/spool/d', state: 'consumed' }] },
        // A field literally named `state` holds a file, not a state string.
        odd: { state: { tmpPath: '/spool/e', state: 'consumed' } },
      },
      spool
    )
    assert.deepEqual(paths.sort(), ['/spool/b', '/spool/d', '/spool/e'])
  })

  test('never lists a path outside the spool directory', ({ assert }) => {
    // A manual upload handler (the ZIM upload) could report its final path as tmpPath.
    const paths = leftoverTmpPaths(
      {
        zim: { tmpPath: '/app/storage/zim/wikipedia.zim', state: 'consumed' },
        sub: { tmpPath: '/spool/sub/x', state: 'consumed' },
      },
      spool
    )
    assert.deepEqual(paths, [])
  })

  test('is empty for a request without files', ({ assert }) => {
    assert.deepEqual(leftoverTmpPaths({}, spool), [])
    assert.deepEqual(leftoverTmpPaths(undefined, spool), [])
  })

  test('defaults to the OS temp dir the bodyparser spools into', async ({ assert }) => {
    const dir = await mkdtemp(join(tmpdir(), 'nomad-spool-'))
    try {
      const inTmp = join(tmpdir(), 'spooled-part')
      const nested = join(dir, 'x')
      await writeFile(nested, 'x')
      assert.deepEqual(
        leftoverTmpPaths({
          a: { tmpPath: inTmp, state: 'consumed' },
          b: { tmpPath: nested, state: 'consumed' },
        }),
        [inTmp]
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
