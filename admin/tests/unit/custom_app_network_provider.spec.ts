import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import CustomAppNetworkProvider from '#providers/custom_app_network_provider'
import { DockerService } from '#services/docker_service'
import type { ApplicationService } from '@adonisjs/core/types'

// Custom apps installed before #102 are moved off the admin's network only by this provider, at
// admin start. It does nothing unless adonisrc.ts registers it for the web environment.

test.group('Provider registration', () => {
  test('adonisrc.ts registers the custom-app network provider for the web server', async ({
    assert,
  }) => {
    const environments: string[][] = []
    for (const provider of app.rcFile.providers) {
      const module = await provider.file()
      if (module.default === CustomAppNetworkProvider) environments.push(provider.environment)
    }
    assert.lengthOf(environments, 1, 'adonisrc.ts must list #providers/custom_app_network_provider')
    assert.include(environments[0], 'web')
  })
})

test.group('CustomAppNetworkProvider', () => {
  // The queue worker (`node ace queue:work`) and other ace commands boot the providers too; only
  // the production web server moves custom apps.
  test('moves custom apps only in the production web server', async ({ assert, cleanup }) => {
    const move = DockerService.prototype.moveCustomAppsToOwnNetwork
    let calls = 0
    DockerService.prototype.moveCustomAppsToOwnNetwork = async () => {
      calls++
      return { moved: [], failed: [] }
    }
    cleanup(() => {
      DockerService.prototype.moveCustomAppsToOwnNetwork = move
    })

    const booted = async (environment: string, inProduction: boolean) => {
      calls = 0
      const fakeApp = { getEnvironment: () => environment, inProduction }
      await new CustomAppNetworkProvider(fakeApp as unknown as ApplicationService).boot()
      // The move runs on a later turn of the event loop, after a dynamic import.
      for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setImmediate(resolve))
      return calls
    }

    assert.equal(await booted('console', true), 0, 'ace commands and the queue worker')
    assert.equal(await booted('web', false), 0, 'the development web server')
    assert.equal(await booted('web', true), 1, 'the production web server')
  })
})
