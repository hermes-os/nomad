import { test } from '@japa/runner'
import {
  catalogSyncUpdate,
  imageTagAhead,
  type ServiceSeedRecord,
} from '#database/seeders/service_seeder'

/**
 * The per-boot catalog sync must bring an existing curated row up to the current
 * catalog. Before this it wrote only container_config, container_command, metadata,
 * category and ui_location, so a host seeded at 1.29.0 kept 1.29-era image pins,
 * names and icons for ever. The pin must still never take a not-installed row back to
 * an older version than the one it last ran, whose data that version may not read.
 */

const config = (hostPort: string) =>
  JSON.stringify({
    HostConfig: {
      RestartPolicy: { Name: 'unless-stopped' },
      PortBindings: { '11434/tcp': [{ HostPort: hostPort }] },
    },
    ExposedPorts: { '11434/tcp': {} },
  })

/** The catalog record as HEAD ships it. */
const catalog: ServiceSeedRecord = {
  service_name: 'nomad_ollama',
  friendly_name: 'AI Assistant',
  powered_by: 'Ollama',
  display_order: 3,
  description: 'Local AI chat that runs entirely on your hardware - no internet required',
  icon: 'IconWand',
  container_image: 'ollama/ollama:0.33.3',
  source_repo: 'https://github.com/ollama/ollama',
  container_command: 'serve',
  container_config: config('11434'),
  ui_location: '/chat',
  installed: false,
  installation_status: 'idle',
  is_dependency_service: false,
  is_custom: false,
  category: 'ai',
  depends_on: 'nomad_qdrant',
  metadata: '{"gpu":true}',
}

/** Columns the catalog never owns, whatever the row's state. */
const USER_OWNED = [
  'service_name',
  'installed',
  'installation_status',
  'custom_url',
  'auto_update_enabled',
  'available_update_version',
  'available_update_first_seen_at',
  'auto_update_consecutive_failures',
  'auto_update_disabled_reason',
  'update_checked_at',
  'is_user_modified',
  'is_custom',
  'is_deprecated',
  'is_link_tile',
  'link_color',
]

