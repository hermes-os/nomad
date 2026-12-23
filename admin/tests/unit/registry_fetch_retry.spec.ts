import { test } from '@japa/runner'
import {
  ContainerRegistryService,
  MAX_RETRY_AFTER_MS,
  REGISTRY_FETCH_TIMEOUT_MS,
  retryDelayMs,
  type ParsedImageReference,
} from '../../app/services/container_registry_service.js'

const IMAGE: ParsedImageReference = {
  registry: 'ghcr.io',
  namespace: 'kiwix',
  repo: 'kiwix-serve',
  tag: '3.7.0',
  fullName: 'kiwix/kiwix-serve',
}

const NOW = Date.parse('2026-01-01T00:00:00Z')

test.group('retryDelayMs', () => {
  test('no header: exponential backoff from one second', ({ assert }) => {
    assert.equal(retryDelayMs(null, 0, NOW), 1000)
    assert.equal(retryDelayMs(null, 1, NOW), 2000)
    assert.equal(retryDelayMs(null, 2, NOW), 4000)
  })

  test('delay-seconds header is honoured', ({ assert }) => {
    assert.equal(retryDelayMs('5', 0, NOW), 5000)
  })

  test('a long Retry-After is capped so a request never sleeps an hour', ({ assert }) => {
    assert.equal(retryDelayMs('3600', 0, NOW), MAX_RETRY_AFTER_MS)
  })

  test('an HTTP-date header waits until that time, capped', ({ assert }) => {
    assert.equal(retryDelayMs(new Date(NOW + 10_000).toUTCString(), 0, NOW), 10_000)
    assert.equal(retryDelayMs(new Date(NOW + 600_000).toUTCString(), 0, NOW), MAX_RETRY_AFTER_MS)
    assert.equal(retryDelayMs(new Date(NOW - 10_000).toUTCString(), 0, NOW), 0)
  })

  test('garbage falls back to backoff instead of NaN (which retries at once)', ({ assert }) => {
    assert.equal(retryDelayMs('soon', 1, NOW), 2000)
    assert.equal(retryDelayMs('', 1, NOW), 2000)
  })

  test('numbers that Date.parse reads as a day in 2001 fall back to backoff', ({ assert }) => {
    for (const value of ['1.5', '-1', '0.5', 'retry 5']) {
      assert.equal(retryDelayMs(value, 1, NOW), 2000, value)
    }
  })

  test('the obsolete RFC 850 date form is still honoured', ({ assert }) => {
    assert.equal(retryDelayMs('Thursday, 01-Jan-26 00:00:10 GMT', 0, NOW), 10_000)
  })
})

test.group('ContainerRegistryService.fetchWithRetry', (group) => {
  const original = globalThis.fetch
  group.each.teardown(() => {
    globalThis.fetch = original
  })

  test('every registry request carries a timeout signal', async ({ assert }) => {
    const signals: Array<AbortSignal | null | undefined> = []
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      signals.push(init?.signal)
      return new Response(JSON.stringify({ token: 't', tags: ['1.0.0'] }), { status: 200 })
    }) as typeof fetch

    await new ContainerRegistryService().listTags(IMAGE)

    assert.isAbove(signals.length, 0)
    for (const signal of signals) assert.instanceOf(signal, AbortSignal)
    assert.isAtMost(REGISTRY_FETCH_TIMEOUT_MS, 30_000)
  })

  test('a caller-supplied signal is kept', async ({ assert }) => {
    const own = new AbortController().signal
    let seen: AbortSignal | null | undefined
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (String(input).includes('/tags/list')) seen = init?.signal
      return new Response(JSON.stringify({ token: 't', tags: ['1.0.0'] }), { status: 200 })
    }) as typeof fetch

    const service = new ContainerRegistryService()
    await (service as any).fetchWithRetry('https://ghcr.io/v2/kiwix/kiwix-serve/tags/list', {
      signal: own,
    })

    assert.strictEqual(seen, own)
  })

  test('a 429 with an HTTP-date Retry-After in the past retries once without hanging', async ({
    assert,
  }) => {
    let calls = 0
    globalThis.fetch = (async () => {
      calls++
      if (calls === 1) {
        return new Response('', {
          status: 429,
          headers: { 'retry-after': new Date(Date.now() - 60_000).toUTCString() },
        })
      }
      return new Response(JSON.stringify({ tags: ['1.0.0'] }), { status: 200 })
    }) as typeof fetch

    const response = await (new ContainerRegistryService() as any).fetchWithRetry(
      'https://ghcr.io/v2/kiwix/kiwix-serve/tags/list'
    )

    assert.equal(response.status, 200)
    assert.equal(calls, 2)
  })
})
