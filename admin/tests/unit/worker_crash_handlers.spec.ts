import { test } from '@japa/runner'
import { EventEmitter } from 'node:events'
import { INGEST_LOG_LINE_PATTERN } from '#controllers/drug_reference_controller'
import { installWorkerCrashHandlers } from '../../commands/queue/work.js'

/**
 * The worker had only an unhandledRejection handler, and it wrote through the Ace CLI
 * logger, which only reaches the console. The handlers now log through the app logger
 * (admin.log in production) with the error object, so pino records the stack. The
 * messages name the event, so the drug-reference ingest log view, the one place a user
 * can read admin.log without container access, keeps the line.
 */
function harness() {
  const proc = new EventEmitter()
  const events: Array<{ level: string; err?: unknown; message?: string; code?: number }> = []
  installWorkerCrashHandlers(
    proc as any,
    {
      fatal: (context, message) => events.push({ level: 'fatal', err: context.err, message }),
      error: (context, message) => events.push({ level: 'error', err: context.err, message }),
    },
    (code) => events.push({ level: 'exit', code })
  )
  return { proc, events }
}

test.group('installWorkerCrashHandlers', () => {
  test('an uncaught exception is logged as fatal with the error, then exits 1', ({ assert }) => {
    const { proc, events } = harness()
    const error = new Error('yauzl exploded')

    proc.emit('uncaughtException', error)

    assert.deepEqual(
      events.map((e) => e.level),
      ['fatal', 'exit']
    )
    assert.strictEqual(events[0].err, error)
    assert.match(events[0].message!, /uncaughtException/)
    assert.match(events[0].message!, INGEST_LOG_LINE_PATTERN)
    assert.equal(events[1].code, 1)
  })

  test('an unhandled rejection is logged with its reason and the worker keeps running', ({
    assert,
  }) => {
    const { proc, events } = harness()
    const error = new Error('stray promise')

    proc.emit('unhandledRejection', error)
    proc.emit('unhandledRejection', 'not-an-error')

    assert.deepEqual(
      events.map((e) => e.level),
      ['error', 'error']
    )
    assert.strictEqual(events[0].err, error)
    assert.equal(events[1].err, 'not-an-error')
    assert.match(events[0].message!, /unhandledRejection/)
    assert.match(events[0].message!, INGEST_LOG_LINE_PATTERN)
  })
})
