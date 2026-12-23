import { test } from '@japa/runner'
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { RagService } from '#services/rag_service'

/**
 * tesseract.js caches its language data in the working directory by default, which in
 * the container is /app: gone on every update, so eng.traineddata was fetched from the
 * CDN again afterwards. The cache now lives on the storage volume.
 */
test.group('RagService OCR worker options', () => {
  test('put the language data cache on the storage volume', ({ assert }) => {
    const { cachePath } = RagService.ocrWorkerOptions()
    const storageRoot = join(process.cwd(), 'storage')

    assert.isTrue(cachePath.startsWith(storageRoot + sep), cachePath)
    assert.equal(cachePath, join(process.cwd(), RagService.OCR_CACHE_STORAGE_PATH))
    // Next to the Knowledge Base uploads, which already survive an update.
    assert.equal(join(cachePath, '..'), join(process.cwd(), RagService.UPLOADS_STORAGE_PATH, '..'))
  })
})

test.group('RagService OCR worker', () => {
  test('starts with the cache path, in a folder made before the worker runs', async ({
    assert,
  }) => {
    // A temp working directory, so the folder the test checks for is one it made.
    const original = process.cwd()
    const root = await realpath(await mkdtemp(join(tmpdir(), 'nomad-ocr-')))
    const realCreate = RagService.createOcrWorker
    const seen: { lang?: unknown; options?: any; dirExisted?: boolean; terminated: boolean } = {
      terminated: false,
    }
    try {
      process.chdir(root)
      const expected = join(root, RagService.OCR_CACHE_STORAGE_PATH)
      RagService.createOcrWorker = (async (lang: unknown, _oem: unknown, options: any) => {
        seen.lang = lang
        seen.options = options
        // tesseract.js ignores a failed cache write, so the folder must exist by now.
        seen.dirExisted = await stat(expected).then(
          (s) => s.isDirectory(),
          () => false
        )
        return {
          async recognize() {
            return { data: { text: 'recognized text' } }
          },
          async terminate() {
            seen.terminated = true
          },
        }
      }) as any

      const service = new RagService({} as any, {} as any)
      const text = await (service as any).extractImageText(Buffer.from('not an image'))

      assert.equal(text, 'recognized text')
      assert.equal(seen.lang, 'eng')
      assert.equal(seen.options?.cachePath, expected)
      assert.isTrue(seen.dirExisted)
      assert.isTrue(seen.terminated)
    } finally {
      RagService.createOcrWorker = realCreate
      process.chdir(original)
      await rm(root, { recursive: true, force: true })
    }
  }).timeout(10_000)
})
