import { test } from '@japa/runner'
import Service from '#models/service'
import { DockerService, carriedNetworks } from '#services/docker_service'
import { KiwixLibraryService } from '#services/kiwix_library_service'

// Custom apps get their own Docker network (#102). On the admin's network (nomad_default) any
// container can reach the admin API, MySQL, Redis and the curated apps by container name, and a
// custom app runs whatever image the user typed in. Curated apps stay on nomad_default, where the
// admin reaches Ollama, Qdrant and Kiwix by name.

const CUSTOM = 'nomad_custom_apps'
const SHARED = 'nomad_default'

/** A Docker daemon that records what is done to networks and which containers are created. */
function fakeDaemon(
  opts: {
    customNetworkExists?: boolean
    createNetworkError?: { statusCode: number; message: string }
    containers?: any[]
    inspect?: any
    failCreate?: boolean
  } = {}
) {
  const networks = new Set([SHARED, ...(opts.customNetworkExists ? [CUSTOM] : [])])
  const calls: string[] = []
  const createdNetworks: any[] = []
  const created: any[] = []
  const docker = {
    getNetwork: (name: string) => ({
      inspect: async () => {
        if (!networks.has(name)) {
          throw Object.assign(new Error(`network ${name} not found`), { statusCode: 404 })
        }
        return { Name: name }
      },
      connect: async ({ Container }: { Container: string }) => {
        calls.push(`connect ${name} ${Container}`)
      },
      disconnect: async ({ Container }: { Container: string }) => {
        calls.push(`disconnect ${name} ${Container}`)
      },
    }),
    createNetwork: async (options: any) => {
      createdNetworks.push(options)
      if (opts.createNetworkError) {
        throw Object.assign(new Error(opts.createNetworkError.message), opts.createNetworkError)
      }
      networks.add(options.Name)
    },
    listContainers: async () => opts.containers ?? [],
    listImages: async () => [{ RepoTags: ['nginx:1.27', 'nginx:1.28'] }],
    info: async () => ({ LoggingDriver: 'json-file' }),
    createContainer: async (options: any) => {
      created.push(options)
      if (opts.failCreate) throw new Error('create stopped by the test')
      return { start: async () => {}, inspect: async () => ({ State: { Running: true } }) }
    },
    getContainer: (id: string) => ({
      inspect: async () => opts.inspect ?? {},
      stop: async () => {
        calls.push(`stop ${id}`)
      },
      start: async () => {},
      rename: async ({ name }: { name: string }) => {
        calls.push(`rename ${id} ${name}`)
      },
      remove: async () => {},
    }),
  }
  const service = new DockerService()
  ;(service as any).docker = docker
  ;(service as any)._attachesNetworks = () => true
  ;(service as any)._broadcast = () => {}
  ;(service as any)._applyHostStorageRoot = async () => {}
  ;(service as any).pullImage = async () => {}
  ;(service as any)._awaitContainerReady = async () => ({ ready: true })
  return { service, calls, createdNetworks, created, networks }
}

/** A service row, with Service.query stubbed to find it and take and give back its claim. */
function stubRow(overrides: Record<string, any>) {
  const row: any = {
    service_name: 'nomad_custom_myapp',
    container_image: 'nginx:1.27',
    container_config: JSON.stringify({ HostConfig: { RestartPolicy: { Name: 'unless-stopped' } } }),
    container_command: null,
    depends_on: null,
    is_custom: true,
    installed: true,
    installation_status: 'idle',
    save: async () => {},
    ...overrides,
  }
  ;(Service as any).query = () => {
    const chain: any = {
      where: () => chain,
      whereNot: () => chain,
      first: async () => row,
      update: async () => [1],
    }
    return chain
  }
  return row
}

const endpoints = (options: any) => Object.keys(options.NetworkingConfig?.EndpointsConfig ?? {})

