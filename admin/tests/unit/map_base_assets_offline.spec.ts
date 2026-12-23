import { test } from '@japa/runner'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import logger from '@adonisjs/core/services/logger'
import type { HttpContext } from '@adonisjs/core/http'
import MapsController from '#controllers/maps_controller'
import SettingsController from '#controllers/settings_controller'
import { MapService } from '#services/map_service'

/**
 * With no base assets in storage/maps and no internet, ensureBaseAssets() passed the failed
 * download on, so /maps and /settings/maps answered 500 instead of rendering the
 * missing-assets alert both pages have.
 */
test.group('MapService base assets without internet', (group) => {
  let dir: string
  let warnings: unknown[][]
  const originalWarn = logger.warn

  group.each.setup(async () => {
    dir = await mkdtemp(join(tmpdir(), 'nomad-maps-offline-'))
    warnings = []
    logger.warn = ((...args: unknown[]) => {
      warnings.push(args)
    }) as typeof logger.warn
  })

  group.each.teardown(async () => {
    logger.warn = originalWarn
    await rm(dir, { recursive: true, force: true })
  })

  /** A map service over an empty storage directory whose download fails as it does offline. */
  function offlineMapService() {
    const service = new MapService()
    ;(service as unknown as { baseDirPath: string }).baseDirPath = dir
    const calls = { downloads: 0 }
    service.downloadBaseAssets = async () => {
      calls.downloads++
      throw new Error('getaddrinfo ENOTFOUND github.com')
    }
    return { service, calls }
  }

  const renderCtx = {
    inertia: { render: (page: string, props: unknown) => ({ page, props }) },
  } as unknown as HttpContext

  test('ensureBaseAssets answers false and logs the failed download', async ({ assert }) => {
    const { service, calls } = offlineMapService()

    assert.isFalse(await service.ensureBaseAssets())
    assert.equal(calls.downloads, 1)
    assert.lengthOf(warnings, 1)
    assert.match(String(warnings[0][0]), /ENOTFOUND github\.com/)
  })

  test('provisionWorldBasemap answers false', async ({ assert }) => {
    const { service } = offlineMapService()

    assert.isFalse(await service.provisionWorldBasemap())
  })

  test('/maps and /settings/maps render with baseAssetsExist false', async ({ assert }) => {
    const { service } = offlineMapService()
    const expected = { baseAssetsExist: false, worldBasemapExists: false, regionFiles: [] }

    assert.deepEqual(await new MapsController(service).index(renderCtx), {
      page: 'maps',
      props: { maps: expected },
    })
    const settings = new SettingsController({} as any, service, {} as any, {} as any, {} as any)
    assert.deepEqual(await settings.maps(renderCtx), {
      page: 'settings/maps',
      props: { maps: expected },
    })
  })

  test('the explicit download endpoint still reports the failure', async ({ assert }) => {
    const { service } = offlineMapService()

    await assert.rejects(() => new MapsController(service).downloadBaseAssets(), /ENOTFOUND/)
  })
})