test.group('catalogSyncUpdate', () => {
  test('a not-installed row seeded at an older release takes the full catalog record', ({
    assert,
  }) => {
    const update = catalogSyncUpdate(catalog, {
      installed: false,
      container_config: config('11434'),
      ui_location: '/chat',
      container_image: 'ollama/ollama:0.15.2',
    })

    assert.equal(update.container_image, 'ollama/ollama:0.33.3')
    assert.equal(update.friendly_name, 'AI Assistant')
    assert.equal(update.description, catalog.description)
    assert.equal(update.icon, 'IconWand')
    assert.equal(update.powered_by, 'Ollama')
    assert.equal(update.display_order, 3)
    assert.equal(update.source_repo, 'https://github.com/ollama/ollama')
    assert.equal(update.depends_on, 'nomad_qdrant')
    assert.equal(update.is_dependency_service, false)
    assert.equal(update.container_command, 'serve')
    assert.equal(update.container_config, config('11434'))
    assert.equal(update.ui_location, '/chat')
    assert.equal(update.category, 'ai')
    assert.equal(update.metadata, '{"gpu":true}')
  })

  test('an installed row takes the catalog copy but keeps the image its container runs', ({
    assert,
  }) => {
    const update = catalogSyncUpdate(catalog, {
      installed: true,
      container_config: config('11434'),
      ui_location: '/chat',
      container_image: 'ollama/ollama:0.15.2',
    })

    assert.notProperty(update, 'container_image')
    assert.equal(update.friendly_name, 'AI Assistant')
    assert.equal(update.description, catalog.description)
    assert.equal(update.icon, 'IconWand')
    assert.equal(update.powered_by, 'Ollama')
    assert.equal(update.display_order, 3)
    assert.equal(update.source_repo, 'https://github.com/ollama/ollama')
    assert.equal(update.depends_on, 'nomad_qdrant')
    assert.equal(update.is_dependency_service, false)
  })

  test('an installed row keeps its published host port and matching link', ({ assert }) => {
    const update = catalogSyncUpdate(
      { ...catalog, ui_location: '11434' },
      {
        installed: true,
        container_config: config('21434'),
        ui_location: '21434',
        container_image: 'ollama/ollama:0.15.2',
      }
    )

    assert.equal(update.container_config, config('21434'))
    assert.equal(update.ui_location, '21434')
  })

  test('never writes the columns the user or the machine owns while the image stays', ({
    assert,
  }) => {
    for (const [installed, image] of [
      // An installed row keeps the image its container runs.
      [true, 'ollama/ollama:0.15.2'],
      // A not-installed row already at the pin, or ahead of it.
      [false, 'ollama/ollama:0.33.3'],
      [false, 'ollama/ollama:0.40.0'],
    ] as const) {
      const update = catalogSyncUpdate(catalog, {
        installed,
        container_config: config('11434'),
        ui_location: '/chat',
        container_image: image,
      })
      for (const column of USER_OWNED) assert.notProperty(update, column, image)
    }
  })

  test('a not-installed row that moves to a new pin drops the update recorded against the old image', ({
    assert,
  }) => {
    // Installed at 0.15.2, the nightly check recorded 0.20.0, then the app was uninstalled, which
    // keeps both. Once the row moves to 0.33.3, that record would offer "Update to 0.20.0" after
    // a reinstall: an older image on data 0.33.3 has already migrated.
    const update = catalogSyncUpdate(catalog, {
      installed: false,
      container_config: config('11434'),
      ui_location: '/chat',
      container_image: 'ollama/ollama:0.15.2',
    })

    assert.equal(update.container_image, 'ollama/ollama:0.33.3')
    assert.isNull(update.available_update_version)
    assert.isNull(update.available_update_first_seen_at)
    for (const column of USER_OWNED.filter((c) => !c.startsWith('available_update_'))) {
      assert.notProperty(update, column)
    }
  })

  test('absent optional catalog fields are written as null, not skipped', ({ assert }) => {
    const withoutMetadata: ServiceSeedRecord = { ...catalog }
    delete withoutMetadata.metadata
    const update = catalogSyncUpdate(
      { ...withoutMetadata, container_command: null, depends_on: null },
      { installed: false, container_config: null, ui_location: null, container_image: '' }
    )

    assert.isNull(update.metadata)
    assert.isNull(update.container_command)
    assert.isNull(update.depends_on)
  })

  test('a not-installed row that last ran a newer tag keeps it, so a reinstall does not downgrade its data', ({
    assert,
  }) => {
    // Updated to 0.40.0 through the per-app update, then uninstalled: the row and the data stay.
    const update = catalogSyncUpdate(catalog, {
      installed: false,
      container_config: config('11434'),
      ui_location: '/chat',
      container_image: 'ollama/ollama:0.40.0',
    })

    assert.notProperty(update, 'container_image')
    assert.equal(update.friendly_name, 'AI Assistant')
  })

  test('a not-installed row on the same or an older tag, another repository or no version takes the pin', ({
    assert,
  }) => {
    for (const current of [
      'ollama/ollama:0.15.2',
      'ollama/ollama:0.33.3',
      'ghcr.io/ollama/ollama:0.40.0',
      'ollama/ollama:latest',
      'ollama/ollama',
    ]) {
      const update = catalogSyncUpdate(catalog, {
        installed: false,
        container_config: config('11434'),
        ui_location: '/chat',
        container_image: current,
      })
      assert.equal(update.container_image, 'ollama/ollama:0.33.3', current)
    }
  })
})

test.group('imageTagAhead', () => {
  test('compares the numeric core of the tag, ignoring a v prefix and a build suffix', ({
    assert,
  }) => {
    assert.isTrue(imageTagAhead('jellyfin/jellyfin:10.12.0', 'jellyfin/jellyfin:10.11.11'))
    assert.isTrue(imageTagAhead('qdrant/qdrant:v1.16.3', 'qdrant/qdrant:v1.16'))
    assert.isTrue(
      imageTagAhead('linuxserver/calibre-web:0.6.27', 'linuxserver/calibre-web:0.6.26-ls386')
    )
    assert.isFalse(
      imageTagAhead('linuxserver/calibre-web:0.6.26-ls390', 'linuxserver/calibre-web:0.6.26-ls386')
    )
    assert.isFalse(imageTagAhead('jellyfin/jellyfin:10.11.11', 'jellyfin/jellyfin:10.11.11'))
  })

  test('a registry port is not a tag', ({ assert }) => {
    assert.isTrue(
      imageTagAhead('registry.lan:5000/team/app:2.1.0', 'registry.lan:5000/team/app:2.0.0')
    )
    assert.isFalse(imageTagAhead('registry.lan:5000/team/app', 'registry.lan:5000/team/app:2.0.0'))
  })

  test('a tag without a version, a missing image or another repository is never ahead', ({
    assert,
  }) => {
    assert.isFalse(
      imageTagAhead('excalidraw/excalidraw:sha-9999999', 'excalidraw/excalidraw:sha-4bfc5bb')
    )
    assert.isFalse(imageTagAhead('ollama/ollama:0.40.0', 'ollama/ollama:latest'))
    assert.isFalse(imageTagAhead(null, 'ollama/ollama:0.33.3'))
    assert.isFalse(imageTagAhead(undefined, 'ollama/ollama:0.33.3'))
    assert.isFalse(imageTagAhead('ghcr.io/ollama/ollama:0.40.0', 'ollama/ollama:0.33.3'))
  })
})
