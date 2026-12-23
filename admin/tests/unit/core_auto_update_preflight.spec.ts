import { test } from '@japa/runner'
import Service from '#models/service'
import { AutoUpdateService } from '#services/auto_update_service'

/**
 * The core auto-update waits while an app install or update runs. A failed install leaves its app
 * at 'error' until a later install succeeds, and that must not hold Nomad's own update back.
 */

test.group('AutoUpdateService.runPreflight', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  /** Service.query over `rows`, filtering as the database would for where and whereNot. */
  function stubRows(rows: { service_name: string; installation_status: string }[]) {
    ;(Service as any).query = () => {
      let result = rows
      const chain: any = {
        where: (column: string, value: unknown) => {
          result = result.filter((row: any) => row[column] === value)
          return chain
        },
        whereNot: (column: string, value: unknown) => {
          result = result.filter((row: any) => row[column] !== value)
          return chain
        },
        then: (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject),
      }
      return chain
    }
  }

  /** Every other check passes: sidecar up, no system update, no downloads, enough disk. */
  function preflightService() {
    const service = new AutoUpdateService(
      null as any,
      { listDownloadJobs: async () => [] } as any,
      null as any,
      { isSidecarAvailable: () => true, getUpdateStatus: () => null } as any,
      null as any
    )
    ;(service as any).checkDiskSpace = async () => null
    return service
  }

  test('an app left at error by a failed install does not block the update', async ({ assert }) => {
    stubRows([
      { service_name: 'nomad_kiwix_server', installation_status: 'error' },
      { service_name: 'nomad_cyberchef', installation_status: 'idle' },
    ])

    const result = await preflightService().runPreflight('v1.2.3')

    assert.deepEqual(result, { ok: true, blockers: [] })
  })

  test('an install or update in progress still blocks it', async ({ assert }) => {
    stubRows([
      { service_name: 'nomad_kiwix_server', installation_status: 'error' },
      { service_name: 'nomad_jellyfin', installation_status: 'installing' },
    ])

    const result = await preflightService().runPreflight('v1.2.3')

    assert.isFalse(result.ok)
    assert.deepEqual(result.blockers, [
      { reason: '1 app install/update(s) in progress', severity: 'skip' },
    ])
  })
})
