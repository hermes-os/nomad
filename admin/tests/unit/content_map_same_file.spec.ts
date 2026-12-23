import { test } from '@japa/runner'
import { join, resolve } from 'node:path'
import { RunDownloadJob } from '#jobs/run_download_job'
import InstalledResource from '#models/installed_resource'
import { CollectionManifestService } from '#services/collection_manifest_service'
import { MapService } from '#services/map_service'

/**
 * Download jobs are keyed by URL. A curated map file already downloading from another link (a
 * pasted LAN mirror or presigned link, which downloadRemote accepts) passed the URL check, and a
 * second job then wrote the same pmtiles/<file>.tmp. Installing a collection and downloading the
 * world map now also look for an active job on the file itself, as downloadRemote does.
 */

const SLUG = 'us-texas'
const FILENAME = 'us-texas_2025-01.pmtiles'
const MANIFEST_URL = `https://github.com/hermes-os/nomad-maps/releases/download/v1/${FILENAME}`
const WORLD_KEY = '20251201.pmtiles'
const PMTILES_DIR = join(process.cwd(), 'storage', 'maps', 'pmtiles')

test.group('MapService downloads of a file another link is already fetching', (group) => {
  const originals = {
    getSpecWithFallback: CollectionManifestService.prototype.getSpecWithFallback,
    getActiveByUrl: RunDownloadJob.getActiveByUrl,
    getActiveByFilepath: RunDownloadJob.getActiveByFilepath,
    getByUrl: RunDownloadJob.getByUrl,
    dispatch: RunDownloadJob.dispatch,
  }
  let dispatched: any[]
  // The files an active job (started from another link) is writing.
  let busyFiles: string[]

  group.each.setup(() => {
    dispatched = []
    busyFiles = []
    CollectionManifestService.prototype.getSpecWithFallback = (async () => ({
      spec_version: '1',
      collections: [
        {
          name: 'Texas',
          slug: SLUG,
          description: '',
          icon: '',
          language: 'en',
          resources: [
            {
              id: 'us-texas',
              version: '2025-01',
              title: 'Texas',
              description: '',
              url: MANIFEST_URL,
              size_mb: 1,
            },
          ],
        },
      ],
    })) as any
    ;(InstalledResource as any).query = () => ({ where: async () => [] })
    RunDownloadJob.getActiveByUrl = async () => undefined
    RunDownloadJob.getByUrl = async () => undefined
    RunDownloadJob.getActiveByFilepath = async (filepath: string) =>
      busyFiles.some((file) => resolve(file) === resolve(filepath))
        ? ({ id: 'mirror-job', data: { filepath } } as any)
        : undefined
    RunDownloadJob.dispatch = (async (params: any) => {
      dispatched.push(params)
      return { job: { id: 'new-job' }, created: true, message: '' }
    }) as any
  })

  group.each.teardown(() => {
    CollectionManifestService.prototype.getSpecWithFallback = originals.getSpecWithFallback
    delete (InstalledResource as any).query
    RunDownloadJob.getActiveByUrl = originals.getActiveByUrl
    RunDownloadJob.getActiveByFilepath = originals.getActiveByFilepath
    RunDownloadJob.getByUrl = originals.getByUrl
    RunDownloadJob.dispatch = originals.dispatch
  })

  test('a collection skips a file that is already downloading from another link', async ({
    assert,
  }) => {
    busyFiles = [join(PMTILES_DIR, FILENAME)]

    assert.isNull(await new MapService().downloadCollection(SLUG))
    assert.lengthOf(dispatched, 0)
  })

  test('a collection still dispatches a file nobody is downloading', async ({ assert }) => {
    assert.deepEqual(await new MapService().downloadCollection(SLUG), [FILENAME])
    assert.lengthOf(dispatched, 1)
    assert.equal(dispatched[0].url, MANIFEST_URL)
    assert.equal(resolve(dispatched[0].filepath), join(PMTILES_DIR, FILENAME))
  })

  test('the world map refuses a build file already downloading from another link', async ({
    assert,
  }) => {
    busyFiles = [join(PMTILES_DIR, WORLD_KEY)]
    const service = new MapService()
    service.getGlobalMapInfo = async () => ({
      url: `https://build.protomaps.com/${WORLD_KEY}`,
      date: '2025-12-01',
      size: 1,
      key: WORLD_KEY,
    })
    const baseAssetChecks = { calls: 0 }
    service.ensureBaseAssets = async () => {
      baseAssetChecks.calls++
      return true
    }

    await assert.rejects(
      () => service.downloadGlobalMap(),
      `Download already in progress for ${WORLD_KEY}`
    )
    assert.lengthOf(dispatched, 0)
    assert.equal(baseAssetChecks.calls, 0)
  })

  test('the world map downloads again after an earlier download failed for good', async ({
    assert,
  }) => {
    // Download jobs are kept when they fail. The real active-job lookup clears this one.
    RunDownloadJob.getActiveByUrl = originals.getActiveByUrl
    const removed: string[] = []
    RunDownloadJob.getByUrl = async () =>
      ({
        id: 'failed-job',
        getState: async () => 'failed',
        remove: async () => {
          removed.push('failed-job')
        },
      }) as any
    const service = new MapService()
    service.getGlobalMapInfo = async () => ({
      url: `https://build.protomaps.com/${WORLD_KEY}`,
      date: '2025-12-01',
      size: 1,
      key: WORLD_KEY,
    })
    service.ensureBaseAssets = async () => true

    const result = await service.downloadGlobalMap()

    assert.equal(result.filename, WORLD_KEY)
    assert.deepEqual(removed, ['failed-job'])
    assert.lengthOf(dispatched, 1)
    assert.equal(resolve(dispatched[0].filepath), join(PMTILES_DIR, WORLD_KEY))
  })
})
