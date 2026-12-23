import { test } from '@japa/runner'
import axios from 'axios'
import { KiwixCatalogService, excludeGatedZims } from '#services/kiwix_catalog_service'

/**
 * A catalog lookup that did not complete used to be indistinguishable from "nothing
 * newer": the resource was simply absent from the result, both callers reconciled it
 * with `null`, and the pending update plus its 72 h cool-off anchor were wiped every
 * night the box was offline.
 */
const zim = { resource_id: 'wikipedia_en_all_maxi', resource_type: 'zim' as const }
const map = { resource_id: 'north-america', resource_type: 'map' as const }

test.group('KiwixCatalogService.getLatestForResources', () => {
  test('a ZIM whose lookup throws is reported as failed, not as current', async ({ assert }) => {
    const service = new KiwixCatalogService()
    service.getLatestZim = async () => {
      throw new Error('ECONNRESET')
    }

    const lookup = await service.getLatestForResources([zim])

    assert.isTrue(lookup.failed.has('zim:wikipedia_en_all_maxi'))
    assert.isFalse(lookup.latest.has('zim:wikipedia_en_all_maxi'))
  })

  test('a ZIM the catalog does not list is absent from latest and not failed', async ({
    assert,
  }) => {
    const service = new KiwixCatalogService()
    service.getLatestZim = async () => null

    const lookup = await service.getLatestForResources([zim])

    assert.equal(lookup.failed.size, 0)
    assert.equal(lookup.latest.size, 0)
  })

  test('a failed map listing fails every map in the batch', async ({ assert }) => {
    const service = new KiwixCatalogService()
    service.getLatestZim = async () => ({
      version: '2026-01',
      download_url: 'https://download.kiwix.org/zim/wikipedia_en_all_maxi_2026-01.zim',
      size_bytes: 1,
    })
    ;(service as any).fetchMapListing = async () => {
      throw new Error('ETIMEDOUT')
    }

    const lookup = await service.getLatestForResources([
      zim,
      map,
      { ...map, resource_id: 'europe' },
    ])

    assert.deepEqual([...lookup.failed].sort(), ['map:europe', 'map:north-america'])
    assert.equal(lookup.latest.get('zim:wikipedia_en_all_maxi')?.version, '2026-01')
  })
})

/** A valid OPDS feed with no entries: the catalog answered and has nothing for this name. */
const EMPTY_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>urn:uuid:00000000-0000-0000-0000-000000000000</id>
  <title>Filtered Entries</title>
  <updated>2026-01-01T00:00:00Z</updated>
  <totalResults>0</totalResults>
  <startIndex>0</startIndex>
  <itemsPerPage>50</itemsPerPage>
</feed>`

/** What an anti-crawler check or a filtering proxy serves with a 200. */
const BLOCK_PAGE =
  '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>'

test.group('KiwixCatalogService: answers that are not a catalog', (group) => {
  const originalGet = axios.get
  group.each.teardown(() => {
    axios.get = originalGet
  })

  test('an HTML page served with a 200 fails the ZIM lookup', async ({ assert }) => {
    axios.get = (async () => ({ status: 200, data: BLOCK_PAGE })) as typeof axios.get

    const lookup = await new KiwixCatalogService().getLatestForResources([zim])

    assert.isTrue(lookup.failed.has('zim:wikipedia_en_all_maxi'))
    assert.equal(lookup.latest.size, 0)
  })

  test('a real feed with no entries still means "nothing newer"', async ({ assert }) => {
    axios.get = (async () => ({ status: 200, data: EMPTY_FEED })) as typeof axios.get

    const lookup = await new KiwixCatalogService().getLatestForResources([zim])

    assert.equal(lookup.failed.size, 0)
    assert.equal(lookup.latest.size, 0)
  })

  test('a map listing that is not an array fails every map', async ({ assert }) => {
    axios.get = (async () => ({ status: 200, data: BLOCK_PAGE })) as typeof axios.get

    const lookup = await new KiwixCatalogService().getLatestForResources([map])

    assert.deepEqual([...lookup.failed], ['map:north-america'])
  })
})

test.group('KiwixCatalogService.checkInstalled', () => {
  test('a failed lookup is not answered, so nobody reconciles it', async ({ assert }) => {
    const service = new KiwixCatalogService()
    service.getLatestZim = async (id: string) => {
      if (id === 'offline_book') throw new Error('ETIMEDOUT')
      if (id === 'newer_book') {
        return {
          version: '2026-02',
          download_url: 'https://download.kiwix.org/zim/newer_book_2026-02.zim',
          size_bytes: 5,
        }
      }
      return null
    }
    const rows = [
      { resource_id: 'offline_book', resource_type: 'zim' },
      { resource_id: 'newer_book', resource_type: 'zim' },
      { resource_id: 'current_book', resource_type: 'zim' },
    ]

    const round = await service.checkInstalled(rows, new Set())

    assert.deepEqual(
      round.answered.map((a) => [a.resource.resource_id, a.latest?.version ?? null]),
      [
        ['newer_book', '2026-02'],
        ['current_book', null],
      ]
    )
    assert.deepEqual([...round.failed], ['zim:offline_book'])
    assert.isFalse(round.allFailed)
  })

  test('a hosted (gated) ZIM is never looked up or answered', async ({ assert }) => {
    const service = new KiwixCatalogService()
    const asked: string[] = []
    service.getLatestZim = async (id: string) => {
      asked.push(id)
      return null
    }
    const rows = [
      { resource_id: 'hosted_pack', resource_type: 'zim' },
      { resource_id: 'wikipedia_en_all_maxi', resource_type: 'zim' },
    ]

    const round = await service.checkInstalled(rows, new Set(['hosted_pack']))

    assert.deepEqual(asked, ['wikipedia_en_all_maxi'])
    assert.deepEqual(
      round.checked.map((r) => r.resource_id),
      ['wikipedia_en_all_maxi']
    )
    assert.deepEqual(
      round.answered.map((a) => a.resource.resource_id),
      ['wikipedia_en_all_maxi']
    )
  })

  test('allFailed is set only when every checked row failed', async ({ assert }) => {
    const service = new KiwixCatalogService()
    service.getLatestZim = async () => {
      throw new Error('ENOTFOUND')
    }

    const offline = await service.checkInstalled([zim, { ...zim, resource_id: 'other' }], new Set())
    const empty = await service.checkInstalled([], new Set())

    assert.isTrue(offline.allFailed)
    assert.lengthOf(offline.answered, 0)
    assert.isFalse(empty.allFailed)
  })
})

test.group('excludeGatedZims', () => {
  test('drops hosted (gated) ZIMs and keeps everything else', ({ assert }) => {
    const rows = [
      { resource_id: 'hosted_pack', resource_type: 'zim' },
      { resource_id: 'wikipedia_en_all_maxi', resource_type: 'zim' },
      { resource_id: 'hosted_pack', resource_type: 'map' },
    ]
    const kept = excludeGatedZims(rows, new Set(['hosted_pack']))
    assert.deepEqual(kept, [
      { resource_id: 'wikipedia_en_all_maxi', resource_type: 'zim' },
      { resource_id: 'hosted_pack', resource_type: 'map' },
    ])
  })

  test('an empty gated set keeps every row', ({ assert }) => {
    const rows = [{ resource_id: 'a', resource_type: 'zim' }]
    assert.deepEqual(excludeGatedZims(rows, new Set()), rows)
  })
})
