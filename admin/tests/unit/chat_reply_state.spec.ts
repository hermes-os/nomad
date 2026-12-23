import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import type { ChatMessage } from '../../types/chat.js'
import { finishReply, replyActivity } from '../../inertia/components/chat/reply_state.js'

const message = (id: string, role: ChatMessage['role'], extra: Partial<ChatMessage> = {}) =>
  ({ id, role, content: '', timestamp: new Date(0), ...extra }) as ChatMessage

test('the transcript waits from the request until the streamed reply is complete', () => {
  const question = message('q', 'user')
  // Request sent, no chunk yet.
  assert.equal(replyActivity([question], true), 'thinking')
  // First chunk is reasoning: isLoading has already cleared.
  const reasoning = message('a', 'assistant', { isStreaming: true, isThinking: true })
  assert.equal(replyActivity([question, reasoning], false), 'thinking')
  // Answer text is arriving.
  const answering = message('a', 'assistant', { isStreaming: true, isThinking: false })
  assert.equal(replyActivity([question, answering], false), 'answering')
  // Done.
  const done = message('a', 'assistant', { isStreaming: false })
  assert.equal(replyActivity([question, done], false), null)
  assert.equal(replyActivity([], false), null)
})

test('only the newest message counts, so an older unfinished reply cannot keep it busy', () => {
  const stale = message('a', 'assistant', { isStreaming: true, isThinking: true })
  assert.equal(replyActivity([stale, message('q2', 'user')], false), null)
})

test('a finished reply is no longer streaming or reasoning, and the rest is untouched', () => {
  const question = message('q', 'user')
  const reply = message('a', 'assistant', { isStreaming: true, isThinking: true, thinking: 'hm' })
  const before = [question, reply]
  const after = finishReply(before, 'a')
  assert.notEqual(after, before)
  assert.equal(after[0], question)
  assert.deepEqual(after[1], { ...reply, isStreaming: false, isThinking: false })
  assert.equal(replyActivity(after, false), null)
})

test('nothing to finish returns the same array, so React skips the update', () => {
  const done = [message('q', 'user'), message('a', 'assistant', { isStreaming: false })]
  assert.equal(finishReply(done, 'a'), done)
  // The transcript was replaced (new chat, another session) while the stream was aborted.
  const replaced = [message('other', 'assistant', { isStreaming: true })]
  assert.equal(finishReply(replaced, 'a'), replaced)
})
