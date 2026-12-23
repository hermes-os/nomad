import { test } from '@japa/runner'
import { errors as lucidErrors } from '@adonisjs/lucid'
import { DateTime } from 'luxon'
import ChatsController from '#controllers/chats_controller'
import DrugReferenceController from '#controllers/drug_reference_controller'
import ConditionsController from '#controllers/conditions_controller'
import ChatMessage from '#models/chat_message'
import ChatSession from '#models/chat_session'
import { ChatService } from '#services/chat_service'

/**
 * Validation and lookup failures are client errors. These handlers used to wrap
 * `request.validateUsing` in a catch-all that answered 500 (chat) or a 400 carrying
 * only `err.message` (drug reference, conditions), so a 201-character title read as a
 * server fault and database error text reached the client.
 */

/** Runs the real Vine schema against `body`, as request.validateUsing does. */
function fakeRequest(body: Record<string, unknown>) {
  return { validateUsing: (validator: any) => validator.validate(body) }
}

function fakeResponse() {
  const sent = { status: 200, body: undefined as unknown }
  const response: any = {
    status(code: number) {
      sent.status = code
      return response
    },
    json(body: unknown) {
      sent.body = body
      return response
    },
    badRequest(body: unknown) {
      sent.status = 400
      sent.body = body
      return response
    },
    notFound(body: unknown) {
      sent.status = 404
      sent.body = body
      return response
    },
    internalServerError(body: unknown) {
      sent.status = 500
      sent.body = body
      return response
    },
  }
  return { response, sent }
}

function ctx(body: Record<string, unknown>, params: Record<string, string> = {}) {
  const { response, sent } = fakeResponse()
  return { ctx: { request: fakeRequest(body), response, params } as any, sent }
}

async function expectValidationError(assert: any, run: () => Promise<unknown>) {
  try {
    await run()
  } catch (error: any) {
    assert.equal(error.code, 'E_VALIDATION_ERROR')
    assert.equal(error.status, 422)
    return
  }
  assert.fail('expected the validation error to propagate so it renders as 422')
}

const neverCalled = new Proxy(
  {},
  {
    get: (_target, name) => () => {
      throw new Error(`service.${String(name)} must not run on an invalid request`)
    },
  }
)

test.group('ChatsController status codes', () => {
  const controller = new ChatsController(neverCalled as any, neverCalled as any)

  test('store: an empty title is a 422, not a 500', async ({ assert }) => {
    const { ctx: c } = ctx({ title: '' })
    await expectValidationError(assert, () => controller.store(c))
  })

  test('addMessage: an unknown role is a 422, not a 500', async ({ assert }) => {
    const { ctx: c } = ctx({ role: 'bogus', content: 'hi' }, { id: '1' })
    await expectValidationError(assert, () => controller.addMessage(c))
  })

  test('update: a session that does not exist is a 404, not a 500', async ({ assert }) => {
    for (const id of ['abc', '-1', '2147483646']) {
      const { ctx: c, sent } = ctx({ title: 'renamed' }, { id })
      await controller.update(c)
      assert.equal(sent.status, 404, `id ${id}`)
      assert.deepEqual(sent.body, { error: 'Session not found' })
    }
  })

  test('destroy: a session that does not exist is a 404, not a 500', async ({ assert }) => {
    const { ctx: c, sent } = ctx({}, { id: '2147483646' })
    await controller.destroy(c)
    assert.equal(sent.status, 404)
  })
})

/**
 * ChatService used to catch E_ROW_NOT_FOUND and rethrow a plain Error, so no caller could
 * tell a missing session from a database fault. The models are stubbed: no table is touched.
 */
test.group('ChatService passes a missing session through to the caller', (group) => {
  group.each.teardown(() => {
    delete (ChatSession as any).findOrFail
    delete (ChatMessage as any).create
  })

  test('{$self} rejects with the E_ROW_NOT_FOUND error itself')
    .with(['updateSession', 'deleteSession', 'addMessage'] as const)
    .run(async ({ assert }, method) => {
      const missing = new lucidErrors.E_ROW_NOT_FOUND()
      ;(ChatSession as any).findOrFail = async () => {
        throw missing
      }
      // chat_messages.session_id is a foreign key, so for a missing session the real insert
      // fails first, with the database's error. This stub succeeds, as the schema never would,
      // so only the insert count shows that addMessage looks the session up first.
      let inserts = 0
      ;(ChatMessage as any).create = async (attributes: Record<string, unknown>) => {
        inserts++
        return { id: 1, ...attributes, created_at: DateTime.now() }
      }
      const service = new ChatService(neverCalled as any)
      const run = {
        updateSession: () => service.updateSession(7, { title: 'renamed' }),
        deleteSession: () => service.deleteSession(7),
        addMessage: () => service.addMessage(7, 'user', 'hello'),
      }[method]

      try {
        await run()
      } catch (error: any) {
        assert.strictEqual(error, missing)
        assert.equal(error.code, 'E_ROW_NOT_FOUND')
        assert.equal(inserts, 0, 'no message is inserted for a missing session')
        return
      }
      assert.fail(`${method} should reject when the session does not exist`)
    })
})

test.group('DrugReferenceController status codes', () => {
  test('search: a missing q is a 422 with field details, not a lossy 400', async ({ assert }) => {
    const controller = new DrugReferenceController()
    const { ctx: c } = ctx({})
    await expectValidationError(assert, () => controller.search(c))
  })

  test('interactionsApi: an over-long ids list is a 422', async ({ assert }) => {
    const controller = new DrugReferenceController()
    const { ctx: c } = ctx({ ids: '1,'.repeat(150) })
    await expectValidationError(assert, () => controller.interactionsApi(c))
  })

  test('search: a service failure is a 500 with a fixed message, not the error text', async ({
    assert,
  }) => {
    const controller = new DrugReferenceController()
    Object.defineProperty(controller, 'service', {
      value: {
        search: async () => {
          throw new Error('ER_NO_SUCH_TABLE: drug_labels')
        },
      },
    })
    const { ctx: c, sent } = ctx({ q: 'aspirin' })
    await controller.search(c)
    assert.equal(sent.status, 500)
    assert.notInclude(JSON.stringify(sent.body), 'ER_NO_SUCH_TABLE')
  })
})

test.group('ConditionsController status codes', () => {
  const controller = new ConditionsController()

  test('drugsApi: a non-numeric limit is a 422, not a lossy 400', async ({ assert }) => {
    const { ctx: c } = ctx({ q: 'headache', limit: 'abc' })
    await expectValidationError(assert, () => controller.drugsApi(c))
  })

  test('drugsApi: neither slug nor q is still a 400', async ({ assert }) => {
    const { ctx: c, sent } = ctx({})
    await controller.drugsApi(c)
    assert.equal(sent.status, 400)
  })

  test('drugsApi: both slug and q is still a 400', async ({ assert }) => {
    const { ctx: c, sent } = ctx({ slug: 'headache', q: 'headache' })
    await controller.drugsApi(c)
    assert.equal(sent.status, 400)
  })
})
