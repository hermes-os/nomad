import { test } from '@japa/runner'
import Service from '#models/service'
import { DockerService } from '#services/docker_service'

/**
 * Save & Recreate and a custom app's image update rebuild the container from the stored config.
 * Its binds are as saved, so after the operator moves storage they can still name the default
 * root. An install points them at the real root; the recreate must do the same, or the app comes
 * back on the old, empty location.
 *
 * The real root comes from the stubbed admin mount, and the default root is always one of the
 * prefixes a stored bind is matched against, so no test here sets NOMAD_STORAGE_PATH. Japa runs the
 * node:test specs in this process too, between these tests' awaits, and the guard's specs read it.
 */

const MOVED_ROOT = '/mnt/pool/nomad'

const storedConfig = (
  binds = [
    '/opt/nomad/storage/myapp:/data',
    '/opt/nomad/storage/myapp/certs:/certs:ro',
    '/srv/media:/media:ro',
  ]
) =>
  JSON.stringify({
    HostConfig: {
      RestartPolicy: { Name: 'unless-stopped' },
      Binds: binds,
    },
  })

test.group('DockerService.recreateCustomAppContainer', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  /**
   * An installed custom app saved before the move, with Service.query stubbed to return it. The
   * conditional UPDATEs that claim and release the row apply their filters to `stored`, as MySQL
   * would, and are logged in `updates`.
   */
  function stubRow(config = storedConfig(), overrides: Record<string, any> = {}) {
    const row = {
      service_name: 'nomad_custom_myapp',
      container_image: 'nginx:1.27',
      container_config: config,
      container_command: null,
      installed: true,
      installation_status: 'idle',
      save: async () => {},
      ...overrides,
    }
    const stored: Record<string, any> = { ...row }
    const updates: string[] = []
    ;(Service as any).query = () => {
      const filters: ((candidate: Record<string, any>) => boolean)[] = []
      const chain: any = {
        where: (column: string, value: unknown) => {
          filters.push((candidate) => candidate[column] === value)
          return chain
        },
        whereNot: (column: string, value: unknown) => {
          filters.push((candidate) => candidate[column] !== value)
          return chain
        },
        first: async () => row,
        update: async (values: { installation_status: string }) => {
          const changed = filters.every((matches) => matches(stored)) ? 1 : 0
          if (changed) Object.assign(stored, values)
          updates.push(`${values.installation_status}:${changed}`)
          return [changed]
        },
      }
      return chain
    }
    return Object.assign(row, { stored, updates })
  }

  /** A daemon whose admin container has its /app/storage mounted from the moved root. */
  function dockerAfterMove(root = MOVED_ROOT) {
    const docker = new DockerService()
    const created: any[] = []
    ;(docker as any).docker = {
      listContainers: async () => [{ Id: 'admin', Names: ['/nomad_admin'], State: 'running' }],
      getContainer: () => ({
        inspect: async () => ({
          Mounts: [{ Type: 'bind', Destination: '/app/storage', Source: root }],
        }),
      }),
      listImages: async () => [{ RepoTags: ['nginx:1.27'] }],
      info: async () => ({ LoggingDriver: 'json-file' }),
      createContainer: async (options: any) => {
        created.push(options)
        return { start: async () => {} }
      },
    }
    ;(docker as any).pullImage = async () => {}
    ;(docker as any)._awaitContainerReady = async () => ({ ready: true })
    return { docker, created }
  }

  for (const [label, opts] of [
    ['Save & Recreate', {}],
    ['an image update', { forcePull: true }],
  ] as const) {
    test(`${label} mounts binds saved under the default root at the moved storage root`, async ({
      assert,
    }) => {
      const row = stubRow()
      const { docker, created } = dockerAfterMove()

      const result = await docker.recreateCustomAppContainer(row.service_name, opts)

      assert.isTrue(result.success, result.message)
      assert.lengthOf(created, 1)
      assert.deepEqual(created[0].HostConfig.Binds, [
        `${MOVED_ROOT}/myapp:/data`,
        `${MOVED_ROOT}/myapp/certs:/certs:ro`,
        '/srv/media:/media:ro',
      ])
      // The stored config keeps the binds as saved, so the edit form still warns about them.
      assert.equal(row.container_config, storedConfig())
      // Claimed for the recreate, then given back.
      assert.deepEqual(row.updates, ['installing:1', 'idle:1'])
      assert.equal(row.stored.installation_status, 'idle')
    })
  }

  test('a bind already under a root that sits inside the default root is left alone', async ({
    assert,
  }) => {
    // Storage moved to a disk mounted inside the default root. Its binds match the default
    // prefix too, and used to be rewritten to .../disk2/disk2/zim, an empty folder.
    const disk2 = '/opt/nomad/storage/disk2'
    const row = stubRow(storedConfig([`${disk2}/zim:/data`, '/opt/nomad/storage/zim:/old']))
    const { docker, created } = dockerAfterMove(disk2)

    const result = await docker.recreateCustomAppContainer(row.service_name)

    assert.isTrue(result.success, result.message)
    assert.deepEqual(created[0].HostConfig.Binds, [`${disk2}/zim:/data`, `${disk2}/zim:/old`])
  })

  test('a seeded root inside the real root still moves to the root', async ({ assert }) => {
    // The admin's storage is mounted from /opt/nomad, so the default root sits inside the real
    // one: binds saved under the default root are rewritten to the mount, binds already under
    // the mount are left alone.
    const row = stubRow(storedConfig(['/opt/nomad/storage/zim:/data', '/opt/nomad/zim:/zim']))
    const { docker, created } = dockerAfterMove('/opt/nomad')

    await docker.recreateCustomAppContainer(row.service_name)

    assert.deepEqual(created[0].HostConfig.Binds, ['/opt/nomad/zim:/data', '/opt/nomad/zim:/zim'])
  })

  test('keeps the log size cap an install applies', async ({ assert }) => {
    const row = stubRow()
    const { docker, created } = dockerAfterMove()

    await docker.recreateCustomAppContainer(row.service_name)

    assert.deepEqual(created[0].HostConfig.LogConfig, {
      Type: 'json-file',
      Config: { 'max-size': '10m', 'max-file': '3' },
    })
    assert.deepEqual(created[0].HostConfig.RestartPolicy, { Name: 'unless-stopped' })
  })

  test('refuses while another operation holds the row, before any Docker call', async ({
    assert,
  }) => {
    // An install or update (another tab, or the queue worker's auto-update) claimed the row.
    const row = stubRow()
    row.stored.installation_status = 'installing'
    const { docker, created } = dockerAfterMove()
    const listed = { calls: 0 }
    const list = (docker as any).docker.listContainers
    ;(docker as any).docker.listContainers = async () => {
      listed.calls++
      return list()
    }

    const result = await docker.recreateCustomAppContainer(row.service_name)

    assert.isFalse(result.success)
    assert.include(result.message, 'already has an operation in progress')
    assert.equal(listed.calls, 0)
    assert.lengthOf(created, 0)
    assert.deepEqual(row.updates, ['installing:0'])
    assert.equal(row.stored.installation_status, 'installing')
  })

  test('gives the claim back when the recreate fails and rolls back', async ({ assert }) => {
    const row = stubRow()
    const { docker } = dockerAfterMove()
    ;(docker as any).docker.createContainer = async () => {
      throw new Error('Bind for 0.0.0.0:8080 failed: port is already allocated')
    }

    const result = await docker.recreateCustomAppContainer(row.service_name)

    assert.isFalse(result.success)
    assert.include(result.message, 'rolled back')
    assert.deepEqual(row.updates, ['installing:1', 'idle:1'])
    assert.equal(row.stored.installation_status, 'idle')
  })

  test('a rename that fails leaves the original container in place and starts it again', async ({
    assert,
  }) => {
    // A stale nomad_custom_myapp_old that could not be removed holds the name the original is
    // renamed to, so the rename throws before anything new exists.
    const row = stubRow()
    const { docker, created } = dockerAfterMove()
    const calls: string[] = []
    const admin = (docker as any).docker.getContainer()
    ;(docker as any).docker.listContainers = async () => [
      { Id: 'admin', Names: ['/nomad_admin'], State: 'running' },
      { Id: 'app', Names: ['/nomad_custom_myapp'], State: 'running' },
      { Id: 'stale', Names: ['/nomad_custom_myapp_old'], State: 'exited' },
    ]
    ;(docker as any).docker.getContainer = (id: string) => {
      if (id !== 'app' && id !== 'stale') return admin
      const log = (action: string) => async () => {
        calls.push(`${id}:${action}`)
      }
      return {
        stop: log('stop'),
        start: log('start'),
        remove: async () => {
          calls.push(`${id}:remove`)
          if (id === 'stale') throw new Error('removal of container stale is already in progress')
        },
        rename: async ({ name }: { name: string }) => {
          calls.push(`${id}:rename:${name}`)
          if (id === 'app') {
            throw new Error(
              'Conflict. The container name "/nomad_custom_myapp_old" is already in use'
            )
          }
        },
      }
    }

    const result = await docker.recreateCustomAppContainer(row.service_name)

    assert.isFalse(result.success)
    assert.include(result.message, 'rolled back')
    assert.lengthOf(created, 0)
    assert.deepEqual(calls, [
      'stale:remove',
      'app:stop',
      'app:rename:nomad_custom_myapp_old',
      'app:start',
    ])
    assert.deepEqual(row.updates, ['installing:1', 'idle:1'])
  })

  test('an AI Assistant edit keeps the GPU access, ROCm image and env its install added', async ({
    assert,
  }) => {
    // The stored config holds what the edit form shows. The install added the AMD devices, the
    // :rocm image and the OLLAMA_* env on top, and only the running container has them.
    const row = stubRow(
      JSON.stringify({
        HostConfig: {
          RestartPolicy: { Name: 'unless-stopped' },
          Binds: [`${MOVED_ROOT}/ollama:/root/.ollama`],
        },
        Env: ['OLLAMA_CONTEXT_LENGTH=16384'],
      }),
      { service_name: 'nomad_ollama', container_image: 'ollama/ollama:0.24.0' }
    )
    const amdDevices = [
      { PathOnHost: '/dev/kfd', PathInContainer: '/dev/kfd', CgroupPermissions: 'rwm' },
      { PathOnHost: '/dev/dri', PathInContainer: '/dev/dri', CgroupPermissions: 'rwm' },
    ]
    const ollamaInspect = {
      Config: {
        Image: 'ollama/ollama:rocm',
        Env: [
          'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
          'OLLAMA_HOST=0.0.0.0:11434',
          'OLLAMA_CONTEXT_LENGTH=8192',
          'OLLAMA_NO_CLOUD=1',
          'OLLAMA_FLASH_ATTENTION=1',
          'OLLAMA_KV_CACHE_TYPE=q8_0',
          'HSA_OVERRIDE_GFX_VERSION=11.0.0',
          'OLLAMA_IGPU_ENABLE=1',
          // Set by an earlier edit, then removed in this one.
          'OLLAMA_KEEP_ALIVE=24h',
        ],
      },
      HostConfig: { Devices: amdDevices },
    }
    const { docker, created } = dockerAfterMove()
    const renamed: string[] = []
    ;(docker as any).docker.listContainers = async () => [
      { Id: 'admin', Names: ['/nomad_admin'], State: 'running' },
      { Id: 'ollama', Names: ['/nomad_ollama'], State: 'running' },
    ]
    ;(docker as any).docker.getContainer = (id: string) =>
      id === 'ollama'
        ? {
            inspect: async () => ollamaInspect,
            stop: async () => {},
            rename: async ({ name }: { name: string }) => {
              renamed.push(name)
            },
          }
        : {
            inspect: async () => ({
              Mounts: [{ Type: 'bind', Destination: '/app/storage', Source: MOVED_ROOT }],
            }),
          }
    ;(docker as any).docker.listImages = async () => [{ RepoTags: ['ollama/ollama:rocm'] }]

    const result = await docker.recreateCustomAppContainer('nomad_ollama')

    assert.isTrue(result.success, result.message)
    assert.deepEqual(renamed, ['nomad_ollama_old'])
    assert.equal(created[0].Image, 'ollama/ollama:rocm')
    assert.deepEqual(created[0].HostConfig.Devices, amdDevices)
    assert.deepEqual(created[0].Env, [
      'OLLAMA_CONTEXT_LENGTH=16384',
      'OLLAMA_NO_CLOUD=1',
      'OLLAMA_FLASH_ATTENTION=1',
      'OLLAMA_KV_CACHE_TYPE=q8_0',
      'HSA_OVERRIDE_GFX_VERSION=11.0.0',
      'OLLAMA_IGPU_ENABLE=1',
    ])
    // The row keeps its version tag, as an update does.
    assert.equal(row.container_image, 'ollama/ollama:0.24.0')
  })
})
