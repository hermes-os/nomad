import { test } from '@japa/runner'
import axios from 'axios'
import InstalledResource from '#models/installed_resource'
import { RunDownloadJob } from '#jobs/run_download_job'
import { DockerService } from '#services/docker_service'
import { ZimService, remoteZimDownload, zimFilenameFromUrl } from '#services/zim_service'
import { CollectionManifestService } from '#services/collection_manifest_service'
import { KiwixCatalogService } from '#services/kiwix_catalog_service'
import { KiwixLibraryService } from '#services/kiwix_library_service'
import { filenameFromUrl } from '#validators/common'
import { QueueService } from '#services/queue_service'
import { join } from 'node:path'

/**
 * downloadRemote used to name the file after `url.split('/').pop()` on the raw URL, so
 * a presigned mirror URL's query string or a fragment became part of the on-disk name.
 */
test.group('zimFilenameFromUrl', () => {
  test('a plain mirror URL keeps its filename', ({ assert }) => {
    assert.equal(
      zimFilenameFromUrl('https://download.kiwix.org/zim/wikipedia_en_all_maxi_2024-01.zim'),
      'wikipedia_en_all_maxi_2024-01.zim'
    )
  })

  test('a query string (presigned S3 / R2 / Nextcloud link) is not part of the name', ({
    assert,
  }) => {
    assert.equal(
      zimFilenameFromUrl('https://mirror/wikipedia.zim?X-Amz-Signature=abc'),
      'wikipedia.zim'
    )
    assert.equal(zimFilenameFromUrl('https://mirror/x.zim?/kiwix-library.xml'), 'x.zim')
  })

  test('a fragment cannot smuggle a .tmp name that corrupts a resumable download', ({ assert }) => {
    assert.equal(zimFilenameFromUrl('https://mirror/x.zim#/foo.zim.tmp'), 'x.zim')
  })

  test('percent-encoding is decoded and the result sanitised', ({ assert }) => {
    assert.equal(zimFilenameFromUrl('https://mirror/a%20b.zim'), 'a_b.zim')
    assert.equal(zimFilenameFromUrl('https://mirror/bad%zz.zim'), 'bad_zz.zim')
  })

  test('a path that does not name a .zim file is rejected', ({ assert }) => {
    assert.isNull(zimFilenameFromUrl('https://mirror/library.xml?name=x.zim'))
    assert.isNull(zimFilenameFromUrl('https://mirror/x.zim.tmp'))
    assert.isNull(zimFilenameFromUrl('https://mirror/.zim'))
    assert.isNull(zimFilenameFromUrl('https://mirror/zim/'))
    assert.isNull(zimFilenameFromUrl('https://mirror/x.zim/'))
    assert.isNull(zimFilenameFromUrl('not a url'))
  })

  test('a percent-encoded name behind a presigned link', ({ assert }) => {
    assert.equal(
      zimFilenameFromUrl('https://mirror/my%20wiki_2024-01.zim?X-Amz-Signature=abc'),
      'my_wiki_2024-01.zim'
    )
  })

  test('names a file as the map downloads do and adds only the .zim rule', ({ assert }) => {
    // The two helpers used to be separate copies that disagreed on a trailing slash.
    const cases: Array<[string, string | null]> = [
      ['https://mirror/a%20b.zim?X-Amz-Signature=abc', 'a_b.zim'],
      ['https://mirror/x.zim#/foo.zim.tmp', 'x.zim'],
      ['https://mirror/x.zim/', null],
      ['https://mirror/north-america_2024-01.pmtiles', null],
    ]
    for (const [url, expected] of cases) {
      assert.equal(zimFilenameFromUrl(url), expected, url)
      if (expected) assert.equal(filenameFromUrl(url), expected, url)
    }
  })
})

