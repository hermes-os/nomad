import { test } from '@japa/runner'
import Service from '#models/service'
import { DockerService } from '#services/docker_service'
import { SystemService, decideInstalledSync } from '#services/system_service'

/**
 * Container reconciliation must never read "Docker is unreachable" as "no containers
 * exist". Before this guard, a dockerd restart flipped every installed app to
 * not-installed, and a later Install click force-removed the still-existing container.
 */

const installed = { service_name: 'nomad_cyberchef', installed: true, is_link_tile: false }
const notInstalled = { service_name: 'nomad_cyberchef', installed: false, is_link_tile: false }
const present = [{ service_name: 'nomad_cyberchef' }]

function unreachableDocker(): DockerService {
  const docker = new DockerService()
  ;(docker as any).docker = {
    listContainers: async () => {
      throw new Error('connect ENOENT /var/run/docker.sock')
    },
  }
  return docker
}

test.group('decideInstalledSync', () => {
  test('keeps every row as recorded when Docker could not be reached', ({ assert }) => {
    assert.equal(decideInstalledSync(installed, null), 'keep')
    assert.equal(decideInstalledSync(notInstalled, null), 'keep')
  })

  test('marks an installed row not-installed when Docker lists no such container', ({ assert }) => {
    assert.equal(decideInstalledSync(installed, []), 'mark_not_installed')
  })

  test('marks a not-installed row installed when its container exists', ({ assert }) => {
    assert.equal(decideInstalledSync(notInstalled, present), 'mark_installed')
  })

  test('leaves a row alone when the database already matches Docker', ({ assert }) => {
    assert.equal(decideInstalledSync(installed, present), 'keep')
    assert.equal(decideInstalledSync(notInstalled, []), 'keep')
  })

  test('never reconciles link tiles, which have no container', ({ assert }) => {
    assert.equal(decideInstalledSync({ ...installed, is_link_tile: true }, []), 'keep')
    assert.equal(decideInstalledSync({ ...notInstalled, is_link_tile: true }, present), 'keep')
  })
})

test.group('DockerService.getServicesStatus', () => {
  test('rejects instead of answering an empty list when the daemon is unreachable', async ({
    assert,
  }) => {
    const docker = unreachableDocker()
    await assert.rejects(() => docker.getServicesStatus(), /docker\.sock/)
    // The failure is not cached: a daemon that comes back is seen on the next call.
    ;(docker as any).docker = { listContainers: async () => [] }
    assert.deepEqual(await docker.getServicesStatus(), [])
  })
})

test.group('SystemService.getServicesWithDockerState', () => {
  test('reports dockerAvailable=false, status unknown and changes no row when Docker is down', async ({
    assert,
  }) => {
    const before = await Service.query().select('service_name', 'installed', 'installation_status')
    const system = new SystemService(unreachableDocker())

    const result = await system.getServicesWithDockerState({ installedOnly: false })

    assert.isFalse(result.dockerAvailable)
    for (const service of result.services) assert.equal(service.status, 'unknown')

    const after = await Service.query().select('service_name', 'installed', 'installation_status')
    assert.deepEqual(
      after.map((s) => [s.service_name, s.installed, s.installation_status]),
      before.map((s) => [s.service_name, s.installed, s.installation_status])
    )
  })
})

test.group('DockerService.createContainerPreflight', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  /** A not-installed, idle row, with Service.query stubbed to return it. */
  function stubRow() {
    const saves: string[] = []
    const row = {
      service_name: 'nomad_cyberchef',
      installed: false,
      installation_status: 'idle',
      container_config: null,
      save: async () => {
        saves.push(row.installation_status)
      },
    }
    ;(Service as any).query = () => {
      const chain: any = { where: () => chain, first: async () => row }
      return chain
    }
    return { row, saves }
  }

  function dockerListing(names: string[]) {
    const docker = new DockerService()
    ;(docker as any).docker = { listContainers: async () => names.map((n) => ({ Names: [n] })) }
    const creates: unknown[] = []
    ;(docker as any)._createContainer = async (service: unknown) => {
      creates.push(service)
    }
    return { docker, creates }
  }

  test('refuses to install over an existing container, so the failed create cannot remove it', async ({
    assert,
  }) => {
    const { row, saves } = stubRow()
    const { docker, creates } = dockerListing(['/nomad_cyberchef'])

    const result = await docker.createContainerPreflight('nomad_cyberchef')

    assert.isFalse(result.success)
    assert.include(result.message, 'already exists')
    assert.lengthOf(creates, 0)
    assert.isFalse((docker as any).activeInstallations.has('nomad_cyberchef'))
    assert.equal(row.installation_status, 'idle')
    assert.deepEqual(saves, [])
  })

  test('starts the install when no container of that name exists', async ({ assert }) => {
    const { row, saves } = stubRow()
    const { docker, creates } = dockerListing(['/nomad_kiwix_server'])

    const result = await docker.createContainerPreflight('nomad_cyberchef')

    assert.isTrue(result.success)
    assert.deepEqual(creates, [row])
    assert.isTrue((docker as any).activeInstallations.has('nomad_cyberchef'))
    assert.deepEqual(saves, ['installing'])
  })
})
