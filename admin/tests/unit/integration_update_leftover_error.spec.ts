import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'
import {
  isLeftoverError,
  leftoverErrorTimestamp,
  STARTING_STATUS,
} from '../../inertia/lib/update_status.js'
import type { SystemUpdateStatus } from '../../types/system.js'

/**
 * The updater now keeps a failed update's 'error' until the next request. The Update page must
 * not read that leftover as the new update failing before the updater has picked it up.
 */

const status = (stage: SystemUpdateStatus['stage'], timestamp: string): SystemUpdateStatus => ({
  stage,
  progress: 0,
  message: '',
  timestamp,
})

test.group('Update page | leftover error', () => {
  test('only an error on file before the request is remembered', ({ assert }) => {
    assert.equal(leftoverErrorTimestamp(status('error', 't1')), 't1')
    assert.isNull(leftoverErrorTimestamp(status('idle', 't1')))
    assert.isNull(leftoverErrorTimestamp(undefined))
  })

  test('the leftover error is ignored, a new one is not', ({ assert }) => {
    assert.isTrue(isLeftoverError(status('error', 't1'), 't1'))
    assert.isFalse(isLeftoverError(status('error', 't2'), 't1'), 'this run failed')
    assert.isFalse(isLeftoverError(status('starting', 't2'), 't1'))
    assert.isFalse(isLeftoverError(status('error', 't1'), null), 'no error was on file')
  })

  test('the page reads the status before it asks for the update and skips the leftover', async ({
    assert,
  }) => {
    const page = await readFile(
      new URL('../../inertia/pages/settings/update.tsx', import.meta.url),
      'utf8'
    )
    const start = page.indexOf('const handleStartUpdate')
    const handler = page.slice(start, page.indexOf('const handleViewLogs'))
    const read = handler.indexOf('leftoverErrorTimestamp(await api.getSystemUpdateStatus())')
    assert.isAbove(read, -1, 'the status on file is read')
    assert.isBelow(read, handler.indexOf('api.startSystemUpdate()'), 'before the request')
    const poll = page.slice(page.indexOf('const interval = setInterval'), start)
    const skip = poll.indexOf('if (isLeftoverError(response, leftoverErrorRef.current)) return')
    assert.isAbove(skip, -1, 'the poll skips the leftover error')
    assert.isBelow(skip, poll.indexOf('setUpdateStatus(response)'))
  })

  test('a retry after a failure drops the failed run from the progress view', async ({
    assert,
  }) => {
    // The poll skips the leftover error, so nothing replaced the failed run's status: the
    // progress view showed "Update Failed", its message and its red bar until a new status came.
    assert.equal(STARTING_STATUS.stage, 'starting')
    assert.isFalse(isLeftoverError(STARTING_STATUS, ''), 'not a leftover, and not an error')
    const page = await readFile(
      new URL('../../inertia/pages/settings/update.tsx', import.meta.url),
      'utf8'
    )
    const handler = page.slice(
      page.indexOf('const handleStartUpdate'),
      page.indexOf('const handleViewLogs')
    )
    const reset = handler.indexOf('setUpdateStatus(STARTING_STATUS)')
    assert.isAbove(reset, -1, 'the old status is replaced')
    assert.isBelow(reset, handler.indexOf('setIsUpdating(true)'), 'before the progress view shows')
  })
})
