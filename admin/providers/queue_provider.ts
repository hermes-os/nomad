import type { ApplicationService } from '@adonisjs/core/types'
import queueConfig from '#config/queue'
import { QueueService } from '#services/queue_service'

/**
 * Closes the queues, then the Redis connection they share. BullMQ leaves open a connection it
 * was handed, and that one socket kept the server running after SIGTERM, so `docker stop` and
 * every update that recreates the admin waited out Docker's stop timeout and killed it.
 */
export async function closeQueues(
  service: Pick<QueueService, 'close'>,
  connection: { disconnect(): void }
) {
  try {
    await service.close()
  } finally {
    connection.disconnect()
  }
}

/**
 * Binds QueueService to its process-wide singleton so `@inject()`ed consumers
 * (DownloadService via DownloadsController, for one) receive the shared instance.
 *
 * Without this binding the IoC container constructs a fresh QueueService per
 * resolution: its `private constructor` is TypeScript-only and does not stop
 * `new`. Each instance opened its own BullMQ Queue per name and never closed it,
 * so every poll of /api/downloads pinned four more Queues and their listeners on
 * the shared Redis connection for the life of the process.
 */
export default class QueueProvider {
  constructor(protected app: ApplicationService) {}

  register() {
    // The private constructor is a TypeScript-only guard: it does not stop the container's
    // `new`, and it keeps the class off the binding overload's constructor type, hence the cast.
    this.app.container.singleton(QueueService as unknown as new () => QueueService, () =>
      QueueService.getInstance()
    )
  }

  async shutdown() {
    await closeQueues(QueueService.getInstance(), queueConfig.connection)
  }
}
