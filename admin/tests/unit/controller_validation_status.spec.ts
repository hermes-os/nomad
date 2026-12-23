import { test } from '@japa/runner'
import ChatsController from '#controllers/chats_controller'
import DrugReferenceController from '#controllers/drug_reference_controller'
import ConditionsController from '#controllers/conditions_controller'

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