/** An OPDS page with one book per acquisition link, as the Kiwix catalog serves it. */
function catalogFeed(hrefs: string[]): string {
  const entries = hrefs
    .map(
      (href, i) => `
  <entry>
    <id>urn:uuid:book-${i}</id>
    <title>Book ${i}</title>
    <updated>2026-01-01T00:00:00Z</updated>
    <summary>A book</summary>
    <language>eng</language>
    <name>book_${i}</name>
    <author><name>Someone</name></author>
    <link rel="alternate" type="text/html" href="/content/book_${i}"/>
    <link rel="http://opds-spec.org/acquisition/open-access" type="application/x-zim" length="1024" href="${href}"/>
  </entry>`
    )
    .join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <totalResults>${hrefs.length}</totalResults>${entries}
</feed>`
}

/** A percent-encoded name and a presigned link: the two cases where the raw last segment differs. */
const ENCODED_URL = 'https://mirror.example/my%20wiki_2024-01.zim'
const PRESIGNED_URL =
  'https://mirror.example/wikipedia_en_all_maxi_2024-01.zim?X-Amz-Signature=abc&X-Amz-Expires=3600'

test.group('remoteZimDownload', () => {
  test('names the file and the resource from the URL path', ({ assert }) => {
    assert.deepEqual(remoteZimDownload(ENCODED_URL), {
      filename: 'my_wiki_2024-01.zim',
      resource: { resource_id: 'my_wiki', version: '2024-01' },
    })
    assert.deepEqual(remoteZimDownload(PRESIGNED_URL), {
      filename: 'wikipedia_en_all_maxi_2024-01.zim',
      resource: { resource_id: 'wikipedia_en_all_maxi', version: '2024-01' },
    })
  })

  test('a .zim without a version stamp has a name but no resource', ({ assert }) => {
    assert.deepEqual(remoteZimDownload('https://mirror.example/notes.zim'), {
      filename: 'notes.zim',
      resource: null,
    })
    assert.isNull(remoteZimDownload('https://mirror.example/index.html'))
  })
})

/**
 * The download job hands the completion callback only the URL. downloadRemote saved the
 * file under the decoded, query-free name while the callback still split the raw URL, so
 * it upserted a second row ('my%20wiki', pointing at a file that does not exist) or, for
 * a presigned link, no row at all.
 */
test.group('ZimService remote download: dispatch and completion agree', (group) => {
  const originals = {
    getActiveByUrl: RunDownloadJob.getActiveByUrl,
    getActiveByFilepath: RunDownloadJob.getActiveByFilepath,
    dispatch: RunDownloadJob.dispatch,
    rebuildFromDisk: KiwixLibraryService.prototype.rebuildFromDisk,
  }
  group.each.teardown(() => {
    RunDownloadJob.getActiveByUrl = originals.getActiveByUrl
    RunDownloadJob.getActiveByFilepath = originals.getActiveByFilepath
    RunDownloadJob.dispatch = originals.dispatch
    KiwixLibraryService.prototype.rebuildFromDisk = originals.rebuildFromDisk
    delete (InstalledResource as any).query
    delete (InstalledResource as any).updateOrCreate
  })

  test('the callback records the file downloadRemote saved: {$self}')
    .with([ENCODED_URL, PRESIGNED_URL])
    .run(async ({ assert }, url) => {
      let dispatched: any
      RunDownloadJob.getActiveByUrl = async () => undefined
      RunDownloadJob.getActiveByFilepath = async () => undefined
      RunDownloadJob.dispatch = (async (params: any) => {
        dispatched = params
        return { job: { id: 'test-job' } }
      }) as any
      const service = new ZimService(new DockerService())
      await service.downloadRemote(url)

      const recorded: Array<{ search: any; attrs: any }> = []
      ;(InstalledResource as any).query = () => {
        const chain: any = { where: () => chain, first: async () => null }
        return chain
      }
      ;(InstalledResource as any).updateOrCreate = async (search: any, attrs: any) => {
        recorded.push({ search, attrs })
      }
      KiwixLibraryService.prototype.rebuildFromDisk = async () => 0
      ;(service as any).wikipediaOptionUrls = async () => []
      service.getWikipediaSelection = async () => null

      await service.downloadRemoteSuccessCallback([url], false)

      assert.lengthOf(recorded, 1)
      assert.equal(recorded[0].search.resource_id, dispatched.resourceMetadata.resource_id)
      assert.equal(recorded[0].attrs.file_path, dispatched.filepath)
    })
})

test.group('ZimService.onWikipediaDownloadComplete', () => {
  test('a presigned link to the selected Wikipedia still matches the selection', async ({
    assert,
  }) => {
    const optionUrl = 'https://download.kiwix.org/zim/wikipedia/wikipedia_en_all_nopic_2024-01.zim'
    const service = new ZimService(new DockerService())
    service.getWikipediaOptions = async () => [
      { id: 'all-nopic', name: 'All', description: '', size_mb: 1, url: optionUrl },
    ]
    let saved = 0
    const selection: any = {
      option_id: 'all-nopic',
      url: optionUrl,
      filename: 'wikipedia_en_all_nopic_2024-01.zim',
      status: 'downloading',
      save: async () => {
        saved++
      },
    }
    service.getWikipediaSelection = async () => selection

    await service.onWikipediaDownloadComplete(
      'https://mirror.example/wikipedia_en_all_nopic_2024-01.zim?X-Amz-Signature=abc',
      false
    )

    assert.equal(saved, 1)
    assert.equal(selection.status, 'failed')
  })
})

test.group('ZimService.listRemote', (group) => {
  const originalGet = axios.get
  group.each.teardown(() => {
    axios.get = originalGet
  })

  test('every catalog page request carries a timeout', async ({ assert }) => {
    const configs: any[] = []
    axios.get = (async (_url: string, config: any) => {
      configs.push(config)
      return {
        status: 200,
        data: '<feed xmlns="http://www.w3.org/2005/Atom"><totalResults>0</totalResults></feed>',
      }
    }) as typeof axios.get
    const service = new ZimService(new DockerService())
    service.list = async () => ({ files: [] }) as any

    await service.listRemote({ start: 0, count: 12 })

    assert.isAbove(configs.length, 0)
    for (const config of configs) {
      assert.isAbove(config.timeout, 0)
      assert.isAtMost(config.timeout, 30_000)
    }
  })

  test('names each book as downloadRemote saves it, so an installed one drops out', async ({
    assert,
  }) => {
    // The raw last segment of a percent-encoded link never matched the saved file, so an
    // installed book kept offering itself for download.
    axios.get = (async () => ({
      status: 200,
      data: catalogFeed([
        'https://mirror.example/my%20wiki_2026-01.zim.meta4',
        'https://mirror.example/field%20guide_2026-01.zim.meta4',
      ]),
    })) as typeof axios.get
    const service = new ZimService(new DockerService())
    service.list = async () => ({ files: [{ name: 'my_wiki_2026-01.zim' }] }) as any

    const result = await service.listRemote({ start: 0, count: 12 })

    assert.deepEqual(
      result.items.map((item) => item.file_name),
      ['field_guide_2026-01.zim']
    )
  })
})

test.group('KiwixCatalogService.getLatestZim', (group) => {
  const originalGet = axios.get
  group.each.teardown(() => {
    axios.get = originalGet
  })

  test('reads the version from the saved name of a {$self} link')
    .with([
      'https://mirror.example/my%20wiki_2026-03.zim.meta4',
      'https://mirror.example/my_wiki_2026-03.zim?X-Amz-Signature=abc',
    ])
    .run(async ({ assert }, href) => {
      axios.get = (async () => ({ status: 200, data: catalogFeed([href]) })) as typeof axios.get

      const latest = await new KiwixCatalogService().getLatestZim('my_wiki')

      assert.equal(latest?.version, '2026-03')
    })
})

test.group('ZimService.downloadRemote', (group) => {
  const originals = {
    getActiveByUrl: RunDownloadJob.getActiveByUrl,
    getActiveByFilepath: RunDownloadJob.getActiveByFilepath,
    dispatch: RunDownloadJob.dispatch,
  }
  group.each.teardown(() => {
    RunDownloadJob.getActiveByUrl = originals.getActiveByUrl
    RunDownloadJob.getActiveByFilepath = originals.getActiveByFilepath
    RunDownloadJob.dispatch = originals.dispatch
  })

  test('rejects a URL whose path is not a .zim even when the query string says so', async ({
    assert,
  }) => {
    const service = new ZimService(new DockerService())
    await assert.rejects(
      () => service.downloadRemote('https://mirror/index.html?file=x.zim'),
      /must end with \.zim/
    )
  })

  test('a second link to a file that is already downloading is refused', async ({ assert }) => {
    // A fresh presigned link pasted while the first still runs: another URL, so another job id,
    // but the same file. Two jobs would append to one .tmp file.
    const running = join(process.cwd(), 'storage/zim', 'wikipedia_en_all_maxi_2024-01.zim')
    const asked: string[] = []
    const dispatched: string[] = []
    RunDownloadJob.getActiveByUrl = async () => undefined
    RunDownloadJob.getActiveByFilepath = async (filepath: string) => {
      asked.push(filepath)
      return filepath === running ? ({ id: 'first' } as any) : undefined
    }
    RunDownloadJob.dispatch = (async (params: any) => {
      dispatched.push(params.url)
      return { job: { id: 'second' } }
    }) as any
    const service = new ZimService(new DockerService())

    await assert.rejects(
      () =>
        service.downloadRemote(
          'https://mirror.lan/zim/wikipedia_en_all_maxi_2024-01.zim?X-Amz-Signature=fresh'
        ),
      /already in progress/
    )
    assert.deepEqual(asked, [running])
    assert.deepEqual(dispatched, [])

    // Another file still starts.
    await service.downloadRemote('https://mirror.lan/zim/wikipedia_en_top_mini_2024-01.zim')
    assert.lengthOf(dispatched, 1)
  })
})

test.group('RunDownloadJob.getActiveByFilepath', (group) => {
  const original = QueueService.getInstance
  group.each.teardown(() => {
    QueueService.getInstance = original
  })

  test('finds an active, waiting or delayed download by the file it writes', async ({ assert }) => {
    const states: string[][] = []
    const jobs = [
      undefined,
      { id: 'map', data: { filepath: '/app/storage/maps/pmtiles/x.pmtiles' } },
      { id: 'zim', data: { filepath: '/app/storage/zim/wikipedia.zim' } },
    ]
    QueueService.getInstance = (() => ({
      getQueue: () => ({
        getJobs: async (wanted: string[]) => {
          states.push(wanted)
          return jobs
        },
      }),
    })) as any

    const found = await RunDownloadJob.getActiveByFilepath('/app/storage/zim/../zim/wikipedia.zim')
    const missing = await RunDownloadJob.getActiveByFilepath('/app/storage/zim/other.zim')

    assert.equal(found?.id, 'zim')
    assert.isUndefined(missing)
    assert.sameMembers(states[0], ['active', 'waiting', 'delayed'])
  })
})

test.group('ZimService.getWikipediaOptions', (group) => {
  const original = CollectionManifestService.prototype.getSpecWithFallback
  group.each.teardown(() => {
    CollectionManifestService.prototype.getSpecWithFallback = original
  })

  test('is served from the wikipedia manifest cache, not a bare network call', async ({
    assert,
  }) => {
    const requested: string[] = []
    const options = [
      { id: 'none', name: 'No Wikipedia', description: 'Skip', size_mb: 0, url: null },
    ]
    CollectionManifestService.prototype.getSpecWithFallback = async function (type) {
      requested.push(type)
      return { spec_version: '2026-01-01', options } as any
    }

    const result = await new ZimService(new DockerService()).getWikipediaOptions()

    assert.deepEqual(requested, ['wikipedia'])
    assert.deepEqual(result, options)
  })

  test('fails cleanly when the manifest was never fetched', async ({ assert }) => {
    CollectionManifestService.prototype.getSpecWithFallback = async () => null
    await assert.rejects(
      () => new ZimService(new DockerService()).getWikipediaOptions(),
      /Wikipedia options/
    )
  })
})
