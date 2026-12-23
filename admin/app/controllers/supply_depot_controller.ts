import { SystemService } from '#services/system_service'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'

@inject()
export default class SupplyDepotController {
  constructor(private systemService: SystemService) {}

  async index({ inertia }: HttpContext) {
    // dockerAvailable false: the statuses are unknown, and the page says Docker cannot be reached.
    const { services, dockerAvailable } = await this.systemService.getServicesWithDockerState({
      installedOnly: false,
    })
    return inertia.render('supply-depot', { system: { services, dockerAvailable } })
  }
}
