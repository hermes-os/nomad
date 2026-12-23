import { test } from '@japa/runner'
import env from '#start/env'
import SystemController, { parseDockerBind, toDockerBind } from '#controllers/system_controller'
import { evaluateCustomApp } from '#services/custom_app_guard'
import { updateCustomAppValidator } from '#validators/system'

// A curated app's binds may carry Docker options (`:ro`). The edit form used to receive them
// glued onto container_path, which the validator then refused (no colons), so MeshCore Web could
// never be saved; and a hand-corrected edit silently dropped `:ro`. The options now travel in a
// separate `mode` field from GET through PUT.

const MESHCORE_BINDS = [
  '/opt/nomad/storage/meshcore-web/nginx-ssl.conf:/etc/nginx/conf.d/default.conf:ro',
  '/opt/nomad/storage/meshcore-web/certs:/certs:ro',
]

const meshcoreConfig = () =>
  JSON.stringify({
    HostConfig: {
      RestartPolicy: { Name: 'unless-stopped' },
      PortBindings: { '443/tcp': [{ HostPort: '8500' }] },
      Binds: MESHCORE_BINDS,
    },
    ExposedPorts: { '443/tcp': {} },
  })

const makeController = () => new SystemController({} as any, {} as any, {} as any, {} as any)

test.group('custom app bind options', () => {
  test('parseDockerBind keeps the options segment out of the container path and toDockerBind restores it', ({
    assert,
  }) => {
    assert.deepEqual(parseDockerBind(MESHCORE_BINDS[0]), {
      host_path: '/opt/nomad/storage/meshcore-web/nginx-ssl.conf',
      container_path: '/etc/nginx/conf.d/default.conf',
      mode: 'ro',
    })
    assert.deepEqual(parseDockerBind('/opt/nomad/storage/x:/data'), {
      host_path: '/opt/nomad/storage/x',
      container_path: '/data',
    })
    for (const bind of [
      ...MESHCORE_BINDS,
      '/opt/nomad/storage/x:/data',
      '/opt/nomad/storage/y:/y:ro,z',
    ]) {
      assert.equal(toDockerBind(parseDockerBind(bind)), bind)
    }
  })

  test('toDockerBind hands Docker the host path the guard checked, normalised', ({ assert }) => {
    assert.equal(
      toDockerBind({ host_path: '/opt//nomad/storage/./x/', container_path: '/data', mode: 'ro' }),
      '/opt/nomad/storage/x:/data:ro'
    )
    assert.equal(
      toDockerBind({ host_path: '/opt/nomad/storage/app/../media', container_path: '/media' }),
      '/opt/nomad/storage/media:/media'
    )
  })

  test('the seeded MeshCore Web config round-trips through the edit shape, the validator and merge', async ({
    assert,
  }) => {
    const controller = makeController() as any
    const raw = meshcoreConfig()
    const form = controller.parseCustomContainerConfig({
      service_name: 'nomad_meshcore_web',
      friendly_name: 'MeshCore Web',
      container_image: 'ghcr.io/axistem-dev/meshcore-web:v1.45.0',
      container_config: raw,
      category: 'networking',
      icon: null,
    })
    assert.deepEqual(form.volumes, [
      {
        host_path: '/opt/nomad/storage/meshcore-web/nginx-ssl.conf',
        container_path: '/etc/nginx/conf.d/default.conf',
        mode: 'ro',
      },
      { host_path: '/opt/nomad/storage/meshcore-web/certs', container_path: '/certs', mode: 'ro' },
    ])

    // Exactly what CustomAppModal submits back on Save & Recreate.
    const payload = await updateCustomAppValidator.validate({
      service_name: form.service_name,
      friendly_name: form.friendly_name,
      image: form.image,
      ports: form.ports,
      volumes: form.volumes,
      env: form.env,
    })
    const { containerConfig } = controller.mergeCustomContainerConfig(raw, payload)
    assert.deepEqual(containerConfig.HostConfig.Binds, MESHCORE_BINDS)

    // updateCustomApp runs the guard on the same payload: nothing to block or override.
    const guarded = (volumes = payload.volumes) =>
      evaluateCustomApp({ image: payload.image, volumes })
    assert.deepEqual(guarded(), { blocked: [], warnings: [] })

    // After the operator moves storage, the seeder writes the new prefix into a curated app nobody
    // edited, so it still saves cleanly. One edited before the move keeps the old prefix: it saves,
    // with a warning per bind that names the new path. The recreated container mounts the moved
    // data either way (DockerService rewrites the prefix).
    const previous = env.get('NOMAD_STORAGE_PATH')
    env.set('NOMAD_STORAGE_PATH', '/mnt/pool/nomad')
    try {
      const reseeded = payload.volumes!.map((v) => ({
        ...v,
        host_path: v.host_path.replace('/opt/nomad/storage/', '/mnt/pool/nomad/'),
      }))
      assert.deepEqual(guarded(reseeded), { blocked: [], warnings: [] })
      const frozen = guarded()
      assert.deepEqual(frozen.blocked, [])
      assert.lengthOf(frozen.warnings, 2)
      assert.include(frozen.warnings[1], 'Use /mnt/pool/nomad/meshcore-web/certs instead.')
    } finally {
      env.set('NOMAD_STORAGE_PATH', previous ?? '/opt/nomad/storage')
    }
  })

  test('the validator accepts known bind options only', async ({ assert }) => {
    const base = { service_name: 's', friendly_name: 'S', image: 'nginx:1.27' }
    for (const mode of ['ro', 'rw', 'z', 'Z', 'ro,z', 'rshared']) {
      const payload = await updateCustomAppValidator.validate({
        ...base,
        volumes: [{ host_path: '/opt/nomad/storage/x', container_path: '/data', mode }],
      })
      assert.equal(payload.volumes?.[0].mode, mode)
    }
    for (const mode of ['ro:/etc', 'rw,evil', '/etc', 'ro;rm']) {
      await assert.rejects(() =>
        updateCustomAppValidator.validate({
          ...base,
          volumes: [{ host_path: '/opt/nomad/storage/x', container_path: '/data', mode }],
        })
      )
    }
  })
})
