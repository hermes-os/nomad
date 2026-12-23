import { test } from '@japa/runner'
import { evaluateCustomApp } from '../../app/services/custom_app_guard.js'
import { customAppValidator, preflightCustomValidator } from '../../app/validators/system.js'

/**
 * The live preflight reports what is wrong with a custom app before Install is pressed. A volume
 * path with a colon, or bind options off the list, must reach the guard, which says why; refused
 * by the validator, the form only got a generic "Request failed with status code 422".
 */

test.group('Custom app preflight | volumes', () => {
  test('the preflight takes a path with a colon, and the guard blocks it', async ({ assert }) => {
    const volumes = [{ host_path: '/srv/a:b', container_path: '/data' }]
    const payload = await preflightCustomValidator.validate({ volumes })
    assert.deepEqual(payload.volumes, volumes)
    const { blocked } = evaluateCustomApp({ volumes: payload.volumes })
    assert.lengthOf(blocked, 1)
    assert.include(blocked[0], 'must not contain a colon')
  })

  test('the preflight takes bind options off the list, and the guard blocks them', async ({
    assert,
  }) => {
    const volumes = [{ host_path: '/srv/data', container_path: '/data', mode: 'ro,exec' }]
    const payload = await preflightCustomValidator.validate({ volumes })
    const { blocked } = evaluateCustomApp({ volumes: payload.volumes })
    assert.lengthOf(blocked, 1)
    assert.include(blocked[0], 'not valid Docker bind options')
  })

  test('the create still refuses a path with a colon', async ({ assert }) => {
    await assert.rejects(() =>
      customAppValidator.validate({
        friendly_name: 'Files',
        image: 'nginx:latest',
        ports: [],
        volumes: [{ host_path: '/srv/a:b', container_path: '/data' }],
      })
    )
  })
})
