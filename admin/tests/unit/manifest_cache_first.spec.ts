import { test } from '@japa/runner'
import axios from 'axios'
import { DateTime } from 'luxon'
import CollectionManifest from '#models/collection_manifest'
import {
  CollectionManifestService,
  MANIFEST_CACHE_TTL_MS,
  MANIFEST_REFRESH_BACKOFF_MS,
  isInRefreshBackoff,
  isManifestFresh,
} from '#services/collection_manifest_service'

/**
 * getSpecWithFallback used to fetch GitHub on every call and only then read the cache,
 * so every settings page was a network round trip and, behind a captive portal, a 15 s
 * stall. It now serves a fresh cache without touching the network, and after a failed
 * refresh it serves the cache for a back-off window instead of retrying on every read.
 */
const NOW = DateTime.fromISO('2026-06-01T12:00:00Z')

test.group('isManifestFresh', () => {
  test('a manifest fetched inside the TTL is fresh', ({ assert }) => {
    assert.isTrue(isManifestFresh(NOW.minus({ minutes: 59 }), NOW))
    assert.isTrue(isManifestFresh(NOW, NOW))
  })

  test('a manifest fetched at or past the TTL is stale', ({ assert }) => {
    assert.isFalse(isManifestFresh(NOW.minus({ milliseconds: MANIFEST_CACHE_TTL_MS }), NOW))
    assert.isFalse(isManifestFresh(NOW.minus({ days: 1 }), NOW))
  })

  test('no or invalid timestamp is never fresh', ({ assert }) => {
    assert.isFalse(isManifestFresh(null, NOW))
    assert.isFalse(isManifestFresh(undefined, NOW))
    assert.isFalse(isManifestFresh(DateTime.invalid('test'), NOW))
  })

  test('a fetched_at in the future is stale, not fresh until the clock catches up', ({
    assert,
  }) => {
    assert.isFalse(isManifestFresh(NOW.plus({ minutes: 5 }), NOW))
    assert.isFalse(isManifestFresh(NOW.plus({ days: 30 }), NOW))
  })
})

test.group('isInRefreshBackoff', () => {
  const now = NOW.toMillis()

  test('a refresh that failed inside the back-off window is not retried yet', ({ assert }) => {
    assert.isTrue(isInRefreshBackoff(now, now))
    assert.isTrue(isInRefreshBackoff(now - 60_000, now))
  })

  test('at or past the window, or with no failure on record, it is retried', ({ assert }) => {
    assert.isFalse(isInRefreshBackoff(now - MANIFEST_REFRESH_BACKOFF_MS, now))
    assert.isFalse(isInRefreshBackoff(undefined, now))
  })

  test('a failure time in the future (the clock stepped back) does not block a retry', ({
    assert,
  }) => {
    assert.isFalse(isInRefreshBackoff(now + 60_000, now))
  })
})

test.group('CollectionManifestService.getSpecWithFallback', (group) => {
  const originalGet = axios.get
  group.each.setup(() => {
    CollectionManifestService.resetRefreshBackoff()
  })
  group.each.teardown(() => {
    delete (CollectionManifest as any).find
    axios.get = originalGet
    CollectionManifestService.resetRefreshBackoff()
  })

  function stubCached(fetchedAt: DateTime) {
    ;(CollectionManifest as any).find = async () => ({
      type: 'creator_packs',
      spec_version: '1',
      spec_data: { spec_version: '1', packs: [] },
      fetched_at: fetchedAt,
    })
  }

  test('serves a fresh cache without a network fetch', async ({ assert }) => {
    stubCached(DateTime.now().minus({ minutes: 5 }))
    const service = new CollectionManifestService()
    let fetched = 0
    service.fetchAndCacheSpec = async () => {
      fetched++
      return true
    }

    const spec = await service.getSpecWithFallback<{ packs: unknown[] }>('creator_packs')

    assert.equal(fetched, 0)
    assert.deepEqual(spec, { spec_version: '1', packs: [] })
  })

  test('refreshes a stale cache and still falls back to it when the fetch fails', async ({
    assert,
  }) => {
    stubCached(DateTime.now().minus({ hours: 3 }))
    const service = new CollectionManifestService()
    let fetched = 0
    service.fetchAndCacheSpec = async () => {
      fetched++
      return false
    }

    const spec = await service.getSpecWithFallback<{ packs: unknown[] }>('creator_packs')

    assert.equal(fetched, 1)
    assert.deepEqual(spec, { spec_version: '1', packs: [] })
  })

  test('after a failed refresh the stale cache is served without retrying', async ({ assert }) => {
    stubCached(DateTime.now().minus({ hours: 3 }))
    let requests = 0
    axios.get = (async () => {
      requests++
      throw new Error('getaddrinfo ENOTFOUND raw.githubusercontent.com')
    }) as typeof axios.get
    const service = new CollectionManifestService()

    const first = await service.getSpecWithFallback('creator_packs')
    const second = await service.getSpecWithFallback('creator_packs')

    assert.equal(requests, 1)
    assert.deepEqual(first, { spec_version: '1', packs: [] })
    assert.deepEqual(second, first)
  })

  test('fetches when nothing is cached', async ({ assert }) => {
    ;(CollectionManifest as any).find = async () => null
    const service = new CollectionManifestService()
    let fetched = 0
    service.fetchAndCacheSpec = async () => {
      fetched++
      return false
    }

    const spec = await service.getSpecWithFallback('creator_packs')

    assert.equal(fetched, 1)
    assert.isNull(spec)
  })
})