test.group('Custom-app network: install, Force Reinstall and Edit', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  test('a custom app is created on nomad_custom_apps only, made on demand', async ({ assert }) => {
    const row = stubRow({ installed: false })
    const { service, created, createdNetworks } = fakeDaemon()

    // Install and Force Reinstall both create the container here.
    await service._createContainer(row, JSON.parse(row.container_config))

    assert.lengthOf(created, 1)
    assert.deepEqual(endpoints(created[0]), [CUSTOM])
    assert.deepEqual(createdNetworks, [
      {
        Name: CUSTOM,
        Driver: 'bridge',
        CheckDuplicate: true,
        Labels: { 'io.nomad.managed': 'true' },
      },
    ])
  })

  test('a curated app is created on nomad_default only, and no network is made', async ({
    assert,
  }) => {
    const row = stubRow({ service_name: 'nomad_cyberchef', is_custom: false, installed: false })
    const { service, created, createdNetworks } = fakeDaemon()

    await service._createContainer(row, JSON.parse(row.container_config))

    assert.deepEqual(endpoints(created[0]), [SHARED])
    assert.deepEqual(createdNetworks, [])
  })

  test('an existing network is reused, and a concurrent create of it is not an error', async ({
    assert,
  }) => {
    const exists = fakeDaemon({ customNetworkExists: true })
    await exists.service._createContainer(stubRow({ installed: false }), {})
    assert.deepEqual(exists.createdNetworks, [])
    assert.deepEqual(endpoints(exists.created[0]), [CUSTOM])

    // Another request created it between this one's inspect and create.
    const raced = fakeDaemon({ createNetworkError: { statusCode: 409, message: 'already exists' } })
    await raced.service._createContainer(stubRow({ installed: false }), {})
    assert.lengthOf(raced.createdNetworks, 1)
    assert.deepEqual(endpoints(raced.created[0]), [CUSTOM])
  })

  test('Edit (Save & Recreate) puts a custom app on nomad_custom_apps', async ({ assert }) => {
    const row = stubRow({})
    const { service, created } = fakeDaemon({
      containers: [{ Id: 'old', Names: ['/nomad_custom_myapp'], State: 'running' }],
    })

    const result = await service.recreateCustomAppContainer(row.service_name)

    assert.isTrue(result.success, result.message)
    assert.deepEqual(endpoints(created[0]), [CUSTOM])
  })

  test('Edit keeps a curated app on nomad_default, and no network is made', async ({ assert }) => {
    const row = stubRow({ service_name: 'nomad_cyberchef', is_custom: false })
    const { service, created, createdNetworks } = fakeDaemon({
      containers: [{ Id: 'old', Names: ['/nomad_cyberchef'], State: 'running' }],
    })

    const result = await service.recreateCustomAppContainer(row.service_name)

    assert.isTrue(result.success, result.message)
    assert.deepEqual(endpoints(created[0]), [SHARED])
    assert.deepEqual(createdNetworks, [])
  })

  test('the Kiwix library-mode migration keeps Kiwix on nomad_default', async ({
    assert,
    cleanup,
  }) => {
    const rebuildFromDisk = KiwixLibraryService.prototype.rebuildFromDisk
    KiwixLibraryService.prototype.rebuildFromDisk = async () => 0
    cleanup(() => {
      KiwixLibraryService.prototype.rebuildFromDisk = rebuildFromDisk
    })
    stubRow({ service_name: 'nomad_kiwix_server', is_custom: false })
    const { service, created, createdNetworks } = fakeDaemon({
      containers: [{ Id: 'old', Names: ['/nomad_kiwix_server'], State: 'exited' }],
    })

    await service.migrateKiwixToLibraryMode()

    assert.lengthOf(created, 1)
    assert.deepEqual(endpoints(created[0]), [SHARED])
    assert.deepEqual(createdNetworks, [])
  })
})

test.group('Custom-app network: update', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  test('carriedNetworks drops nomad_default for a custom app and keeps every other network', ({
    assert,
  }) => {
    assert.deepEqual(carriedNetworks([SHARED], true), [CUSTOM])
    assert.deepEqual(carriedNetworks([SHARED, 'my_lan'], true), ['my_lan', CUSTOM])
    assert.deepEqual(carriedNetworks([SHARED, CUSTOM], true), [CUSTOM])
    assert.deepEqual(carriedNetworks([CUSTOM], true), [CUSTOM])
    assert.deepEqual(carriedNetworks(['bridge'], true), ['bridge'])
    assert.deepEqual(carriedNetworks([SHARED], false), [SHARED])
  })

  /** Run an update whose create the daemon refuses, and return the options it was sent. */
  async function updateOptions(isCustom: boolean, opts: Parameters<typeof fakeDaemon>[0] = {}) {
    const row = stubRow({
      service_name: isCustom ? 'nomad_custom_myapp' : 'nomad_cyberchef',
      is_custom: isCustom,
    })
    const daemon = fakeDaemon({
      containers: [{ Id: 'old', Names: [`/${row.service_name}`], State: 'running' }],
      inspect: { HostConfig: {}, Config: {}, NetworkSettings: { Networks: { [SHARED]: {} } } },
      failCreate: true,
      ...opts,
    })
    const result = await daemon.service.updateContainer(row.service_name, '1.28')
    return { result, ...daemon }
  }

  test('an update moves a custom app off nomad_default instead of copying it', async ({
    assert,
  }) => {
    const { result, created, networks } = await updateOptions(true)
    assert.isFalse(result.success) // the daemon refused the create, after it was sent
    assert.lengthOf(created, 1)
    assert.deepEqual(endpoints(created[0]), [CUSTOM])
    assert.isTrue(networks.has(CUSTOM))
  })

  test('an update that cannot make the network leaves the running app alone', async ({
    assert,
  }) => {
    const { result, created, calls } = await updateOptions(true, {
      createNetworkError: { statusCode: 500, message: 'daemon error' },
    })
    assert.isFalse(result.success)
    assert.deepEqual(created, [])
    assert.deepEqual(calls, [])
  })

  test('an update keeps a curated app on nomad_default', async ({ assert }) => {
    const { created, createdNetworks } = await updateOptions(false)
    assert.deepEqual(endpoints(created[0]), [SHARED])
    assert.deepEqual(createdNetworks, [])
  })
})

