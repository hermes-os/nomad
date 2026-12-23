import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { readFile } from 'node:fs/promises'
import { closeQueues } from '#providers/queue_provider'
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

test.group('QueueProvider shutdown', () => {
  // BullMQ leaves the shared connection open, and that socket kept the server alive after
  // SIGTERM. Checked live too: the built admin now exits on SIGTERM.
  test('closes the queues, then the shared Redis connection', async ({ assert }) => {
    const calls: string[] = []
    await closeQueues(
      { close: async () => void calls.push('queues') },
      { disconnect: () => void calls.push('connection') }
    )
    assert.deepEqual(calls, ['queues', 'connection'])
  })

  test('disconnects even when a queue fails to close', async ({ assert }) => {
    let disconnected = false
    await assert.rejects(() =>
      closeQueues(
        {
          close: async () => {
            throw new Error('queue close failed')
          },
        },
        { disconnect: () => void (disconnected = true) }
      )
    )
    assert.isTrue(disconnected)
  })

  test('the provider shuts down through closeQueues and the shared connection', async ({
    assert,
  }) => {
    const source = await readFile(
      new URL('../../providers/queue_provider.ts', import.meta.url),
      'utf8'
    )
    assert.match(
      source,
      /async shutdown\(\) \{\s*await closeQueues\(QueueService\.getInstance\(\), queueConfig\.connection\)/
    )
  })
})
