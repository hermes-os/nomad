import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { releaseLine } from '../../inertia/hooks/release_line.js'

test('a release version gives its major.minor line', () => {
  assert.equal(releaseLine('1.35.3'), '1.35')
  assert.equal(releaseLine('1.36.0-rc.1'), '1.36')
  assert.equal(releaseLine('0.1.0'), '0.1')
  assert.equal(releaseLine('10.0.2'), '10.0')
})

test('versions that name no release give no line, so the banner stays hidden', () => {
  // SystemService.getAppVersion falls back to 0.0.0 when version.json cannot be read.
  assert.equal(releaseLine('0.0.0'), null)
  assert.equal(releaseLine('dev'), null)
  assert.equal(releaseLine(''), null)
  assert.equal(releaseLine(undefined), null)
  assert.equal(releaseLine(null), null)
})
