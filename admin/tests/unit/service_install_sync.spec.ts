import { test } from '@japa/runner'
import Service from '#models/service'
import { DockerService } from '#services/docker_service'
import { SystemService, decideInstalledSync } from '#services/system_service'
import { releaseInterruptedClaims } from '#database/seeders/service_seeder'

/**
 * Container reconciliation must never read "Docker is unreachable" as "no containers
 * exist". Before this guard, a dockerd restart flipped every installed app to
 * not-installed, and a later Install click force-removed the still-existing container.
 */

const installed = {
  service_name: 'nomad_cyberchef',
  installed: true,
  is_link_tile: false,
  installation_status: 'idle' as const,
}
const notInstalled = { ...installed, installed: false }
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

  test('leaves a claimed row to the operation that holds it', ({ assert }) => {
    // An update or edit has renamed the container aside, so Docker lists none by this name.
    assert.equal(
      decideInstalledSync({ ...installed, installation_status: 'installing' }, []),
      'keep'
    )
    // An install has created the container but not finished.
    assert.equal(
      decideInstalledSync({ ...notInstalled, installation_status: 'installing' }, present),
      'keep'
    )
    // A failed install is reconciled as before.
    assert.equal(
      decideInstalledSync({ ...notInstalled, installation_status: 'error' }, present),
      'mark_installed'
    )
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

/**
 * Service.query over one stored row. Each conditional UPDATE applies its where and whereNot
 * filters to the row as MySQL would and is logged with the number of rows it changed. `row` is
 * the model instance the code under test holds; refresh() reloads its status from the stored row.
 */
function stubStoredRow(initial: Record<string, any>) {
  const stored: Record<string, any> = { ...initial }
  const updates: { set: string; changed: number }[] = []
  const saves: string[] = []
  const row: any = {
    ...initial,
    save: async () => {
      saves.push(row.installation_status)
      stored.installation_status = row.installation_status
    },
    refresh: async () => {
      row.installation_status = stored.installation_status
    },
  }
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
        updates.push({ set: values.installation_status, changed })
        return [changed]
      },
    }
    return chain
  }
  return { row, stored, updates, saves }
}

const CLAIMED = { set: 'installing', changed: 1 }
const RELEASED = { set: 'idle', changed: 1 }
const REFUSED = { set: 'installing', changed: 0 }

