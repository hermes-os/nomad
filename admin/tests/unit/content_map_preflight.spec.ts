import { test } from '@japa/runner'
import axios from 'axios'
import { MapService } from '#services/map_service'

/**
 * The remote-map preflight sent its HEAD request with axios's default of no timeout, so
 * a host that accepted the connection and never answered held the preflight open.
 */
test.group('MapService.downloadRemotePreflight', (group) => {
  const originalHead = axios.head
  group.each.teardown(() => {
    axios.head = originalHead
  })

  test('the HEAD request carries a timeout', async ({ assert }) => {
    const configs: any[] = []
    axios.head = (async (_url: string, config?: any) => {
      configs.push(config)
      return { status: 200, statusText: 'OK', headers: { 'content-length': '2048' } }
    }) as typeof axios.head

    const result = await new MapService().downloadRemotePreflight(
      'https://maps.example/north-america_2024-01.pmtiles?token=abc'
    )

    assert.deepEqual(result, { filename: 'north-america_2024-01.pmtiles', size: 2048 })
    assert.lengthOf(configs, 1)
    assert.isAbove(configs[0]?.timeout ?? 0, 0)
    assert.isAtMost(configs[0].timeout, 30_000)
  })
})
