/*
|--------------------------------------------------------------------------
| Chat response schemas
|--------------------------------------------------------------------------
|
| Shapes of what ChatService returns (app/services/chat_service.ts). It maps
| the Lucid models to its own objects rather than serialising them: ids are
| strings, and one `timestamp` (an ISO 8601 string once sent) stands in for
| created_at and updated_at. `messages` comes only with a single session
| (GET /api/chat/sessions/:id), and `lastMessage` only in the session list.
|
*/
import vine from '@vinejs/vine'

/** ChatService returns a Date, which JSON turns into an ISO 8601 string. */
const timestamp = () => vine.string().meta({ format: 'date-time' })

/** A document an assistant answer drew on (ChatSource in types/chat.ts). */
const chatSource = vine.object({
  title: vine.string(),
  date: vine.string().optional(),
  source: vine.string().optional(),
})

const chatMessage = vine.object({
  id: vine.string(),
  role: vine.enum(['system', 'user', 'assistant'] as const),
  content: vine.string(),
  // When the message was saved.
  timestamp: timestamp(),
  sources: vine.array(chatSource).optional(),
})

/** Fields every session response has. A function, so each schema gets its own nodes. */
const sessionFields = () => ({
  id: vine.string(),
  title: vine.string(),
  model: vine.string().nullable(),
  // The session's last activity; for a session just created, when it was created.
  timestamp: timestamp(),
})

const chatSession = vine.object({
  ...sessionFields(),
  messages: vine.array(chatMessage).optional(),
})

const chatSessionListItem = vine.object({
  ...sessionFields(),
  // Always null for now: the list does not load messages.
  lastMessage: vine.string().nullable(),
})

export const chatSessionResponse = vine.compile(chatSession)
export const chatSessionListResponse = vine.compile(vine.array(chatSessionListItem))
export const chatMessageResponse = vine.compile(chatMessage.clone())
