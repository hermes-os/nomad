import { test } from '@japa/runner'
import env from '#start/env'
import queueConfig, { redisConnectionOptions } from '#config/queue'
import { transmitRedisOptions } from '#config/transmit'

// Redis gets a password (#102): the installer generates it, compose passes it to Redis and to the
// admin as REDIS_PASSWORD, and every Redis client the admin makes uses it. Hosts whose compose.yml
// has none, and the local test setup, leave it empty, which must mean no password at all.

test.group('Redis password', (group) => {
  const saved = env.get('REDIS_PASSWORD')
  group.each.teardown(() => {
    env.set('REDIS_PASSWORD', saved ?? '')
  })

  test('the connection options carry REDIS_PASSWORD when it is set', ({ assert }) => {
    env.set('REDIS_PASSWORD', 's3cret-value')
    const options = redisConnectionOptions()
    assert.equal(options.password, 's3cret-value')
    assert.equal(options.host, env.get('REDIS_HOST'))
    assert.equal(options.port, env.get('REDIS_PORT'))
  })

  test('an empty or unset REDIS_PASSWORD sends no password', ({ assert }) => {
    env.set('REDIS_PASSWORD', '')
    assert.notProperty(redisConnectionOptions(), 'password')
  })

  test('the shared queue connection is built from those options', ({ assert }) => {
    // .env.example leaves REDIS_PASSWORD empty, so the client was made without one.
    const options = (queueConfig.connection as any).options
    assert.isNull(options.password) // ioredis default: no AUTH is sent
    assert.equal(options.host, env.get('REDIS_HOST'))
    assert.isNull(options.maxRetriesPerRequest)
  })

  test('a fresh import of the queue config uses a password set in the env', async ({ assert }) => {
    env.set('REDIS_PASSWORD', 'fresh-import-secret')
    // A query string gives a module instance of its own; its client connects lazily, so nothing
    // dials Redis here.
    const specifier = '../../config/queue.js?password-check'
    const fresh = await import(specifier)
    assert.equal((fresh.default.connection as any).options.password, 'fresh-import-secret')
  })

  // The Transmit subscriber is the client that exits the admin on a NOAUTH answer, and in the test
  // environment its transport is null, so its options are checked directly.
  test('the Transmit transport options carry REDIS_PASSWORD when it is set', ({ assert }) => {
    env.set('REDIS_PASSWORD', 'transmit-secret')
    const options = transmitRedisOptions()
    assert.equal(options.password, 'transmit-secret')
    assert.equal(options.host, env.get('REDIS_HOST'))
    assert.equal(options.keyPrefix, 'transmit:')
  })

  test('the Transmit transport options send no password when it is empty', ({ assert }) => {
    env.set('REDIS_PASSWORD', '')
    const options = transmitRedisOptions()
    assert.notProperty(options, 'password')
    assert.equal(options.keyPrefix, 'transmit:')
  })
})
