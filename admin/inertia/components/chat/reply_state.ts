import type { ChatMessage } from '../../../types/chat.js'

/** What the transcript is waiting for, if anything: the model reasoning, or its answer arriving. */
export type ReplyActivity = 'thinking' | 'answering' | null

/**
 * `isLoading` covers a request until a streamed reply's first chunk. From then on the
 * newest message's own flags say whether the reply is still arriving and whether the
 * model is still reasoning. Only the newest message counts, so an older reply can never
 * keep the transcript busy.
 */
export function replyActivity(messages: ChatMessage[], isLoading: boolean): ReplyActivity {
  const last = messages[messages.length - 1]
  const streaming = last?.isStreaming === true
  if (isLoading || (streaming && last?.isThinking)) return 'thinking'
  return streaming ? 'answering' : null
}

/**
 * Ends a streamed reply however its stream finished (done, failed, or aborted before any
 * answer text): it is no longer arriving and no longer reasoning. Returns the same array
 * when there is nothing to change, including when the transcript was replaced and the
 * reply is gone, so React skips the update.
 */
export function finishReply(messages: ChatMessage[], replyId: string): ChatMessage[] {
  const unfinished = messages.some(
    (m) => m.id === replyId && (m.isStreaming === true || m.isThinking === true)
  )
  if (!unfinished) return messages
  return messages.map((m) =>
    m.id === replyId ? { ...m, isStreaming: false, isThinking: false } : m
  )
}