test.group('DockerService.createContainerPreflight', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  /** A not-installed row in `status`. */
  const stubRow = (status = 'idle') =>
    stubStoredRow({
      service_name: 'nomad_cyberchef',
      installed: false,
      installation_status: status,
      container_config: null,
    })

  function dockerListing(names: string[]) {
    const docker = new DockerService()
    const listed = { calls: 0 }
    ;(docker as any).docker = {
      listContainers: async () => {
        listed.calls++
        return names.map((n) => ({ Names: [n] }))
      },
    }
    const creates: unknown[] = []
    ;(docker as any)._createContainer = async (service: unknown) => {
      creates.push(service)
    }
    return { docker, creates, listed }
  }

  test('refuses to install over an existing container, so the failed create cannot remove it', async ({
    assert,
  }) => {
    const { stored, updates } = stubRow()
    const { docker, creates } = dockerListing(['/nomad_cyberchef'])

    const result = await docker.createContainerPreflight('nomad_cyberchef')

    assert.isFalse(result.success)
    assert.include(result.message, 'already exists')
    assert.lengthOf(creates, 0)
    assert.isFalse((docker as any).activeInstallations.has('nomad_cyberchef'))
    // The claim is released, so the row can be installed once the container is gone.
    assert.deepEqual(updates, [CLAIMED, RELEASED])
    assert.equal(stored.installation_status, 'idle')
  })

  test('starts the install when no container of that name exists', async ({ assert }) => {
    const { row, updates, stored } = stubRow()
    const { docker, creates } = dockerListing(['/nomad_kiwix_server'])

    const result = await docker.createContainerPreflight('nomad_cyberchef')

    assert.isTrue(result.success)
    assert.deepEqual(creates, [row])
    assert.isTrue((docker as any).activeInstallations.has('nomad_cyberchef'))
    assert.deepEqual(updates, [CLAIMED])
    assert.equal(stored.installation_status, 'installing')
    // The instance knows about the claim, so the install's final save of 'idle' is written.
    assert.equal(row.installation_status, 'installing')
  })

  test('of two requests for one app, only the one that claims the row reaches Docker', async ({
    assert,
  }) => {
    // Both read the row while it was idle; the other request claimed it first.
    const { row, updates, stored } = stubRow()
    stored.installation_status = 'installing'
    const { docker, creates, listed } = dockerListing([])

    const result = await docker.createContainerPreflight('nomad_cyberchef')

    assert.isFalse(result.success)
    assert.include(result.message, 'already in progress')
    assert.deepEqual(updates, [REFUSED])
    assert.equal(listed.calls, 0)
    assert.lengthOf(creates, 0)
    assert.isFalse((docker as any).activeInstallations.has('nomad_cyberchef'))
    assert.equal(row.installation_status, 'idle')
    assert.equal(stored.installation_status, 'installing')
  })

  test('gives the claim back when starting the install throws', async ({ assert }) => {
    // Nothing resets 'installing' while Nomad runs, so a claim kept here would refuse every later
    // install of the app as already in progress.
    const { row, updates, stored } = stubRow()
    const reload = row.refresh
    row.refresh = async () => {
      throw new Error('Connection lost: The server closed the connection.')
    }
    const { docker, creates } = dockerListing([])

    const result = await docker.createContainerPreflight('nomad_cyberchef')

    assert.isFalse(result.success)
    assert.include(result.message, 'Could not start the installation of nomad_cyberchef')
    assert.lengthOf(creates, 0)
    assert.isFalse((docker as any).activeInstallations.has('nomad_cyberchef'))
    assert.deepEqual(updates, [CLAIMED, RELEASED])
    assert.equal(stored.installation_status, 'idle')

    // Once the database answers again, the next Install goes ahead.
    row.refresh = reload
    const retry = await docker.createContainerPreflight('nomad_cyberchef')
    assert.isTrue(retry.success, retry.message)
    assert.deepEqual(creates, [row])
  })

  test('a stored config that is not valid JSON fails before the row is claimed', async ({
    assert,
  }) => {
    const { row, updates, stored } = stubRow()
    row.container_config = '{"HostConfig":'
    const { docker, creates } = dockerListing([])

    await assert.rejects(
      () => docker.createContainerPreflight('nomad_cyberchef'),
      /Invalid container configuration/
    )
    assert.deepEqual(updates, [])
    assert.lengthOf(creates, 0)
    assert.equal(stored.installation_status, 'idle')
  })
})

test.group('DockerService.updateContainer', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  /** An installed app on `image`. */
  const stubInstalled = (image: string) =>
    stubStoredRow({
      service_name: 'nomad_jellyfin',
      installed: true,
      installation_status: 'idle',
      container_image: image,
    })

  function dockerNoPull() {
    const docker = new DockerService()
    const pulls: string[] = []
    ;(docker as any).pullImage = async (image: string) => {
      pulls.push(image)
      throw new Error('pull must not run')
    }
    return { docker, pulls }
  }

  test('refuses a target that is not newer than the running tag', async ({ assert }) => {
    for (const target of ['10.10.7', '10.11.11', 'v10.11.11']) {
      const { row, updates } = stubInstalled('jellyfin/jellyfin:10.11.11')
      const { docker, pulls } = dockerNoPull()

      const result = await docker.updateContainer('nomad_jellyfin', target)

      assert.isFalse(result.success, target)
      assert.include(result.message, 'not newer than the installed 10.11.11', target)
      assert.deepEqual(pulls, [], target)
      assert.deepEqual(updates, [], target)
      assert.equal(row.container_image, 'jellyfin/jellyfin:10.11.11')
    }
  })

  test('a newer target passes the check and starts the pull', async ({ assert }) => {
    const { stored, updates } = stubInstalled('jellyfin/jellyfin:10.11.11')
    const { docker, pulls } = dockerNoPull()

    const result = await docker.updateContainer('nomad_jellyfin', '10.11.12')

    assert.isFalse(result.success)
    assert.deepEqual(pulls, ['jellyfin/jellyfin:10.11.12'])
    // Claimed for the run, then released when the stubbed pull failed.
    assert.deepEqual(updates, [CLAIMED, RELEASED])
    assert.equal(stored.installation_status, 'idle')
  })

  test('a second Update while one runs leaves the running update marked in progress', async ({
    assert,
  }) => {
    // The other run (another tab, or the queue worker's auto-update) claimed the row after this
    // request read it as idle, so only the conditional claim can see it.
    const { stored, updates } = stubInstalled('jellyfin/jellyfin:10.11.11')
    stored.installation_status = 'installing'
    const { docker, pulls } = dockerNoPull()

    const result = await docker.updateContainer('nomad_jellyfin', '10.11.12')

    assert.isFalse(result.success)
    assert.include(result.message, 'already has an update in progress')
    assert.deepEqual(updates, [REFUSED])
    assert.equal(stored.installation_status, 'installing')
    assert.deepEqual(pulls, [])
  })
})

