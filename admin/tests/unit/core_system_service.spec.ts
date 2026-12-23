import { test } from '@japa/runner'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import axios from 'axios'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import KVStore from '#models/kv_store'
import { DockerService } from '#services/docker_service'
import { SystemService } from '#services/system_service'

const DEFAULT_TEST_URL = 'https://1.1.1.1/cdn-cgi/trace'

type Statics = { appVersion: string | null; appVersionErrorLogged: boolean }
const statics = SystemService as unknown as Statics

/** Run `fn` with KVStore.getValue answering from `values` (null for any other key). */
async function withSettings<T>(values: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
  const original = KVStore.getValue
  KVStore.getValue = (async (key: string) => values[key] ?? null) as typeof KVStore.getValue
  try {
    return await fn()
  } finally {
    KVStore.getValue = original
  }
}

/** Run `fn` with axios.get answered by `handler`; returns what `fn` returned and the URLs asked. */
async function withHttp<T>(handler: (url: string) => Promise<unknown>, fn: () => Promise<T>) {
  const original = axios.get
  const requested: string[] = []
  axios.get = (async (url: string) => {
    requested.push(url)
    return handler(url)
  }) as typeof axios.get
  try {
    return { result: await fn(), requested }
  } finally {
    axios.get = original
  }
}

const system = () => new SystemService(new DockerService())

test.group('SystemService.getInternetStatus stored test URL', (group) => {
  let previousEnvUrl: string | undefined

  // The env var wins over the stored value; clear it so the stored one is what gets used.
  group.each.setup(() => {
    previousEnvUrl = env.get('INTERNET_STATUS_TEST_URL')
    env.set('INTERNET_STATUS_TEST_URL', '')
  })
  group.each.teardown(() => {
    env.set('INTERNET_STATUS_TEST_URL', previousEnvUrl ?? '')
  })

  const probeWith = (stored: string) =>
    withSettings({ 'system.internetStatusTestUrl': stored }, () =>
      withHttp(
        async () => ({ status: 200 }),
        () => system().getInternetStatus()
      )
    )

  test('ignores a stored loopback, link-local or non-http URL saved before the rule', async ({
    assert,
  }) => {
    for (const stored of [
      'http://127.0.0.1:8080/',
      'http://localhost/',
      'http://[::1]/',
      'http://0.0.0.0/',
      'http://169.254.169.254/latest/meta-data/',
      'file:///etc/passwd',
    ]) {
      const { result, requested } = await probeWith(stored)
      assert.isTrue(result, stored)
      assert.notInclude(requested, stored)
      assert.include(requested, DEFAULT_TEST_URL, stored)
    }
  })

  test('uses a stored LAN or public URL as saved', async ({ assert }) => {
    for (const stored of [
      'http://192.168.1.10/',
      'http://10.0.0.5:8080/health',
      'http://nas.local/',
      'https://example.com/ping',
    ]) {
      const { requested } = await probeWith(stored)
      assert.deepEqual(requested, [stored])
    }
  })
})

test.group('SystemService.checkLatestVersion failure', (group) => {
  let previousVersion: string | null

  group.each.setup(() => {
    previousVersion = statics.appVersion
    statics.appVersion = '1.36.0'
  })
  group.each.teardown(() => {
    statics.appVersion = previousVersion
  })

  test('still reports the running version when the release feed cannot be reached', async ({
    assert,
  }) => {
    const { result } = await withSettings({}, () =>
      withHttp(
        async () => {
          throw new Error('getaddrinfo EAI_AGAIN api.github.com')
        },
        () => system().checkLatestVersion(true)
      )
    )
    assert.isFalse(result.success)
    assert.equal(result.currentVersion, '1.36.0')
    assert.equal(result.latestVersion, '')
  })

  test('still reports the running version when the cached result cannot be read', async ({
    assert,
  }) => {
    const original = KVStore.getValue
    KVStore.getValue = (async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:3306')
    }) as typeof KVStore.getValue
    try {
      const result = await system().checkLatestVersion()
      assert.isFalse(result.success)
      assert.equal(result.currentVersion, '1.36.0')
    } finally {
      KVStore.getValue = original
    }
  })
})

test.group('SystemService.getAppVersion without version.json', () => {
  test('reports the problem once and keeps answering 0.0.0', ({ assert }) => {
    const dir = mkdtempSync(join(tmpdir(), 'nomad-no-version-'))
    const cwd = process.cwd()
    const nodeEnv = process.env.NODE_ENV
    const previous = {
      appVersion: statics.appVersion,
      appVersionErrorLogged: statics.appVersionErrorLogged,
    }
    const originalError = logger.error
    let errors = 0
    logger.error = (() => {
      errors++
    }) as typeof logger.error
    try {
      process.chdir(dir)
      process.env.NODE_ENV = 'production'
      statics.appVersion = null
      statics.appVersionErrorLogged = false

      const versions = [1, 2, 3].map(() => SystemService.getAppVersion())

      assert.deepEqual(versions, ['0.0.0', '0.0.0', '0.0.0'])
      assert.equal(errors, 1)
    } finally {
      logger.error = originalError
      process.chdir(cwd)
      if (nodeEnv === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = nodeEnv
      Object.assign(statics, previous)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
