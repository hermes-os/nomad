import { test } from '@japa/runner'
import SystemController, { customAppServiceName } from '#controllers/system_controller'
import SupplyDepotController from '#controllers/supply_depot_controller'
import HomeController from '#controllers/home_controller'
import Service from '#models/service'
import { preflightCustomValidator } from '#validators/system'
import { DrugReferenceService } from '#services/drug_reference_service'

/**
 * What the Supply Depot's controllers answer. A refusal carries `{ success: false, message }`,
 * which api.ts hands to the page, so the page can say why; `{ error }` ended in the generic
 * toast. Service and DockerService are stubbed: no table or daemon is touched.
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

/** A request whose body has already passed its validator, as `validated` says. */
function ctx(body: Record<string, unknown>) {
  const { response, sent } = fakeResponse()
  const request = { validateUsing: (validator: any) => validator.validate(body) }
  return { ctx: { request, response } as any, sent }
}

/** Service.query over `rows`, keyed by service_name. */
function stubServices(rows: Record<string, any> = {}) {
  ;(Service as any).query = () => {
    let name = ''
    const chain: any = {
      where: (column: string, value: string) => {
        if (column === 'service_name') name = value
        return chain
      },
      first: async () => rows[name] ?? null,
    }
    return chain
  }
}

const controller = (docker: Record<string, unknown> = {}, system: Record<string, unknown> = {}) =>
  new SystemController(system as any, docker as any, {} as any, {} as any)

test.group('Supply Depot: a refused request says why', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  test('a versioned update that fails answers with its reason', async ({ assert }) => {
    const docker = {
      updateContainer: async () => ({
        success: false,
        message: 'Could not pull kiwix-serve:3.8.0',
      }),
    }
    const { ctx: c, sent } = ctx({ service_name: 'nomad_kiwix_server', target_version: '3.8.0' })
    await controller(docker).updateService(c)
    assert.equal(sent.status, 400)
    assert.deepEqual(sent.body, { success: false, message: 'Could not pull kiwix-serve:3.8.0' })
  })

  test('delete and uninstall refusals answer with a message', async ({ assert }) => {
    stubServices({
      nomad_kiwix_server: { service_name: 'nomad_kiwix_server', is_custom: false, installed: true },
      nomad_custom_notes: { service_name: 'nomad_custom_notes', is_custom: true, installed: true },
      nomad_qdrant: { service_name: 'nomad_qdrant', is_dependency_service: true, installed: true },
      nomad_jellyfin: { service_name: 'nomad_jellyfin', installed: false },
    })
    const cases: Array<[string, 'deleteCustomApp' | 'uninstallService', number]> = [
      ['nomad_missing', 'deleteCustomApp', 404],
      ['nomad_kiwix_server', 'deleteCustomApp', 403],
      ['nomad_missing', 'uninstallService', 404],
      ['nomad_custom_notes', 'uninstallService', 403],
      ['nomad_qdrant', 'uninstallService', 403],
      ['nomad_jellyfin', 'uninstallService', 409],
    ]
    for (const [name, action, status] of cases) {
      const { ctx: c, sent } = ctx({ service_name: name })
      await controller()[action](c)
      assert.equal(sent.status, status, `${action} ${name}`)
      assert.isFalse(sent.body.success, `${action} ${name}`)
      assert.isString(sent.body.message, `${action} ${name}`)
      assert.notProperty(sent.body, 'error', `${action} ${name}`)
    }
  })
})

