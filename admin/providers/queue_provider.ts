import type { ApplicationService } from '@adonisjs/core/types'
import { QueueService } from '#services/queue_service'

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
}
