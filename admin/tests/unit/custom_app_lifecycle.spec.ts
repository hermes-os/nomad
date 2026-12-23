import { test } from '@japa/runner'
import SystemController from '#controllers/system_controller'
import Service from '#models/service'

/**
 * A custom app's row and its container must come and go together. A container can outlive its
 * row (a delete whose container removal failed, or a failed install that could not remove it).
 * Creating an app of the same name used to leave a new row behind when the install refused that
 * container, and the next status sync then showed the new app as installed on the old container.
 * Service and DockerService are stubbed: no table or daemon is touched.
 */

function fakeResponse() {
  const sent = { status: 200, body: undefined as any }
  const response: any = {
    status(code: number) {
      sent.status = code
      return response
    },
    send(body: unknown) {
      sent.body = body
      return response
    },
  }
  return { response, sent }
}

function ctx(body: Record<string, unknown>) {
  const { response, sent } = fakeResponse()
  const request = { validateUsing: (validator: any) => validator.validate(body) }
  return { ctx: { request, response } as any, sent }
}

/** Service.query and Service.create over the rows in `rows`, recording creates and deletes. */
function stubServices(rows: Record<string, any> = {}) {
  const created: string[] = []
  const deleted: string[] = []
  ;(Service as any).query = () => {
    let name = ''
    let unclaimedOnly = false
    const chain: any = {
      where: (column: string, value: string) => {
        if (column === 'service_name') name = value
        return chain
      },
      whereNot: (column: string, value: string) => {
        unclaimedOnly = column === 'installation_status' && value === 'installing'
        return chain
      },
      first: async () => rows[name] ?? null,
      delete: async () => {
        if (!rows[name] || (unclaimedOnly && rows[name].installation_status === 'installing')) {
          return [0]
        }
        deleted.push(name)
        delete rows[name]
        return [1]
      },
    }
    return chain
  }
  ;(Service as any).create = async (attributes: Record<string, any>) => {
    created.push(attributes.service_name)
    rows[attributes.service_name] = attributes
    return attributes
  }
  return { rows, created, deleted }
}

const app = { friendly_name: 'Notes', image: 'nginx:1.27' }

test.group('Custom apps: the row and the container together', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
    delete (Service as any).create
  })

  test('create refuses a name that a leftover container holds, before it creates a row', async ({
    assert,
  }) => {
    const { created } = stubServices()
    const preflights: string[] = []
    const docker = {
      _checkIfServiceContainerExists: async (name: string) => name === 'nomad_custom_notes',
      createContainerPreflight: async (name: string) => {
        preflights.push(name)
        return { success: true, message: 'started' }
      },
    }
    const controller = new SystemController({} as any, docker as any, {} as any, {} as any)
    const { ctx: c, sent } = ctx(app)

    await controller.createCustomApp(c)

    assert.equal(sent.status, 409)
    assert.include(sent.body.message, 'nomad_custom_notes is left over')
    assert.deepEqual(created, [])
    assert.deepEqual(preflights, [])
  })

  test('create drops the row it made when the install does not start', async ({ assert }) => {
    const { rows, created, deleted } = stubServices()
    const docker = {
      _checkIfServiceContainerExists: async () => false,
      createContainerPreflight: async () => ({
        success: false,
        message:
          'A container named nomad_custom_notes already exists. Reload the page to manage it.',
      }),
    }
    const controller = new SystemController({} as any, docker as any, {} as any, {} as any)
    const { ctx: c, sent } = ctx(app)

    await controller.createCustomApp(c)

    assert.equal(sent.status, 400)
    assert.deepEqual(created, ['nomad_custom_notes'])
    assert.deepEqual(deleted, ['nomad_custom_notes'])
    assert.notProperty(rows, 'nomad_custom_notes')
  })

  test('create leaves a row that another request claimed for its install', async ({ assert }) => {
    const { rows, deleted } = stubServices()
    const docker = {
      _checkIfServiceContainerExists: async () => false,
      createContainerPreflight: async (name: string) => {
        // An Install click on the new card got there first.
        rows[name].installation_status = 'installing'
        return { success: false, message: `Service ${name} installation is already in progress` }
      },
    }
    const controller = new SystemController({} as any, docker as any, {} as any, {} as any)
    const { ctx: c, sent } = ctx(app)

    await controller.createCustomApp(c)

    assert.equal(sent.status, 400)
    assert.deepEqual(deleted, [])
    assert.property(rows, 'nomad_custom_notes')
  })

  test('create keeps the row when the install starts', async ({ assert }) => {
    const { rows, deleted } = stubServices()
    const docker = {
      _checkIfServiceContainerExists: async () => false,
      createContainerPreflight: async () => ({ success: true, message: 'started' }),
    }
    const controller = new SystemController({} as any, docker as any, {} as any, {} as any)
    const { ctx: c, sent } = ctx(app)

    await controller.createCustomApp(c)

    assert.equal(sent.status, 200)
    assert.equal(sent.body.service_name, 'nomad_custom_notes')
    assert.property(rows, 'nomad_custom_notes')
    assert.deepEqual(deleted, [])
  })

  for (const removed of [false, true]) {
    test(`delete ${removed ? 'drops' : 'keeps'} the row when the container ${removed ? 'is' : 'could not be'} removed`, async ({
      assert,
    }) => {
      const rowDeletes: string[] = []
      stubServices({
        nomad_custom_notes: {
          service_name: 'nomad_custom_notes',
          is_custom: true,
          delete: async () => {
            rowDeletes.push('nomad_custom_notes')
          },
        },
      })
      const docker = {
        removeCustomAppContainer: async () =>
          removed
            ? { success: true, message: 'Container nomad_custom_notes removed' }
            : { success: false, message: '(HTTP code 500) server error - driver failed' },
      }
      const controller = new SystemController({} as any, docker as any, {} as any, {} as any)
      const { ctx: c, sent } = ctx({ service_name: 'nomad_custom_notes' })

      await controller.deleteCustomApp(c)

      if (removed) {
        assert.equal(sent.status, 200)
        assert.deepEqual(rowDeletes, ['nomad_custom_notes'])
      } else {
        assert.equal(sent.status, 500)
        assert.deepEqual(rowDeletes, [])
        // The daemon's error text stays in the server log.
        assert.notInclude(sent.body.message, 'HTTP code')
      }
    })
  }

  test('an edit while the app installs or updates is refused before its config is saved', async ({
    assert,
  }) => {
    const saves: string[] = []
    const row: Record<string, any> = {
      service_name: 'nomad_custom_notes',
      friendly_name: 'Notes',
      container_image: 'nginx:1.27',
      container_config: JSON.stringify({ HostConfig: {} }),
      is_custom: true,
      installation_status: 'installing',
      save: async () => {
        saves.push(row.container_image)
      },
    }
    stubServices({ nomad_custom_notes: row })
    const recreates: string[] = []
    const docker = {
      recreateCustomAppContainer: async (name: string) => {
        recreates.push(name)
        return { success: true, message: 'recreated' }
      },
    }
    const controller = new SystemController({} as any, docker as any, {} as any, {} as any)
    const { ctx: c, sent } = ctx({
      service_name: 'nomad_custom_notes',
      ...app,
      image: 'nginx:1.28',
    })

    await controller.updateCustomApp(c)

    assert.equal(sent.status, 409)
    assert.include(sent.body.message, 'Notes is being installed or updated')
    assert.deepEqual(saves, [])
    assert.deepEqual(recreates, [])
    assert.equal(row.container_image, 'nginx:1.27')
  })
})
