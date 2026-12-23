import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import { refusalMessage } from '../../inertia/lib/refusal_message.js'

/**
 * A setting the server will not store comes back as a 4xx with its reason, and the page shows
 * that reason (the server stays the one judge of what a setting accepts). Anything else is a
 * generic failure, with no server text to show.
 */

const answer = (status: number, data: unknown) => ({ response: { status, data } })

test("a refused setting shows the server's reason", () => {
  assert.equal(
    refusalMessage(
      answer(422, {
        success: false,
        message: 'Test URL must not point to a loopback or link-local address.',
      })
    ),
    'Test URL must not point to a loopback or link-local address.'
  )
  // A request validator answers with a list of errors; the first one is shown.
  assert.equal(
    refusalMessage(answer(422, { errors: [{ message: 'The key field must be defined' }] })),
    'The key field must be defined'
  )
  assert.equal(refusalMessage(answer(400, { message: '  Bad value \n' })), 'Bad value')
})

test('anything else stays a generic failure', () => {
  // A server fault: its body is not a reason the user can act on.
  assert.equal(refusalMessage(answer(500, { message: 'Something went wrong.' })), null)
  // No answer at all (the box is down, or the network dropped).
  assert.equal(refusalMessage(new Error('Network Error')), null)
  assert.equal(refusalMessage({ response: undefined }), null)
  // A refusal without a usable message.
  assert.equal(refusalMessage(answer(403, '<p> Request failed with status code 403 </p>')), null)
  assert.equal(refusalMessage(answer(422, { message: '   ' })), null)
  assert.equal(refusalMessage(answer(422, { errors: [] })), null)
  assert.equal(refusalMessage(answer(422, { message: { nested: true } })), null)
  assert.equal(refusalMessage(answer(422, null)), null)
  assert.equal(refusalMessage(null), null)
  assert.equal(refusalMessage(undefined), null)
  // A redirect is not a refusal.
  assert.equal(refusalMessage(answer(302, { message: 'Moved' })), null)
})