test.group('Custom app preflight: a name the create would refuse', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  // What the form is told to block as it is filled in; ports, volumes and the image are not at
  // issue here.
  const blocked = async (docker: Record<string, unknown>, body: Record<string, unknown>) => {
    const system = { checkResourceWarnings: async () => [] }
    const { ctx: c, sent } = ctx(body)
    const run = controller(
      { checkPortConflicts: async () => ({ conflicts: [] }), ...docker },
      system
    )
    await run.preflightCustomApp(c)
    return sent.body.blocked as string[]
  }

  test('the form keeps the app name for the preflight', async ({ assert }) => {
    const payload = await preflightCustomValidator.validate({ friendly_name: ' Notes ' })
    assert.equal(payload.friendly_name, 'Notes')
  })

  test('a container left over under the derived name is blocked before Install', async ({
    assert,
  }) => {
    stubServices()
    const checked: string[] = []
    const docker = {
      _checkIfServiceContainerExists: async (name: string) => {
        checked.push(name)
        return name === 'nomad_custom_my_notes'
      },
    }
    const found = await blocked(docker, { friendly_name: 'My Notes!', image: 'nginx:1.27' })
    assert.deepEqual(checked, ['nomad_custom_my_notes'])
    assert.deepEqual(found, [
      'A container named nomad_custom_my_notes is left over from an earlier app. Remove that container on the host, or choose a different name.',
    ])

    // The create refuses the same name with the same words.
    let created = false
    ;(Service as any).create = async () => {
      created = true
    }
    try {
      const { ctx: c, sent } = ctx({ friendly_name: 'My Notes!', image: 'nginx:1.27' })
      await controller(docker).createCustomApp(c)
      assert.equal(sent.status, 409)
      assert.equal(sent.body.message, found[0])
      assert.isFalse(created)
    } finally {
      delete (Service as any).create
    }
  })

  test('a name another app has is blocked; a free name, or an edit, is not', async ({ assert }) => {
    stubServices({ nomad_custom_notes: { service_name: 'nomad_custom_notes' } })
    const docker = { _checkIfServiceContainerExists: async () => false }
    assert.deepEqual(await blocked(docker, { friendly_name: 'Notes' }), [
      'A custom app named "Notes" already exists. Choose a different name.',
    ])
    assert.deepEqual(await blocked(docker, { friendly_name: 'Wiki' }), [])
    // An edit keeps its own service name, so its own row and container are not a clash.
    const edit = { friendly_name: 'Notes', exclude_service: 'nomad_custom_notes' }
    assert.deepEqual(await blocked(docker, edit), [])
    // Before a name is typed there is nothing to check.
    assert.deepEqual(await blocked(docker, { image: 'nginx:1.27' }), [])
  })

  test('the service name comes from the app name one way', async ({ assert }) => {
    assert.equal(customAppServiceName('My Notes!'), 'nomad_custom_my_notes')
    assert.equal(customAppServiceName('__Wiki  2__'), 'nomad_custom_wiki_2')
  })
})

test.group('Supply Depot and Home: Docker unreachable', (group) => {
  // Home also asks whether the drug reference is installed; that reads the database.
  const ingestStatus = DrugReferenceService.prototype.getIngestStatus
  group.setup(() => {
    DrugReferenceService.prototype.getIngestStatus = async () =>
      ({ phase: 'idle', rowCount: 0 }) as any
    return () => {
      DrugReferenceService.prototype.getIngestStatus = ingestStatus
    }
  })

  const system = (dockerAvailable: boolean) => ({
    getServicesWithDockerState: async () => ({
      services: [{ service_name: 'x' }],
      dockerAvailable,
    }),
  })
  const inertia = () => {
    const rendered: Array<[string, any]> = []
    return {
      rendered,
      inertia: { render: (page: string, props: any) => rendered.push([page, props]) },
    }
  }

  test('both pages are told whether Docker answered', async ({ assert }) => {
    for (const dockerAvailable of [true, false]) {
      const depot = inertia()
      await new SupplyDepotController(system(dockerAvailable) as any).index(depot as any)
      assert.deepEqual(depot.rendered, [
        ['supply-depot', { system: { services: [{ service_name: 'x' }], dockerAvailable } }],
      ])

      const home = inertia()
      await new HomeController(system(dockerAvailable) as any).home(home as any)
      assert.equal(home.rendered[0][0], 'home')
      assert.deepEqual(home.rendered[0][1].system, {
        services: [{ service_name: 'x' }],
        dockerAvailable,
      })
    }
  })
})
