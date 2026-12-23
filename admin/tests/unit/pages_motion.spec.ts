import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { scrollBehavior } from '../../inertia/lib/motion.js'

/**
 * Scrolls the pages start themselves (Easy Setup's step change and failure list, docs deep
 * links) pass an explicit behavior, which wins over the CSS that turns smooth scrolling off for
 * prefers-reduced-motion. scrollBehavior() is what they pass instead.
 */

const host = (reduce: boolean) => ({
  matchMedia: (query: string) => ({
    matches: reduce && query === '(prefers-reduced-motion: reduce)',
  }),
})

test('scripted scrolls jump when the user prefers reduced motion', () => {
  assert.equal(scrollBehavior(host(true)), 'auto')
})

test('scripted scrolls stay smooth otherwise', () => {
  assert.equal(scrollBehavior(host(false)), 'smooth')
  // Without matchMedia (an old browser, or no window at all) nothing is known: keep smooth.
  assert.equal(scrollBehavior({}), 'smooth')
})

test('the page asks the browser it runs in', () => {
  const global = globalThis as { matchMedia?: unknown }
  const saved = global.matchMedia
  try {
    global.matchMedia = host(true).matchMedia
    assert.equal(scrollBehavior(), 'auto')
    global.matchMedia = host(false).matchMedia
    assert.equal(scrollBehavior(), 'smooth')
  } finally {
    if (saved === undefined) delete global.matchMedia
    else global.matchMedia = saved
  }
})
