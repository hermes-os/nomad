import { test } from '@japa/runner'
import { EventEmitter } from 'node:events'
import logger from '@adonisjs/core/services/logger'
import KVStore from '#models/kv_store'
import OllamaController from '#controllers/ollama_controller'

/**
 * A streaming chat that failed wrote { error: true } to the stream and nothing to the log, so a
 * failed chat left no trace in admin.log. The settings reads are stubbed, so no database is used.
 */

class FakeSseResponse extends EventEmitter {
  chunks: string[] = []
  ended = false

  setHeader() {}
  flushHeaders() {}
  write(chunk: string) {
    this.chunks.push(chunk)
  }
  end() {
    this.ended = true
  }
}

test.group('OllamaController.chat streaming failure', (group) => {
  const originalError = logger.error
  const originalGetValue = KVStore.getValue
  let logged: unknown[][]

  group.each.setup(() => {
    logged = []
    logger.error = ((...args: unknown[]) => {
      logged.push(args)
    }) as typeof logger.error
    KVStore.getValue = (async () => null) as typeof KVStore.getValue
  })

  group.each.teardown(() => {
    logger.error = originalError
    KVStore.getValue = originalGetValue
  })

  test('logs the error behind the { error: true } event', async ({ assert }) => {
    const failure = new Error('connect ECONNREFUSED 127.0.0.1:11434')
    const payload = {
      model: 'llama3.2:3b',
      messages: [{ role: 'user', content: 'How do I purify water?' }],
      stream: true,
    }
    const raw = new FakeSseResponse()
    const request = {
      files: () => [],
      input: (_name: string, fallback?: unknown) => fallback,
      validateUsing: (validator: { validate: (data: unknown) => unknown }) =>
        validator.validate(payload),
    }
    const ollamaService = {
      getModelCapabilities: async () => ({ thinking: false, vision: 'unsupported' }),
      getModelInfo: async () => ({ hasThinking: false }),
      chatStream: async () => {
        throw failure
      },
    }
    const ragPipelineService = {
      buildPrompt: async (messages: unknown) => ({ messages, retrieved: [], injected: [] }),
    }
    const controller = new OllamaController(
      {} as any,
      {} as any,
      ollamaService as any,
      ragPipelineService as any,
      {} as any,
      {} as any
    )

    await controller.chat({ request, response: { response: raw } } as any)

    assert.isTrue(raw.ended)
    assert.deepEqual(
      raw.chunks.map((chunk) => JSON.parse(chunk.replace(/^data: /, ''))),
      [{ error: true }]
    )
    assert.lengthOf(logged, 1)
    assert.strictEqual((logged[0][0] as { err?: unknown }).err, failure)
  })
})
