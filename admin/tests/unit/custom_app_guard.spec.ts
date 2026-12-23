import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import env from '#start/env'
import {
  type BindMountInput,
  evaluateBindMounts,
  evaluateImageReference,
} from '../../app/services/custom_app_guard.js'

// ── Bind mounts ──────────────────────────────────────────────────────────────
// These assume the default storage root (/opt/nomad/storage), i.e. NOMAD_STORAGE_PATH unset.

test('evaluateBindMounts hard-blocks the Docker socket', () => {
  const { blocked } = evaluateBindMounts([
    { host_path: '/var/run/docker.sock', container_path: '/var/run/docker.sock' },
  ])
  assert.equal(blocked.length, 1)
})

test('evaluateBindMounts hard-blocks core system directories', () => {
  for (const dir of ['/etc', '/proc/foo', '/sys', '/boot', '/dev/sda']) {
    const { blocked } = evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
    assert.equal(blocked.length, 1, `${dir} should be blocked`)
  }
})

test('evaluateBindMounts hard-blocks mounting at or above the install tree', () => {
  for (const dir of ['/', '/opt', '/opt/nomad']) {
    const { blocked } = evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
    assert.equal(blocked.length, 1, `${dir} should be blocked`)
  }
})

test('evaluateBindMounts hard-blocks host binaries, root persistence paths and Docker state', () => {
  // A read-write bind on any of these is root on the host at the next exec, login or cron tick.
  for (const dir of [
    '/usr',
    '/usr/lib/systemd/system',
    '/bin',
    '/sbin',
    '/lib',
    '/lib64',
    '/root',
    '/root/.ssh',
    '/var/spool/cron',
    '/var/spool/cron/crontabs',
    '/var/lib/docker',
    '/var/lib/containerd',
    '/var/lib/dpkg',
    '/var/lib/dpkg/info',
    '/home/alice/.ssh',
    '/home/alice/.ssh/authorized_keys',
  ]) {
    const { blocked } = evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
    assert.equal(blocked.length, 1, `${dir} should be blocked`)
  }
})

test('evaluateBindMounts hard-blocks what runs as a user at their next login or shell', () => {
  // The same outcome as authorized_keys: code running as the operator, who usually has sudo.
  // Every hidden entry directly in a home folder, and bin, which Debian's .profile puts on PATH.
  for (const dir of [
    '/home/alice/.sshkeys',
    '/home/alice/.bashrc',
    '/home/alice/.profile',
    '/home/alice/.config',
    '/home/alice/.config/autostart',
    '/home/alice/.local/bin',
    '/home/alice/bin',
    '/home/alice/bin/',
  ]) {
    const { blocked, warnings } = evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
    assert.equal(blocked.length, 1, `${dir} should be blocked`)
    assert.ok(blocked[0].includes("a user's SSH keys, shell start-up files or ~/bin"), blocked[0])
    assert.equal(warnings.length, 0, dir)
  }
})

test('evaluateBindMounts hard-blocks the directories above a blocked path', () => {
  // A mount of the parent hands the container the blocked child as well.
  const parents = [
    '/var',
    '/var/lib',
    '/var/spool',
    '/var/',
    '/home',
    '/home/alice',
    '/home/alice/',
  ]
  for (const dir of parents) {
    const { blocked } = evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
    assert.equal(blocked.length, 1, `${dir} should be blocked`)
  }
})

test('evaluateBindMounts normalises duplicate slashes, dot segments and trailing slashes first', () => {
  for (const dir of [
    '//root',
    '/usr//bin',
    '/var/lib//docker/',
    '/opt/nomad/storage/../compose.yml',
    '/opt/nomad/./mysql/',
    '/home/alice/./.ssh',
    '/mnt/../home/alice',
  ]) {
    const { blocked } = evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
    assert.equal(blocked.length, 1, `${dir} should be blocked`)
  }
  // Linux paths are case-sensitive, as Docker passes them: /ETC is not /etc.
  const upper = evaluateBindMounts([{ host_path: '/ETC', container_path: '/data' }])
  assert.equal(upper.blocked.length, 0)
  assert.equal(upper.warnings.length, 1)
})

/** Run `fn` with NOMAD_STORAGE_PATH set as if the operator had moved storage to `path`. */
function withStorageAt(path: string, fn: () => void) {
  const previous = env.get('NOMAD_STORAGE_PATH')
  env.set('NOMAD_STORAGE_PATH', path)
  try {
    fn()
  } finally {
    env.set('NOMAD_STORAGE_PATH', previous ?? '/opt/nomad/storage')
  }
}

