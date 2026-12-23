import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { DownloadService } from '#services/download_service'
import { QueueService } from '#services/queue_service'

/**
 * `@inject()`ed consumers (DownloadsController → DownloadService) are built by the IoC
 * container. Before QueueProvider bound the class, the container constructed a fresh
 * QueueService per resolution, so every /api/downloads poll opened four more BullMQ
 * Queues that were never closed.
 */
test.group('QueueService container binding', () => {
  test('the container resolves QueueService to the process-wide singleton', async ({ assert }) => {
    assert.strictEqual(await app.container.make(QueueService), QueueService.getInstance())
  })

  test('two container-built DownloadService instances share one QueueService', async ({
    assert,
  }) => {
    const first = await app.container.make(DownloadService)
    const second = await app.container.make(DownloadService)

    const firstQueue = (first as any).queueService as QueueService
    const secondQueue = (second as any).queueService as QueueService

    assert.strictEqual(firstQueue, secondQueue)
    assert.strictEqual(firstQueue, QueueService.getInstance())
  })
})
