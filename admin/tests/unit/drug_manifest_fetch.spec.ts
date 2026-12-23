import { test } from '@japa/runner'
import {
  DownloadDrugDataJob,
  MANIFEST_RESPONSE_TIMEOUT_MS,
  MANIFEST_TOTAL_TIMEOUT_MS,
} from '#jobs/download_drug_data_job'

/**
 * The openFDA manifest fetch backs both the download job and the scheduled freshness
 * check. It used to be a bare fetch(), so a stalled connection parked the worker slot
 * for undici's 300 s default. A single 15 s deadline then also cut off a slow but
 * working body and told the user they were offline, so the wait for an answer and the
 * wait for the whole body now have separate budgets.
 */
const MANIFEST = JSON.stringify({
  results: {
    drug: {
      label: {
        export_date: '2026-01-01',
        total_records: 1,
        partitions: [
          { file: 'https://download.open.fda.gov/drug/label/drug-label-0001-of-0001.json.zip' },
        ],
      },
    },
  },
})

/** A body that arrives in `chunks` pieces, `gapMs` apart, and errors like undici's on abort. */
function slowBody(signal: AbortSignal, text: string, chunks: number, gapMs: number) {
  const encoder = new TextEncoder()
  const size = Math.ceil(text.length / chunks)
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let offset = 0
      const timer = setInterval(() => {
        controller.enqueue(encoder.encode(text.slice(offset, offset + size)))
        offset += size
        if (offset >= text.length) {
          clearInterval(timer)
          controller.close()
        }
      }, gapMs)
      signal.addEventListener('abort', () => {
        clearInterval(timer)
        controller.error(signal.reason)
      })
    },
  })
}

test.group('DownloadDrugDataJob.fetchManifest', (group) => {
  const original = globalThis.fetch
  group.each.teardown(() => {
    globalThis.fetch = original
  })

  test('the request carries an abort signal and the budgets are sane', async ({ assert }) => {
    let signal: AbortSignal | null | undefined
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      signal = init?.signal
      return new Response(MANIFEST, { status: 200 })
    }) as typeof fetch

    const manifest = await DownloadDrugDataJob.fetchManifest()

    assert.equal(manifest.export_date, '2026-01-01')
    assert.instanceOf(signal, AbortSignal)
    assert.isAtMost(MANIFEST_RESPONSE_TIMEOUT_MS, 30_000)
    assert.isAtLeast(MANIFEST_TOTAL_TIMEOUT_MS, 60_000)
  })

  test('no answer within the response budget reads as offline', async ({ assert }) => {
    globalThis.fetch = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))
      })) as typeof fetch

    await assert.rejects(() => DownloadDrugDataJob.fetchManifest(20, 1_000), /No internet/)
  })

  test('a body that keeps arriving is not cut off by the response budget', async ({ assert }) => {
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) =>
      new Response(slowBody(init!.signal!, MANIFEST, 5, 25), { status: 200 })) as typeof fetch

    // The body takes about 125 ms, far past the 20 ms response budget.
    const manifest = await DownloadDrugDataJob.fetchManifest(20, 2_000)

    assert.equal(manifest.export_date, '2026-01-01')
    assert.lengthOf(manifest.partitions, 1)
  })

  test('a body that stalls past the total budget is a slow link, not offline', async ({
    assert,
  }) => {
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) =>
      new Response(slowBody(init!.signal!, MANIFEST, 1_000, 60_000), {
        status: 200,
      })) as typeof fetch

    try {
      await DownloadDrugDataJob.fetchManifest(20, 100)
      assert.fail('expected the fetch to time out')
    } catch (error) {
      assert.match((error as Error).message, /too slow/)
      assert.notMatch((error as Error).message, /No internet/)
    }
  })
})