test.group('Custom-app network: the move at admin start', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  /** Service.query().where('is_custom', true) answers these rows. */
  function stubCustomApps(names: string[]) {
    ;(Service as any).query = () => ({
      where: async (column: string, value: unknown) => {
        if (column !== 'is_custom' || value !== true) throw new Error('unexpected query')
        return names.map((service_name) => ({ service_name }))
      },
    })
  }

  const container = (name: string, networks: string[]) => ({
    Id: `id_${name}`,
    Names: [`/${name}`],
    NetworkSettings: { Networks: Object.fromEntries(networks.map((n) => [n, {}])) },
  })

  test('connects each custom app to nomad_custom_apps, then leaves nomad_default', async ({
    assert,
  }) => {
    stubCustomApps(['nomad_custom_a', 'nomad_custom_b', 'nomad_custom_gone'])
    const { service, calls, createdNetworks } = fakeDaemon({
      containers: [
        container('nomad_custom_a', [SHARED]),
        container('nomad_custom_b', [SHARED, CUSTOM]), // a move cut short last time
        container('nomad_cyberchef', [SHARED]), // curated: not touched
        container('nomad_custom_a_old', [SHARED]), // not the app's container
      ],
    })

    const result = await service.moveCustomAppsToOwnNetwork()

    assert.deepEqual(result, { moved: ['nomad_custom_a', 'nomad_custom_b'], failed: [] })
    assert.lengthOf(createdNetworks, 1)
    assert.deepEqual(calls, [
      `connect ${CUSTOM} id_nomad_custom_a`,
      `disconnect ${SHARED} id_nomad_custom_a`,
      `disconnect ${SHARED} id_nomad_custom_b`,
    ])
  })

  test('is idempotent: apps already moved are left alone', async ({ assert }) => {
    stubCustomApps(['nomad_custom_a'])
    const { service, calls, createdNetworks } = fakeDaemon({
      customNetworkExists: true,
      containers: [container('nomad_custom_a', [CUSTOM])],
    })

    assert.deepEqual(await service.moveCustomAppsToOwnNetwork(), { moved: [], failed: [] })
    assert.deepEqual(calls, [])
    assert.deepEqual(createdNetworks, [])
  })

  test('survives an unreachable Docker and a failing container, and never throws', async ({
    assert,
  }) => {
    stubCustomApps(['nomad_custom_a'])
    const down = fakeDaemon()
    ;(down.service as any).docker.listContainers = async () => {
      throw new Error('connect ENOENT /var/run/docker.sock')
    }
    assert.deepEqual(await down.service.moveCustomAppsToOwnNetwork(), { moved: [], failed: [] })

    stubCustomApps(['nomad_custom_a', 'nomad_custom_b'])
    const flaky = fakeDaemon({
      containers: [container('nomad_custom_a', [SHARED]), container('nomad_custom_b', [SHARED])],
    })
    const getNetwork = (flaky.service as any).docker.getNetwork
    ;(flaky.service as any).docker.getNetwork = (name: string) => ({
      ...getNetwork(name),
      connect: async ({ Container }: { Container: string }) => {
        if (Container === 'id_nomad_custom_a') throw new Error('daemon said no')
        flaky.calls.push(`connect ${name} ${Container}`)
      },
    })
    assert.deepEqual(await flaky.service.moveCustomAppsToOwnNetwork(), {
      moved: ['nomad_custom_b'],
      failed: ['nomad_custom_a'],
    })
    // The app that failed keeps nomad_default: it is never left with no network.
    assert.notInclude(flaky.calls, `disconnect ${SHARED} id_nomad_custom_a`)

    const broken = fakeDaemon({
      containers: [container('nomad_custom_a', [SHARED])],
      createNetworkError: { statusCode: 500, message: 'daemon error' },
    })
    stubCustomApps(['nomad_custom_a'])
    assert.deepEqual(await broken.service.moveCustomAppsToOwnNetwork(), { moved: [], failed: [] })
    assert.deepEqual(broken.calls, [])
  })
})
