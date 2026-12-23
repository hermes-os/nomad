import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import ChatMessage from '#models/chat_message'
import ChatSession from '#models/chat_session'
import { ChatService } from '#services/chat_service'
import {
  chatMessageResponse,
  chatSessionListResponse,
  chatSessionResponse,
} from '#validators/responses/chat'
import { successMessageResponse } from '#validators/responses/common'
import { getDocRegistry, type AnyValidator } from '#start/openapi/documented'

/**
 * The chat response schemas described the Lucid models (numeric ids, session_id, created_at,
 * updated_at), while ChatService sends its own shapes: string ids, one timestamp, sources and
 * lastMessage. Each schema is checked against what the service returns, serialised as the
 * controller sends it, with the models stubbed so no database row is touched.
 */

const created = DateTime.fromISO('2026-01-02T03:04:05.000Z')
const updated = DateTime.fromISO('2026-01-03T04:05:06.000Z')
/** A DateTime as JSON writes the Date that ChatService returns for it. */
const iso = (value: DateTime) => value.toJSDate().toISOString()
const sources = [
  { title: 'Water Treatment', date: '2025-06', source: '/storage/zim/water.zim' },
  { title: 'field-notes.pdf' },
]

function fakeSession(messages: unknown[] = []) {
  return {
    id: 7,
    title: 'Purifying water',
    model: null,
    created_at: created,
    updated_at: updated,
    messages,
    save: async () => {},
  }
}

function fakeMessage(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    session_id: 7,
    role: 'assistant',
    content: 'Boil it for a minute.',
    sources: null,
    created_at: created,
    updated_at: created,
    ...overrides,
  }
}

/** The body as the client receives it. */
const wire = (value: unknown) => JSON.parse(JSON.stringify(value))

/** Paths of keys in `value` that `schema` (JSON Schema) does not declare. */
function undeclaredKeys(schema: any, value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => undeclaredKeys(schema?.items, item, `${path}[${i}]`))
  }
  if (value === null || typeof value !== 'object') return []
  const properties = schema?.properties ?? {}
  return Object.entries(value).flatMap(([key, child]) =>
    key in properties
      ? undeclaredKeys(properties[key], child, `${path}.${key}`)
      : [`${path}.${key}`]
  )
}

/** The schema declares every key of the body, and accepts its values. */
async function assertDocuments(assert: any, validator: AnyValidator, body: unknown) {
  assert.deepEqual(undeclaredKeys(validator.toJSONSchema(), body), [])
  await validator.validate(body)
}

test.group('Chat response schemas match what ChatService sends', (group) => {
  const originals = {
    query: ChatSession.query,
    create: ChatSession.create,
    findOrFail: ChatSession.findOrFail,
    createMessage: ChatMessage.create,
  }

  group.each.setup(() => {
    const builder = {
      where: () => builder,
      preload: () => builder,
      orderBy: async () => [fakeSession(), fakeSession()],
      first: async () =>
        fakeSession([
          fakeMessage({ id: 10, role: 'user', content: 'How do I purify water?' }),
          fakeMessage({ sources: JSON.stringify(sources) }),
        ]),
      delete: async () => [],
    }
    ChatSession.query = (() => builder) as any
    ChatSession.create = (async () => fakeSession()) as any
    ChatSession.findOrFail = (async () => fakeSession()) as any
    ChatMessage.create = (async (values: Record<string, unknown>) => fakeMessage(values)) as any
  })

  group.each.teardown(() => {
    ChatSession.query = originals.query
    ChatSession.create = originals.create
    ChatSession.findOrFail = originals.findOrFail
    ChatMessage.create = originals.createMessage
  })

  const service = () => new ChatService({} as any)

  test('GET /api/chat/sessions', async ({ assert }) => {
    const body = wire(await service().getAllSessions())

    assert.lengthOf(body, 2)
    assert.containsSubset(body[0], { id: '7', timestamp: iso(updated), lastMessage: null })
    await assertDocuments(assert, chatSessionListResponse, body)
  })

  test('GET /api/chat/sessions/:id', async ({ assert }) => {
    const body = wire(await service().getSession(7))

    assert.lengthOf(body.messages, 2)
    assert.notProperty(body.messages[0], 'sources')
    assert.deepEqual(body.messages[1].sources, sources)
    await assertDocuments(assert, chatSessionResponse, body)
  })

  test('POST and PUT /api/chat/sessions', async ({ assert }) => {
    const createdBody = wire(await service().createSession('Purifying water'))
    assert.equal(createdBody.timestamp, iso(created))
    await assertDocuments(assert, chatSessionResponse, createdBody)

    await assertDocuments(
      assert,
      chatSessionResponse,
      wire(await service().updateSession(7, { title: 'Water' }))
    )
  })

  test('POST /api/chat/sessions/:id/messages', async ({ assert }) => {
    const plain = wire(await service().addMessage(7, 'assistant', 'Boil it for a minute.'))
    assert.deepEqual(plain, {
      id: '11',
      role: 'assistant',
      content: 'Boil it for a minute.',
      timestamp: iso(created),
    })
    await assertDocuments(assert, chatMessageResponse, plain)

    const cited = wire(await service().addMessage(7, 'assistant', 'Boil it.', sources))
    assert.deepEqual(cited.sources, sources)
    await assertDocuments(assert, chatMessageResponse, cited)
  })

  test('DELETE /api/chat/sessions/all answers 200 with the success envelope', async ({
    assert,
  }) => {
    await assertDocuments(assert, successMessageResponse, wire(await service().deleteAllSessions()))

    const [, doc] = [...getDocRegistry()].find(([route]) => {
      const { pattern, methods } = route.toJSON()
      return pattern === '/api/chat/sessions/all' && methods.includes('DELETE')
    })!
    assert.properties(doc.responses, ['200'])
    assert.notProperty(doc.responses, '204')
  })
})
