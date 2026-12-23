import { test } from '@japa/runner'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import KVStore from '#models/kv_store'
import { SystemUpdateService, isValidImageTag } from '#services/system_update_service'

/**
 * The service addresses the sidecar's shared volume through private static paths.
 * Point them at a temp directory for the duration of a test so the request file
 * can be observed without /app/update-shared existing.
 */
function useSharedDir(dir: string) {
  const statics = SystemUpdateService as unknown as Record<string, string>
  const previous = {
    SHARED_DIR: statics.SHARED_DIR,
    REQUEST_FILE: statics.REQUEST_FILE,
    STATUS_FILE: statics.STATUS_FILE,
    LOG_FILE: statics.LOG_FILE,
  }
  statics.SHARED_DIR = dir
  statics.REQUEST_FILE = join(dir, 'update-request')
  statics.STATUS_FILE = join(dir, 'update-status')
  statics.LOG_FILE = join(dir, 'update-log')
  return () => Object.assign(statics, previous)
}

function stubLatestVersion(value: string | null) {
  const original = KVStore.getValue
  KVStore.getValue = (async () => value) as unknown as typeof KVStore.getValue
  return () => {
    KVStore.getValue = original
  }
}

async function requestWith(options: {
  targetTag?: string
  latestVersion?: string | null
}): Promise<{ result: { success: boolean; message: string }; request: string | null }> {
  const dir = mkdtempSync(join(tmpdir(), 'nomad-update-shared-'))
  const restoreDir = useSharedDir(dir)
  const restoreKv = stubLatestVersion(options.latestVersion ?? null)
  try {
    const result = await new SystemUpdateService().requestUpdate(
      options.targetTag ? { targetTag: options.targetTag } : undefined
    )
    const requestPath = join(dir, 'update-request')
    const request = existsSync(requestPath) ? readFileSync(requestPath, 'utf-8') : null
    return { result, request }
  } finally {
    restoreKv()
    restoreDir()
    rmSync(dir, { recursive: true, force: true })
  }
}

test.group('SystemUpdateService image tag validation', () => {
  test('accepts latest and release tags, with or without a prerelease suffix', ({ assert }) => {
    for (const tag of ['latest', 'v1.36.0', '1.36.0', 'v1.36.0-rc.1', 'v1.36.0-beta.1']) {
      assert.isTrue(isValidImageTag(tag), tag)
    }
  })

  test('rejects anything that could reach the sidecar sed as more than a tag', ({ assert }) => {
    for (const tag of [
      'v1.36.0|x',
      'v1.36.0&y',
      'v1.36.0\nevil',
      'latest;rm -rf /',
      'v1.36',
      'v1.36.0 ',
      '../x',
      '',
    ]) {
      assert.isFalse(isValidImageTag(tag), JSON.stringify(tag))
    }
  })

  test('refuses an explicit malformed tag without writing a request', async ({ assert }) => {
    const { result, request } = await requestWith({ targetTag: 'v1.36.2|evil' })

    assert.isFalse(result.success)
    assert.match(result.message, /not a valid release tag/)
    assert.isNull(request)
  })

  test('refuses a cached latest version that is not a release tag', async ({ assert }) => {
    const { result, request } = await requestWith({ latestVersion: '1.36.2|evil' })

    assert.isFalse(result.success)
    assert.isNull(request)
  })

  test('writes the request for a cached release version', async ({ assert }) => {
    const { result, request } = await requestWith({ latestVersion: '1.36.2' })

    assert.isTrue(result.success, result.message)
    assert.isNotNull(request)
    assert.equal(JSON.parse(request!).target_tag, 'v1.36.2')
  })

  test('falls back to latest when no version is cached', async ({ assert }) => {
    const { result, request } = await requestWith({ latestVersion: null })

    assert.isTrue(result.success, result.message)
    assert.equal(JSON.parse(request!).target_tag, 'latest')
  })

  test('accepts an explicit prerelease tag from the early-access path', async ({ assert }) => {
    const { result, request } = await requestWith({ targetTag: 'v1.36.0-rc.1' })

    assert.isTrue(result.success, result.message)
    assert.equal(JSON.parse(request!).target_tag, 'v1.36.0-rc.1')
  })
})

test.group('SystemUpdateService status', () => {
  test('reports the pruning stage the updater writes after recreating containers', ({ assert }) => {
    // Typed as what getUpdateStatus returns, so this compiles only while that type knows every
    // stage the update page does (it is the shared SystemUpdateStatus).
    const pruning: ReturnType<SystemUpdateService['getUpdateStatus']> = {
      stage: 'pruning',
      progress: 97,
      message: 'Reclaiming disk from old images...',
      timestamp: '2026-12-23T00:00:00.000Z',
    }
    const dir = mkdtempSync(join(tmpdir(), 'nomad-update-shared-'))
    const restoreDir = useSharedDir(dir)
    try {
      writeFileSync(join(dir, 'update-status'), JSON.stringify(pruning))
      assert.deepEqual(new SystemUpdateService().getUpdateStatus(), pruning)
    } finally {
      restoreDir()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