test('evaluateBindMounts still guards the install tree when storage was relocated', () => {
  withStorageAt('/mnt/pool/nomad', () => {
    for (const dir of [
      '/opt',
      '/opt/nomad',
      '/opt/nomad/compose.yml',
      '/opt/nomad/mysql',
      '/opt/nomad/redis',
      '/opt/nomad/sidecar-updater',
      '/opt/nomad/storage/../mysql',
    ]) {
      const { blocked } = evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
      assert.equal(blocked.length, 1, `${dir} should be blocked`)
    }
    // Siblings of a relocated storage root are an operator's other data, not nomad's files.
    const sibling = evaluateBindMounts([{ host_path: '/mnt/pool/media', container_path: '/data' }])
    assert.equal(sibling.blocked.length, 0)
    const inside = evaluateBindMounts([
      { host_path: '/mnt/pool/nomad/app', container_path: '/data' },
    ])
    assert.deepEqual(inside, { blocked: [], warnings: [] })
  })
})

test('evaluateBindMounts allows binds under the default storage root after a move, with a warning', () => {
  // Custom apps and edited curated apps keep the /opt/nomad/storage prefix they were saved with.
  // That is not Nomad's install tree, so an edited Kiwix or MeshCore Web still saves. DockerService
  // mounts such a bind at the new storage root, but the stored config keeps the old path, so each
  // one is warned about, with the path to use under the new storage root.
  withStorageAt('/mnt/pool/nomad', () => {
    const cases: [BindMountInput, string][] = [
      [{ host_path: '/opt/nomad/storage/zim', container_path: '/data' }, '/mnt/pool/nomad/zim'],
      [
        {
          host_path: '/opt/nomad/storage/meshcore-web/certs',
          container_path: '/certs',
          mode: 'ro',
        },
        '/mnt/pool/nomad/meshcore-web/certs',
      ],
      [{ host_path: '/opt/nomad/storage/', container_path: '/data' }, '/mnt/pool/nomad'],
    ]
    for (const [volume, moved] of cases) {
      const { blocked, warnings } = evaluateBindMounts([volume])
      assert.deepEqual(blocked, [], volume.host_path)
      assert.equal(warnings.length, 1, volume.host_path)
      assert.ok(warnings[0].includes(`Use ${moved} instead.`), warnings[0])
    }
    // Any other path outside storage keeps the general warning.
    const other = evaluateBindMounts([{ host_path: '/srv/media', container_path: '/data' }])
    assert.equal(other.warnings.length, 1)
    assert.ok(other.warnings[0].includes('outside the managed storage root (/mnt/pool/nomad)'))
  })
})

test('evaluateBindMounts allows binds inside a storage root kept in a hidden folder', () => {
  // The hidden entries of a home folder are blocked as a whole, but the storage root the operator
  // put in one is still where the apps' data lives. The rest of that home folder stays blocked.
  const check = (dir: string) => evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
  for (const root of ['/home/alice/.local/share/nomad', '/home/alice/.nomad']) {
    withStorageAt(root, () => {
      assert.deepEqual(check(`${root}/zim`), { blocked: [], warnings: [] }, root)
      assert.deepEqual(check(root), { blocked: [], warnings: [] }, root)
      for (const dir of ['/home/alice/.local/bin', '/home/alice/.ssh', '/home/alice/bin']) {
        assert.equal(
          check(dir).blocked.length,
          1,
          `${dir} should be blocked with storage at ${root}`
        )
      }
    })
  }
  // A storage root that is a home folder, or /home, holds those files itself.
  for (const root of ['/home/alice', '/home']) {
    withStorageAt(root, () => {
      for (const dir of ['/home/alice/.ssh', '/home/alice/.bashrc', '/home/alice/bin']) {
        assert.equal(
          check(dir).blocked.length,
          1,
          `${dir} should be blocked with storage at ${root}`
        )
      }
      assert.deepEqual(check('/home/alice/zim'), { blocked: [], warnings: [] }, root)
    })
  }
})

test('evaluateBindMounts hard-blocks the install tree beside the storage root', () => {
  // compose.yml holds APP_KEY and the database passwords and the updater runs `compose up` on it.
  for (const dir of [
    '/opt/nomad/compose.yml',
    '/opt/nomad/mysql',
    '/opt/nomad/redis',
    '/opt/nomad/sidecar-updater',
    '/opt/nomad/storage/../mysql',
  ]) {
    const { blocked } = evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
    assert.equal(blocked.length, 1, `${dir} should be blocked`)
  }
})

test('evaluateBindMounts hard-blocks the old upstream install path, a link to the install tree', () => {
  // Migrated hosts keep /opt/project-nomad as a symlink to /opt/nomad, and Docker follows it.
  const legacy = [
    '/opt/project-nomad',
    '/opt/project-nomad/',
    '/opt/project-nomad/compose.yml',
    '/opt/project-nomad/mysql',
    '/opt/project-nomad/./redis',
    '/opt/project-nomad/storage/zim',
    '/opt/project-nomad/storage/../compose.yml',
  ]
  const blockedCount = (dir: string) =>
    evaluateBindMounts([{ host_path: dir, container_path: '/data' }]).blocked.length
  for (const dir of legacy) assert.equal(blockedCount(dir), 1, `${dir} should be blocked`)
  withStorageAt('/mnt/pool/nomad', () => {
    for (const dir of legacy) assert.equal(blockedCount(dir), 1, `${dir} should be blocked`)
  })
  // Only a storage root that is itself configured there is mountable, as inside /opt/nomad.
  withStorageAt('/opt/project-nomad/storage', () => {
    const zim = evaluateBindMounts([
      { host_path: '/opt/project-nomad/storage/zim', container_path: '/data' },
    ])
    assert.deepEqual(zim, { blocked: [], warnings: [] })
    assert.equal(blockedCount('/opt/project-nomad/compose.yml'), 1)
  })
})

