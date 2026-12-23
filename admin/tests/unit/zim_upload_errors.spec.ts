import * as assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'

/**
 * The ZIM uploader's XHRUpload options, run through the real Uppy upload path against a fake
 * XMLHttpRequest that answers each request with a canned reply.
 *
 * It runs in a child process: Uppy takes XMLHttpRequest from the global scope, and a fake one
 * there would also switch axios to its XHR adapter for every other test in this process. Node
 * strips the types of upload_options.ts itself.
 */

const ADMIN_ROOT = new URL('../../', import.meta.url)
const OPTIONS_URL = new URL('inertia/components/ZimUploader/upload_options.ts', ADMIN_ROOT).href

type Outcome = { requests: number; error: string | null; added: number | null }

function uploadWithReplies(replies: Array<[status: number, body: string]>): Outcome[] {
  const script = `
    import Uppy from '@uppy/core'
    import XHRUpload from '@uppy/xhr-upload'
    const { zimXhrUploadOptions } = await import(${JSON.stringify(OPTIONS_URL)})
    let requests = 0
    let reply
    globalThis.XMLHttpRequest = class {
      upload = {}
      readyState = 0
      status = 0
      responseText = ''
      open() {}
      setRequestHeader() {}
      abort() {}
      send() {
        requests++
        setTimeout(() => {
          this.readyState = 4
          ;[this.status, this.responseText] = reply
          this.onload()
        })
      }
    }
    const quiet = { debug() {}, warn() {}, error() {} }
    // infoTimeout 0: the error toast's 5 s timer would otherwise hold the child open.
    const outcomes = []
    for (reply of ${JSON.stringify(replies)}) {
      requests = 0
      const uppy = new Uppy({ logger: quiet, infoTimeout: 0 }).use(XHRUpload, zimXhrUploadOptions)
      uppy.addFile({ name: 'library.zim', data: new Blob([new Uint8Array(8)]) })
      const result = await uppy.upload()
      outcomes.push({
        requests,
        error: uppy.getFiles()[0].error ?? null,
        added: result.successful[0]?.response?.body?.added ?? null,
      })
    }
    console.log(JSON.stringify(outcomes))
  `
  const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: ADMIN_ROOT,
    encoding: 'utf8',
  })
  return JSON.parse(stdout)
}

test('a refused ZIM upload is sent once and shows the reason the server gave', () => {
  const [duplicate, serverError, accepted] = uploadWithReplies([
    [409, JSON.stringify({ message: 'A ZIM file with that name already exists' })],
    [500, '<html><body>Internal Server Error</body></html>'],
    [201, JSON.stringify({ message: 'ZIM file uploaded and registered successfully', added: 1 })],
  ])
  // Uppy 5 ignored the old getResponseError option: the file went up four times and the
  // Dashboard blamed the network ("might be blocked by an internet provider or a firewall").
  assert.deepEqual(duplicate, {
    requests: 1,
    error: 'A ZIM file with that name already exists',
    added: null,
  })
  assert.deepEqual(serverError, { requests: 1, error: 'Upload failed', added: null })
  assert.deepEqual(accepted, { requests: 1, error: null, added: 1 })
})
