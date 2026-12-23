import { test } from '@japa/runner'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import logger from '@adonisjs/core/services/logger'
import type { HttpContext } from '@adonisjs/core/http'
import MapsController from '#controllers/maps_controller'
import { RunDownloadJob } from '#jobs/run_download_job'
import { MapService } from '#services/map_service'

/**
 * The container builds a MapService per request, so guards kept on the instance guarded nothing:
 * two map pages opened at once each started a pmtiles extract into the same file, and an offline
 * box retried the base asset download on every page view. The guards now hold for the process,
 * per storage directory, so these tests use a fresh directory and two services each time.
 */

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

type Internals = {
  baseDirPath: string
  _setupWorldBasemap: () => Promise<void>
  fetchBaseAssets: () => Promise<boolean>
}

test.group('MapService setup guards shared across instances', (group) => {
  let dir: string
  const originalWarn = logger.warn
  const originalNow = Date.now
  let now: number

  group.each.setup(async () => {
    dir = await mkdtemp(join(tmpdir(), 'nomad-maps-shared-'))
    logger.warn = (() => {}) as typeof logger.warn
    now = originalNow()
    Date.now = () => now
  })

  group.each.teardown(async () => {
    logger.warn = originalWarn
    Date.now = originalNow
    await rm(dir, { recursive: true, force: true })
  })

  async function writeBaseAssets() {
    await writeFile(join(dir, 'nomad-base-styles.json'), '{"version":8,"layers":[]}')
    await mkdir(join(dir, 'basemaps-assets'))
  }

  /** What an extract leaves behind: a non-empty pmtiles/world.pmtiles. */
  async function writeWorldBasemap() {
    await mkdir(join(dir, 'pmtiles'), { recursive: true })
    await writeFile(join(dir, 'pmtiles', 'world.pmtiles'), 'x'.repeat(16))
  }

  async function styleSources(s: MapService) {
    const style = await s.generateStylesJSON('nomad.local')
    return Object.keys(style.sources)
  }

  /** A service over the test directory. Each extract or download it starts is counted. */
  function service(counts: { extracts: number; downloads: number }, extract: () => Promise<void>) {
    const s = new MapService()
    const internals = s as unknown as Internals
    internals.baseDirPath = dir
    internals._setupWorldBasemap = async () => {
      counts.extracts++
      return extract()
    }
    s.downloadBaseAssets = async () => {
      counts.downloads++
      throw new Error('getaddrinfo ENOTFOUND github.com')
    }
    return s
  }

  test('two services opened at once start one world basemap extract', async ({ assert }) => {
    await writeBaseAssets()
    const counts = { extracts: 0, downloads: 0 }
    const extract = deferred()
    const written = deferred()
    // Like pmtiles extract, the file is on disk, still growing, before the extract ends.
    const writeThenWait = async () => {
      await writeWorldBasemap()
      written.resolve()
      await extract.promise
    }
    const a = service(counts, writeThenWait)
    const b = service(counts, writeThenWait)

    const both = Promise.all([a.ensureBaseAssets(), b.ensureBaseAssets()])
    await written.promise
    assert.isFalse(await b.checkWorldBasemapExists(), 'a file being extracted does not count')
    assert.notInclude(await styleSources(b), 'world', 'the style leaves it out meanwhile')
    extract.resolve()

    assert.deepEqual(await both, [true, true])
    assert.equal(counts.extracts, 1)
    assert.isTrue(await b.checkWorldBasemapExists())
    assert.include(await styleSources(b), 'world')
  })

  test('a world basemap already on disk is not hidden by a page view', async ({ assert }) => {
    await writeBaseAssets()
    await writeWorldBasemap()
    const counts = { extracts: 0, downloads: 0 }
    // Stands in for the real setup, which checks the disk itself after a few awaits.
    const slowCheck = deferred()
    const a = service(counts, () => slowCheck.promise)
    const b = service(counts, async () => {})

    const pageView = a.ensureBaseAssets()
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.isTrue(await b.checkWorldBasemapExists(), 'another request still sees the file')
    assert.include(await styleSources(b), 'world')
    slowCheck.resolve()

    assert.isTrue(await pageView)
    assert.equal(counts.extracts, 0, 'no extract starts for a file that is there')
  })

  test('a failed base asset download is not retried by the next request for a minute', async ({
    assert,
  }) => {
    const counts = { extracts: 0, downloads: 0 }

    assert.isFalse(await service(counts, async () => {}).ensureBaseAssets())
    assert.isFalse(await service(counts, async () => {}).ensureBaseAssets())
    assert.equal(counts.downloads, 1)

    now += 60_000
    assert.isFalse(await service(counts, async () => {}).ensureBaseAssets())
    assert.equal(counts.downloads, 2)
  })

  test('the explicit base map action retries a download that just failed', async ({ assert }) => {
    const counts = { extracts: 0, downloads: 0 }

    assert.isFalse(await service(counts, async () => {}).ensureBaseAssets())
    assert.isFalse(await service(counts, async () => {}).provisionWorldBasemap())
    assert.equal(counts.downloads, 2)
  })

  test('starting a map download tries a base asset download that just failed', async ({
    assert,
  }) => {
    const originals = {
      getActiveByUrl: RunDownloadJob.getActiveByUrl,
      getActiveByFilepath: RunDownloadJob.getActiveByFilepath,
    }
    RunDownloadJob.getActiveByUrl = async () => undefined
    RunDownloadJob.getActiveByFilepath = async () => undefined
    try {
      const counts = { extracts: 0, downloads: 0 }
      // A page view while offline records the failure.
      assert.isFalse(await service(counts, async () => {}).ensureBaseAssets())

      // The network is back and the user pastes a link, or downloads the world map.
      await assert.rejects(
        () => service(counts, async () => {}).downloadRemote('https://example.com/a.pmtiles'),
        /Base map assets are missing/
      )
      assert.equal(counts.downloads, 2)

      const world = service(counts, async () => {})
      world.getGlobalMapInfo = async () => ({
        url: 'https://build.protomaps.com/20251201.pmtiles',
        date: '2025-12-01',
        size: 1,
        key: '20251201.pmtiles',
      })
      await assert.rejects(() => world.downloadGlobalMap(), /Base map assets are missing/)
      assert.equal(counts.downloads, 3)
    } finally {
      RunDownloadJob.getActiveByUrl = originals.getActiveByUrl
      RunDownloadJob.getActiveByFilepath = originals.getActiveByFilepath
    }
  })

  test('a failed world basemap extract waits a minute, unless asked for', async ({ assert }) => {
    await writeBaseAssets()
    const counts = { extracts: 0, downloads: 0 }
    const failing = async () => {
      throw new Error('pmtiles extract for world basemap failed')
    }

    assert.isTrue(await service(counts, failing).ensureBaseAssets())
    assert.isTrue(await service(counts, failing).ensureBaseAssets())
    assert.equal(counts.extracts, 1)

    await assert.rejects(() => service(counts, failing).provisionWorldBasemap(), /pmtiles extract/)
    assert.equal(counts.extracts, 2)

    now += 60_000
    assert.isTrue(await service(counts, failing).ensureBaseAssets())
    assert.equal(counts.extracts, 3)
  })

  test('two services share one base asset download', async ({ assert }) => {
    let fetches = 0
    const download = deferred<boolean>()
    const make = () => {
      const s = new MapService()
      const internals = s as unknown as Internals
      internals.baseDirPath = dir
      internals.fetchBaseAssets = async () => {
        fetches++
        return download.promise
      }
      return s
    }

    const both = Promise.all([make().downloadBaseAssets(), make().downloadBaseAssets()])
    download.resolve(true)

    assert.deepEqual(await both, [true, true])
    assert.equal(fetches, 1)
  })
})

test.group('MapsController.styles without base assets', () => {
  test('answers 503 with its message and a retry hint, not 500', async ({ assert }) => {
    const service = new MapService()
    service.ensureBaseAssets = async () => false
    const sent: { status?: number; body?: any; headers: Record<string, string> } = { headers: {} }
    const response = {
      header(name: string, value: string) {
        sent.headers[name] = value
        return this
      },
      status(code: number) {
        sent.status = code
        return this
      },
      send(body: unknown) {
        sent.body = body
      },
      json(body: unknown) {
        sent.status ??= 200
        sent.body = body
      },
    }
    const ctx = { request: {}, response } as unknown as HttpContext

    await new MapsController(service).styles(ctx)

    assert.equal(sent.status, 503)
    assert.equal(sent.headers['Retry-After'], '60')
    assert.match(sent.body.message, /Base map assets are missing and could not be downloaded/)
  })
})