test('evaluateBindMounts still only warns on ordinary data paths outside the storage root', () => {
  for (const dir of [
    '/home/alice/data',
    '/home/alice/data/.cache',
    '/home/alice/binaries',
    '/var/lib/postgresql',
    '/mnt/pool/media',
    '/srv/media',
    '/var/log',
  ]) {
    const { blocked, warnings } = evaluateBindMounts([{ host_path: dir, container_path: '/data' }])
    assert.equal(blocked.length, 0, `${dir} should not be blocked`)
    assert.equal(warnings.length, 1, `${dir} should warn`)
  }
})

test('evaluateBindMounts accepts known Docker bind options in mode and blocks anything else', () => {
  const volume = (mode: string | undefined) => [
    { host_path: '/opt/nomad/storage/x', container_path: '/data', mode },
  ]
  for (const mode of ['ro', 'rw', 'z', 'Z', 'ro,z', 'rshared', undefined]) {
    const { blocked } = evaluateBindMounts(volume(mode))
    assert.equal(blocked.length, 0, `${mode} should be accepted`)
  }
  for (const mode of ['ro:/etc', 'rw,evil', '/etc', 'ro ', '']) {
    const { blocked } = evaluateBindMounts(volume(mode))
    assert.equal(blocked.length, 1, `"${mode}" should be blocked`)
  }
})

test('evaluateBindMounts allows paths under the storage root without warning', () => {
  const { blocked, warnings } = evaluateBindMounts([
    { host_path: '/opt/nomad/storage/myapp', container_path: '/data' },
  ])
  assert.equal(blocked.length, 0)
  assert.equal(warnings.length, 0)
})

test('evaluateBindMounts warns (but allows) paths outside the storage root', () => {
  const { blocked, warnings } = evaluateBindMounts([
    { host_path: '/home/user/data', container_path: '/data' },
  ])
  assert.equal(blocked.length, 0)
  assert.equal(warnings.length, 1)
})

test('evaluateBindMounts resolves .. before matching (no traversal escape)', () => {
  // Normalizes to /etc, which must still be blocked despite the dressing-up.
  const { blocked } = evaluateBindMounts([
    { host_path: '/srv/../etc/shadow', container_path: '/data' },
  ])
  assert.equal(blocked.length, 1)
})

test('evaluateBindMounts requires absolute container paths', () => {
  const { blocked } = evaluateBindMounts([
    { host_path: '/opt/nomad/storage/x', container_path: 'relative' },
  ])
  assert.equal(blocked.length, 1)
})

test('evaluateBindMounts hard-blocks a colon in the host path', () => {
  // Without this, Docker would re-split "/etc:foo" on the colon and mount /etc — bypassing the
  // system-directory block, which only matches the string as a whole path.
  const { blocked } = evaluateBindMounts([
    { host_path: '/etc:foo', container_path: '/data' },
  ])
  assert.equal(blocked.length, 1)
})

test('evaluateBindMounts hard-blocks a colon in the container path', () => {
  const { blocked } = evaluateBindMounts([
    { host_path: '/opt/nomad/storage/x', container_path: '/data:ro' },
  ])
  assert.equal(blocked.length, 1)
})

// ── Image references ─────────────────────────────────────────────────────────

test('evaluateImageReference warns on the latest tag', () => {
  const { blocked, warnings } = evaluateImageReference('nginx:latest')
  assert.equal(blocked.length, 0)
  assert.ok(warnings.some((w) => w.includes('moving tag')))
})

test('evaluateImageReference warns when no tag is given', () => {
  const { warnings } = evaluateImageReference('nginx')
  assert.ok(warnings.some((w) => w.includes('moving tag')))
})

test('evaluateImageReference is clean for a pinned image from a trusted registry', () => {
  const { blocked, warnings } = evaluateImageReference('ghcr.io/stirling-tools/s-pdf:0.30.1')
  assert.equal(blocked.length, 0)
  assert.equal(warnings.length, 0)
})

test('evaluateImageReference warns on an untrusted registry', () => {
  const { warnings } = evaluateImageReference('myregistry.example.com/app:1.0.0')
  assert.ok(warnings.some((w) => w.includes('trusted registries')))
})

test('evaluateImageReference blocks a malformed reference', () => {
  const { blocked } = evaluateImageReference('not a valid image!!')
  assert.equal(blocked.length, 1)
})

test('evaluateImageReference accepts a digest-pinned image without a moving-tag warning', () => {
  const { blocked, warnings } = evaluateImageReference(
    'ghcr.io/org/app@sha256:' + 'a'.repeat(64)
  )
  assert.equal(blocked.length, 0)
  assert.equal(warnings.length, 0)
})
