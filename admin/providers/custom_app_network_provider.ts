import logger from '@adonisjs/core/services/logger'
import type { ApplicationService } from '@adonisjs/core/types'

/**
 * Moves custom apps installed before #102 off the admin's Docker network (nomad_default) onto
 * their own (nomad_custom_apps), where they can no longer reach the admin API, MySQL, Redis or the
 * curated apps by container name. New installs, edits and updates already put them there.
 *
 * Runs once on every admin start, in production only (in development no app is on a Nomad
 * network). The move is idempotent and never fatal: see DockerService.moveCustomAppsToOwnNetwork.
 */
export default class CustomAppNetworkProvider {
  constructor(protected app: ApplicationService) {}

  async boot() {
    if (this.app.getEnvironment() !== 'web' || !this.app.inProduction) return

    setImmediate(async () => {
      try {
        const { DockerService } = await import('#services/docker_service')
        const { moved, failed } = await new DockerService().moveCustomAppsToOwnNetwork()
        if (moved.length || failed.length) {
          logger.info(
            `[CustomAppNetworkProvider] Custom apps moved to their own network: ${moved.length}, not moved: ${failed.length}`
          )
        }
      } catch (err: any) {
        logger.error(
          `[CustomAppNetworkProvider] Could not move custom apps: ${err?.message ?? err}`
        )
      }
    })
  }
}