test.group('DockerService.forceReinstall', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  /** An installed app, and a daemon that logs what is done to its container and volumes. */
  function stubReinstall() {
    const stub = stubStoredRow({
      service_name: 'nomad_jellyfin',
      installed: true,
      installation_status: 'idle',
      container_config: null,
    })
    const docker = new DockerService()
    const calls: string[] = []
    ;(docker as any).docker = {
      listContainers: async () => {
        calls.push('listContainers')
        return [{ Id: 'abc', Names: ['/nomad_jellyfin'], State: 'exited' }]
      },
      getContainer: () => ({
        remove: async () => {
          calls.push('remove')
        },
      }),
      listVolumes: async () => {
        calls.push('listVolumes')
        return { Volumes: [] }
      },
    }
    const creates: unknown[] = []
    ;(docker as any)._createContainer = async (service: unknown) => {
      creates.push(service)
    }
    return { ...stub, docker, calls, creates }
  }

  test('refuses while another operation holds the row, before it touches the container', async ({
    assert,
  }) => {
    // An update (another tab, or the queue worker's auto-update) claimed the row.
    const { stored, updates, docker, calls, creates } = stubReinstall()
    stored.installation_status = 'installing'

    const result = await docker.forceReinstall('nomad_jellyfin')

    assert.isFalse(result.success)
    assert.include(result.message, 'already in progress')
    assert.deepEqual(calls, [])
    assert.lengthOf(creates, 0)
    assert.deepEqual(updates, [REFUSED])
    assert.equal(stored.installation_status, 'installing')
    assert.isFalse((docker as any).activeInstallations.has('nomad_jellyfin'))
  })

  test('claims the row, then removes and recreates the container', async ({ assert }) => {
    const { row, updates, saves, docker, calls, creates } = stubReinstall()

    const result = await docker.forceReinstall('nomad_jellyfin')

    assert.isTrue(result.success, result.message)
    assert.deepEqual(updates, [CLAIMED])
    assert.deepEqual(calls, ['listContainers', 'remove', 'listVolumes'])
    assert.deepEqual(creates, [row])
    // Step 4 saved 'installing' onto the instance, so the install's final save of 'idle' is written.
    assert.deepEqual(saves, ['installing'])
  })
})

test.group('releaseInterruptedClaims', (group) => {
  group.each.teardown(() => {
    delete (Service as any).query
  })

  test('gives back the claims a restart cut short and leaves every other status', async ({
    assert,
  }) => {
    const rows = [
      { service_name: 'nomad_jellyfin', installation_status: 'installing' },
      { service_name: 'nomad_kiwix_server', installation_status: 'error' },
      { service_name: 'nomad_cyberchef', installation_status: 'idle' },
    ]
    ;(Service as any).query = () => {
      const filters: ((row: Record<string, any>) => boolean)[] = []
      const chain: any = {
        where: (column: string, value: unknown) => {
          filters.push((row) => row[column] === value)
          return chain
        },
        update: async (values: Record<string, any>) => {
          const matched = rows.filter((row) => filters.every((matches) => matches(row)))
          for (const row of matched) Object.assign(row, values)
          return [matched.length]
        },
      }
      return chain
    }

    await releaseInterruptedClaims()

    assert.deepEqual(
      rows.map((row) => row.installation_status),
      ['idle', 'error', 'idle']
    )
  })
})
