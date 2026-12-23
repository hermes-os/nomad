import { test } from '@japa/runner'
import { join, resolve } from 'node:path'
import { RunDownloadJob } from '#jobs/run_download_job'
import InstalledResource from '#models/installed_resource'
import { CollectionManifestService } from '#services/collection_manifest_service'
import { MapService } from '#services/map_service'

/**
 * downloadRemote looked for a download of the same file before it set up the base assets, which
 * can take minutes (the world basemap extract). A second link to the same file sent during that
 * wait passed, and two jobs then wrote one pmtiles/<file>.tmp. The file is now claimed for the
 * whole wait and the queue is checked again right before the job is dispatched.
 */

const FILENAME = 'us-texas_2025-01.pmtiles'
const FILEPATH = join(process.cwd(), 'storage', 'maps', 'pmtiles', FILENAME)
const LINK_A = `https://mirror-a.example.com/maps/${FILENAME}`
const LINK_B = `https://mirror-b.example.com/maps/${FILENAME}?X-Amz-Signature=abc`
const WORLD_KEY = '20251201.pmtiles'

function deferred() {
  let release!: () => void
  const promise = new Promise<void>((res) => {
    release = res
  })
  return { promise, resolve: release }
}

test.group('MapService queueing a file while the base assets are set up', (group) => {
  const originals = {
    getSpecWithFallback: CollectionManifestService.prototype.getSpecWithFallback,
    getActiveByUrl: RunDownloadJob.getActiveByUrl,
    getActiveByFilepath: RunDownloadJob.getActiveByFilepath,
    dispatch: RunDownloadJob.dispatch,
  }
  let dispatched: any[]

  group.each.setup(() => {
    dispatched = []
    RunDownloadJob.getActiveByUrl = async () => undefined
    // The queue holds whatever has been dispatched so far, as BullMQ would.
    RunDownloadJob.getActiveByFilepath = async (filepath: string) =>
      dispatched.find((job) => resolve(job.filepath) === resolve(filepath))
    RunDownloadJob.dispatch = (async (params: any) => {
      dispatched.push(params)
      return { job: { id: `job-${dispatched.length}` }, created: true, message: '' }
    }) as any
  })

  group.each.teardown(() => {
    CollectionManifestService.prototype.getSpecWithFallback = originals.getSpecWithFallback
    delete (InstalledResource as any).query
    RunDownloadJob.getActiveByUrl = originals.getActiveByUrl
    RunDownloadJob.getActiveByFilepath = originals.getActiveByFilepath
    RunDownloadJob.dispatch = originals.dispatch
  })

  /** A service whose base asset setup waits until `setup` resolves. */
  function waitingService(setup: Promise<void>) {
    const service = new MapService()
    service.ensureBaseAssets = async () => {
      await setup
      return true
    }
    return service
  }

  test('a second link to the same file sent during the wait is refused', async ({ assert }) => {
    const setup = deferred()

    const first = waitingService(setup.promise).downloadRemote(LINK_A)
    const second = waitingService(setup.promise).downloadRemote(LINK_B)
    setup.resolve()

    const [a, b] = await Promise.allSettled([first, second])
    assert.equal(a.status, 'fulfilled')
    assert.equal(b.status, 'rejected')
    assert.match(String((b as PromiseRejectedResult).reason), /already in progress/)
    assert.lengthOf(dispatched, 1)
    assert.equal(dispatched[0].url, LINK_A)
  })

  test('a job queued for the file during the wait is seen before dispatch', async ({ assert }) => {
    const setup = deferred()
    const pending = waitingService(setup.promise).downloadRemote(LINK_B)
    // Another path (a collection install) queues the same file while the base assets are set up.
    await new Promise((res) => setTimeout(res, 10))
    dispatched.push({ url: LINK_A, filepath: FILEPATH })
    setup.resolve()

    await assert.rejects(() => pending, `Download already in progress for ${FILENAME}`)
    assert.lengthOf(dispatched, 1)
  })

  test('a collection install skips the file a link download is waiting to queue', async ({
    assert,
  }) => {
    CollectionManifestService.prototype.getSpecWithFallback = (async () => ({
      spec_version: '1',
      collections: [
        {
          name: 'Texas',
          slug: 'us-texas',
          description: '',
          icon: '',
          language: 'en',
          resources: [
            { id: 'us-texas', version: '2025-01', title: 'Texas', description: '', url: LINK_A },
          ],
        },
      ],
    })) as any
    ;(InstalledResource as any).query = () => ({ where: async () => [] })
    const setup = deferred()

    const pending = waitingService(setup.promise).downloadRemote(LINK_B)
    await new Promise((res) => setTimeout(res, 10))
    assert.isNull(await new MapService().downloadCollection('us-texas'))
    setup.resolve()

    const result = await pending
    assert.equal(result.filename, FILENAME)
    assert.lengthOf(dispatched, 1)
    assert.equal(dispatched[0].url, LINK_B)
  })

  test('a link sent while a collection install checks the queue is refused', async ({ assert }) => {
    CollectionManifestService.prototype.getSpecWithFallback = (async () => ({
      spec_version: '1',
      collections: [
        {
          name: 'Texas',
          slug: 'us-texas',
          description: '',
          icon: '',
          language: 'en',
          resources: [
            { id: 'us-texas', version: '2025-01', title: 'Texas', description: '', url: LINK_A },
          ],
        },
      ],
    })) as any
    ;(InstalledResource as any).query = () => ({ where: async () => [] })
    // The collection's queue lookup answers late, with what the queue held when it was asked.
    const lookup = deferred()
    let lookups = 0
    RunDownloadJob.getActiveByFilepath = async (filepath: string) => {
      const found = dispatched.find((job) => resolve(job.filepath) === resolve(filepath))
      if (++lookups === 1) await lookup.promise
      return found
    }

    const install = new MapService().downloadCollection('us-texas')
    await new Promise((res) => setTimeout(res, 10))
    const link = waitingService(Promise.resolve()).downloadRemote(LINK_B)
    const linkResult = await Promise.race([
      link.then(
        () => 'queued',
        (err) => String(err)
      ),
      new Promise((res) => setTimeout(() => res('waiting'), 20)),
    ])
    lookup.resolve()

    assert.deepEqual(await install, [FILENAME])
    assert.match(String(linkResult), /already in progress/)
    assert.lengthOf(dispatched, 1)
    assert.equal(dispatched[0].url, LINK_A)
  })

  test('the file is free again once the download is queued or refused', async ({ assert }) => {
    const offline = new MapService()
    offline.ensureBaseAssets = async () => false
    await assert.rejects(() => offline.downloadRemote(LINK_A), /Base map assets are missing/)

    const result = await waitingService(Promise.resolve()).downloadRemote(LINK_A)
    assert.equal(result.filename, FILENAME)
    assert.lengthOf(dispatched, 1)
  })

  test('the world map checks the queue again after the base assets', async ({ assert }) => {
    const setup = deferred()
    const service = waitingService(setup.promise)
    service.getGlobalMapInfo = async () => ({
      url: `https://build.protomaps.com/${WORLD_KEY}`,
      date: '2025-12-01',
      size: 1,
      key: WORLD_KEY,
    })
    const pending = service.downloadGlobalMap()
    await new Promise((res) => setTimeout(res, 10))
    dispatched.push({
      url: `https://mirror-a.example.com/${WORLD_KEY}`,
      filepath: join(process.cwd(), 'storage', 'maps', 'pmtiles', WORLD_KEY),
    })
    setup.resolve()

    await assert.rejects(() => pending, `Download already in progress for ${WORLD_KEY}`)
    assert.lengthOf(dispatched, 1)
  })
})
