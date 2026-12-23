import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import { ChatService } from '#services/chat_service'
import { createSessionSchema, updateSessionSchema, addMessageSchema } from '#validators/chat'
import KVStore from '#models/kv_store'
import ChatSession from '#models/chat_session'
import { SystemService } from '#services/system_service'
import { SERVICE_NAMES } from '../../constants/service_names.js'
import logger from '@adonisjs/core/services/logger'

@inject()
export default class ChatsController {
  constructor(private chatService: ChatService, private systemService: SystemService) {}

  async inertia({ inertia, response }: HttpContext) {
    const aiAssistantInstalled = await this.systemService.checkServiceInstalled(SERVICE_NAMES.OLLAMA)
    if (!aiAssistantInstalled) {
      return response.status(404).json({ error: 'AI Assistant service not installed' })
    }
    
    const chatSuggestionsEnabled = await KVStore.getValue('chat.suggestionsEnabled')
    return inertia.render('chat', {
      settings: {
        chatSuggestionsEnabled: chatSuggestionsEnabled ?? false,
      },
    })
  }

  async index({}: HttpContext) {
    return await this.chatService.getAllSessions()
  }

  async show({ params, response }: HttpContext) {
    const sessionId = parseInt(params.id)
    const session = await this.chatService.getSession(sessionId)

    if (!session) {
      return response.status(404).json({ error: 'Session not found' })
    }

    return session
  }

  /**
   * The session a route param names, or null when the id is not a positive integer or
   * no such row exists. Resolved before ChatService runs so every route answers 404 for a
   * missing session; the catch-alls below would answer 500 for the E_ROW_NOT_FOUND that
   * ChatService passes through.
   */
  private async findSession(id: string): Promise<ChatSession | null> {
    const sessionId = Number(id)
    if (!Number.isInteger(sessionId) || sessionId <= 0) return null
    return ChatSession.find(sessionId)
  }

  // Validation runs outside the try blocks below: E_VALIDATION_ERROR propagates to the
  // exception handler, which renders it as 422 with per-field messages. The catch-alls
  // used to turn a 201-character title into a 500.
  async store({ request, response }: HttpContext) {
    const data = await request.validateUsing(createSessionSchema)
    try {
      const session = await this.chatService.createSession(data.title, data.model)
      return response.status(201).json(session)
    } catch (error) {
      logger.error({ err: error }, '[ChatsController] Failed to create session')
      return response.status(500).json({
        error: 'Failed to create session',
      })
    }
  }

  async suggestions({ response }: HttpContext) {
    try {
      const suggestions = await this.chatService.getChatSuggestions()
      return response.status(200).json({ suggestions })
    } catch (error) {
      logger.error({ err: error }, '[ChatsController] Failed to get suggestions')
      return response.status(500).json({
        error: 'Failed to get suggestions',
      })
    }
  }

  async update({ params, request, response }: HttpContext) {
    const data = await request.validateUsing(updateSessionSchema)
    const session = await this.findSession(params.id)
    if (!session) {
      return response.status(404).json({ error: 'Session not found' })
    }
    try {
      return await this.chatService.updateSession(session.id, data)
    } catch (error) {
      logger.error({ err: error }, '[ChatsController] Failed to update session')
      return response.status(500).json({
        error: 'Failed to update session',
      })
    }
  }

  async destroy({ params, response }: HttpContext) {
    const session = await this.findSession(params.id)
    if (!session) {
      return response.status(404).json({ error: 'Session not found' })
    }
    try {
      await this.chatService.deleteSession(session.id)
      return response.status(204)
    } catch (error) {
      logger.error({ err: error }, '[ChatsController] Failed to delete session')
      return response.status(500).json({
        error: 'Failed to delete session',
      })
    }
  }

  async addMessage({ params, request, response }: HttpContext) {
    const data = await request.validateUsing(addMessageSchema)
    const session = await this.findSession(params.id)
    if (!session) {
      return response.status(404).json({ error: 'Session not found' })
    }
    try {
      const message = await this.chatService.addMessage(session.id, data.role, data.content)
      return response.status(201).json(message)
    } catch (error) {
      logger.error({ err: error }, '[ChatsController] Failed to add message')
      return response.status(500).json({
        error: 'Failed to add message',
      })
    }
  }

  async destroyAll({ response }: HttpContext) {
    try {
      const result = await this.chatService.deleteAllSessions()
      return response.status(200).json(result)
    } catch (error) {
      logger.error({ err: error }, '[ChatsController] Failed to delete all sessions')
      return response.status(500).json({
        error: 'Failed to delete all sessions',
      })
    }
  }
}
