import { test } from '@japa/runner'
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
