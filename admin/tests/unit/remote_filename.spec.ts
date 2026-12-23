import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { filenameFromUrl } from '../../app/validators/common.js'

// Remote ZIM/PMTiles downloads used to name the file `url.split('/').pop()`, so a query string
// or fragment became part of the name: the file passed the pathname extension check, downloaded,
// then vanished from the library because the stored name no longer ended in .zim/.pmtiles, and a
// chosen query string could name a `.tmp` or another special file in the content directory.

test('keeps the query string and fragment out of the name', () => {
  assert.equal(
    filenameFromUrl('https://mirror.example/wikipedia.zim?X-Amz-Signature=abc'),
    'wikipedia.zim'
  )
  assert.equal(filenameFromUrl('https://mirror.example/x.zim?/kiwix-library.xml'), 'x.zim')
  assert.equal(filenameFromUrl('https://mirror.example/x.zim#/foo.zim.tmp'), 'x.zim')
  assert.equal(
    filenameFromUrl('http://nas:8080/maps/north-america_v2.pmtiles?token=1'),
    'north-america_v2.pmtiles'
  )
})

test('percent-decodes the path segment and keeps only filename-safe characters', () => {
  assert.equal(filenameFromUrl('https://mirror.example/a%20b.zim'), 'a_b.zim')
  assert.equal(filenameFromUrl('https://mirror.example/dir/wiki%C3%A9.zim'), 'wiki_.zim')
  // Encoded traversal cannot produce a path separator.
  const traversal = filenameFromUrl('https://mirror.example/..%2F..%2Fetc%2Fpasswd')
  assert.ok(traversal && !traversal.includes('/'), String(traversal))
  // A malformed escape is kept raw rather than thrown.
  assert.match(
    filenameFromUrl('https://mirror.example/%E0%A4%A.zim') ?? '',
    /^[A-Za-z0-9._-]+\.zim$/
  )
})

test('returns null for no final segment, a staging .tmp name, or an unparsable URL', () => {
  assert.equal(filenameFromUrl('https://mirror.example/'), null)
  assert.equal(filenameFromUrl('https://mirror.example'), null)
  assert.equal(filenameFromUrl('https://mirror.example/wikipedia.zim.tmp'), null)
  assert.equal(filenameFromUrl('not a url'), null)
})

test('a path that ends in a slash names a directory, not the segment before it', () => {
  // zimFilenameFromUrl already refused these; the shared rule now does too, so a ZIM and
  // a map URL are named the same way.
  assert.equal(filenameFromUrl('https://mirror.example/wikipedia.zim/'), null)
  assert.equal(filenameFromUrl('https://mirror.example/maps/?token=1'), null)
})

test('a presigned link to a percent-encoded name is decoded and loses its query', () => {
  assert.equal(
    filenameFromUrl('https://mirror.example/my%20wiki_2024-01.zim?X-Amz-Signature=a%2Fb'),
    'my_wiki_2024-01.zim'
  )
})
