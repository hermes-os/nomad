import { useState, useCallback, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import ChatSidebar from './ChatSidebar'
import ChatInterface from './ChatInterface'
import KbPolicyPromptBanner from './KbPolicyPromptBanner'
import StyledModal from '../StyledModal'
import api from '~/lib/api'
import { formatBytes } from '~/lib/util'
import { useModals } from '~/context/ModalContext'
import { useNotifications } from '~/context/NotificationContext'
import { ChatImageAttachment, ChatMessage } from '../../../types/chat'
import type { NomadInstalledModel } from '../../../types/ollama'
import classNames from '~/lib/classNames'
import { IconMenu2, IconX } from '@tabler/icons-react'
import { useSystemSetting } from '~/hooks/useSystemSetting'
import Switch from '~/components/inputs/Switch'
import InfoTooltip from '~/components/InfoTooltip'
import { abortActiveStream, clearStreamIfCurrent } from './stream_abort'
import { finishReply } from './reply_state'
import { modelNamesKey, readThinkingOverrides, thinkingStorageKey } from './thinking_overrides'
import { useKnowledgeCollections } from './knowledge_collections'
import { refusalToast } from '~/components/updates/save_settings'
import { drawerEscapeListener } from './escape_drawer'

// Stable fallback for the models query without data. A fresh `[]` default on every
// render would make every effect keyed on the list re-run forever while the backend
// is unreachable or still loading.
const NO_MODELS: NomadInstalledModel[] = []

interface ChatProps {
  enabled: boolean
  isInModal?: boolean
  onClose?: () => void
  suggestionsEnabled?: boolean
  streamingEnabled?: boolean
}

export default function Chat({
  enabled,
  isInModal,
  onClose,
  suggestionsEnabled = false,
  streamingEnabled = true,
}: ChatProps) {
  const queryClient = useQueryClient()
  const { openModal, closeAllModals } = useModals()
  const { addNotification } = useNotifications()
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  // Bumped whenever the transcript is replaced rather than extended (a session opened
  // from the sidebar, a new chat, a model switch, clearing history), in the same
  // render as the new messages. ChatInterface remounts its live log on it, so a
  // loaded conversation is the region's initial content and is not read out.
  const [transcriptKey, setTranscriptKey] = useState(0)
  const replaceMessages = useCallback((next: ChatMessage[]) => {
    setMessages(next)
    setTranscriptKey((key) => key + 1)
  }, [])
  const [selectedModel, setSelectedModel] = useState<string>('')
  const [collectionFilter, setCollectionFilter] = useState<string>('')
  const [pendingModelSwitch, setPendingModelSwitch] = useState<string | null>(null)
  const pageLoadNormalizedRef = useRef(false)
  const [isStreamingResponse, setIsStreamingResponse] = useState(false)
  // True while the first message of a new chat waits for its session. Send counts as busy
  // meanwhile, or a second message would start a second session without the first one.
  const [isStartingSession, setIsStartingSession] = useState(false)
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const drawerOpenerRef = useRef<HTMLButtonElement>(null)
  const drawerWasOpenRef = useRef(false)
  const streamAbortRef = useRef<AbortController | null>(null)

  const abortCurrentStream = useCallback(() => {
    abortActiveStream(streamAbortRef)
  }, [])

  useEffect(() => () => abortCurrentStream(), [abortCurrentStream])

  useEffect(() => {
    if (!enabled) {
      abortCurrentStream()
      setIsStreamingResponse(false)
    }
  }, [enabled, abortCurrentStream])

  useEffect(() => {
    if (!isMobileSidebarOpen) return
    // A dialog opened over the chat handles its own Escape; the drawer stays as it was.
    // Capture, and preventDefault, so ChatModal's dialog (Headless UI skips a prevented keydown)
    // stays open while the drawer closes.
    const closeOnEscape = drawerEscapeListener(
      () => rootRef.current,
      () => setIsMobileSidebarOpen(false)
    )
    window.addEventListener('keydown', closeOnEscape, true)
    // The drawer exists only below md; widening the window past it closes the drawer, so the
    // main column is never left inert beside a static sidebar.
    const wide = window.matchMedia('(min-width: 768px)')
    const closeWhenWide = () => wide.matches && setIsMobileSidebarOpen(false)
    wide.addEventListener('change', closeWhenWide)
    return () => {
      window.removeEventListener('keydown', closeOnEscape, true)
      wide.removeEventListener('change', closeWhenWide)
    }
  }, [isMobileSidebarOpen])

  // The opener sits under the drawer's backdrop, so focus moves into the drawer as it opens, and
  // back to the opener as it closes.
  useEffect(() => {
    if (isMobileSidebarOpen) {
      rootRef.current?.querySelector<HTMLElement>('#chat-sidebar button')?.focus()
    } else if (drawerWasOpenRef.current) {
      drawerOpenerRef.current?.focus()
    }
    drawerWasOpenRef.current = isMobileSidebarOpen
  }, [isMobileSidebarOpen])

  // Fetch all sessions
  const { data: sessions = [] } = useQuery({
    queryKey: ['chatSessions'],
    queryFn: () => api.getChatSessions(),
    enabled,
    select: (data) =>
      data?.map((s) => ({
        id: s.id,
        title: s.title,
        model: s.model || undefined,
        timestamp: new Date(s.timestamp),
        lastMessage: s.lastMessage || undefined,
      })) || [],
  })

  const activeSession = sessions.find((s) => s.id === activeSessionId)

  const { data: lastModelSetting } = useSystemSetting({ key: 'chat.lastModel', enabled })
  const { data: remoteOllamaUrlSetting } = useSystemSetting({ key: 'ai.remoteOllamaUrl', enabled })
  const { data: autoThinkingSetting } = useSystemSetting({ key: 'ai.autoThinking', enabled })
  // Global default for models the user hasn't explicitly toggled. Coerce defensively — KV
  // booleans have historically round-tripped as strings.
  const autoThinkingDefault =
    autoThinkingSetting?.value === true || autoThinkingSetting?.value === 'true'

  // Knowledge base retrieval, shared with AI Assistant settings (same KV key).
  // Unset means on, so coerce off the negative — an absent value must not read
  // as false.
  const { data: ragEnabledSetting } = useSystemSetting({ key: 'rag.enabled', enabled })
  const ragEnabled = !(ragEnabledSetting?.value === false || ragEnabledSetting?.value === 'false')

  const ragEnabledMutation = useMutation({
    mutationFn: async (value: boolean) => await api.updateSetting('rag.enabled', value),
    // Flip the switch immediately rather than after the round-trip, and roll
    // back if the write fails. A refusal throws the server's reason; any other
    // failure resolves after api.ts's own error toast, and the refetch in
    // onSettled restores the switch.
    onMutate: async (value: boolean) => {
      await queryClient.cancelQueries({ queryKey: ['system-setting', 'rag.enabled'] })
      const previous = queryClient.getQueryData(['system-setting', 'rag.enabled'])
      queryClient.setQueryData(['system-setting', 'rag.enabled'], {
        key: 'rag.enabled',
        value,
      })
      return { previous }
    },
    onError: (error, _value, context) => {
      queryClient.setQueryData(['system-setting', 'rag.enabled'], context?.previous)
      addNotification({
        type: 'error',
        message: refusalToast('Could not change the Knowledge Base setting.', error.message),
      })
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['system-setting', 'rag.enabled'] })
    },
  })

  const { data: remoteStatus } = useQuery({
    queryKey: ['remoteOllamaStatus'],
    queryFn: () => api.getRemoteOllamaStatus(),
    enabled: enabled && !!remoteOllamaUrlSetting?.value,
    refetchInterval: 15000,
  })

  const { data: installedModels = NO_MODELS, isLoading: isLoadingModels } = useQuery({
    queryKey: ['installedModels'],
    // A failed request resolves to undefined (catchInternal), which TanStack rejects as
    // query data; fall back to an empty list so the query settles.
    queryFn: async () => (await api.getInstalledModels()) ?? [],
    enabled,
  })

  const { collections: knownCollections } = useKnowledgeCollections()

  // Per-model thinking overrides, remembered client-side (localStorage, keyed by model name).
  // An entry here means the user explicitly toggled thinking for that model; absent means fall
  // back to the global default (ai.autoThinking). Seeded from localStorage when the set of
  // installed models changes (keyed on the names, so a refetch of the same list is a no-op).
  const installedModelNames = modelNamesKey(installedModels)
  const [thinkingOverrides, setThinkingOverrides] = useState<Record<string, boolean>>({})
  useEffect(() => {
    setThinkingOverrides(readThinkingOverrides(installedModels, () => globalThis.localStorage))
  }, [installedModelNames])

  const selectedModelSupportsThinking =
    installedModels.find((m) => m.name === selectedModel)?.thinking === true
  const selectedModelVisionCapability =
    installedModels.find((m) => m.name === selectedModel)?.vision ?? 'unknown'

  // Effective thinking preference for a model: explicit override wins, else the global default.
  const effectiveThinking = useCallback(
    (model: string): boolean =>
      model in thinkingOverrides ? thinkingOverrides[model] : autoThinkingDefault,
    [thinkingOverrides, autoThinkingDefault]
  )

  const setModelThinking = useCallback((model: string, value: boolean) => {
    setThinkingOverrides((prev) => ({ ...prev, [model]: value }))
    try {
      localStorage.setItem(thinkingStorageKey(model), String(value))
    } catch { }
  }, [])

  const { data: chatSuggestions, isLoading: chatSuggestionsLoading } = useQuery<string[]>({
    queryKey: ['chatSuggestions'],
    queryFn: async ({ signal }) => {
      const res = await api.getChatSuggestions(signal)
      return res ?? []
    },
    enabled: suggestionsEnabled && !activeSessionId,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  })

  const deleteAllSessionsMutation = useMutation({
    mutationFn: () => api.deleteAllChatSessions(),
    onSuccess: () => {
      abortCurrentStream()
      setIsStreamingResponse(false)
      queryClient.invalidateQueries({ queryKey: ['chatSessions'] })
      setActiveSessionId(null)
      replaceMessages([])
      closeAllModals()
    },
  })

  const chatMutation = useMutation({
    mutationFn: (request: {
      model: string
      messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
      images?: File[]
      sessionId?: number
      think?: boolean
      collection?: string
    }) => api.sendChatMessage({ ...request, stream: false }),
    onSuccess: async (data) => {
      if (!data || !activeSessionId) {
        throw new Error('No response from Ollama')
      }

      // Add assistant message
      const assistantMessage: ChatMessage = {
        id: `msg-${Date.now()}-assistant`,
        role: 'assistant',
        content: data.message?.content || 'Sorry, I could not generate a response.',
        timestamp: new Date(),
        truncated: data.done_reason === 'length',
      }

      setMessages((prev) => [...prev, assistantMessage])

      // Refresh sessions to pick up backend-persisted messages and title
      queryClient.invalidateQueries({ queryKey: ['chatSessions'] })
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ['chatSessions'] }), 3000)
    },
    onError: (error) => {
      console.error('Error sending message:', error)
      const errorMessage: ChatMessage = {
        id: `msg-${Date.now()}-error`,
        role: 'assistant',
        content: 'Sorry, there was an error processing your request. Please try again.',
        timestamp: new Date(),
      }
      setMessages((prev) => [...prev, errorMessage])
    },
  })

  // Set default model: prefer last used model, fall back to first installed if last model not available
  useEffect(() => {
    if (installedModels.length > 0 && !selectedModel) {
      const lastModel = lastModelSetting?.value as string | undefined
      if (lastModel && installedModels.some((m) => m.name === lastModel)) {
        setSelectedModel(lastModel)
      } else {
        setSelectedModel(installedModels[0].name)
      }
    }
  }, [installedModels, selectedModel, lastModelSetting])

  // Persist model selection. A refusal only means the next chat starts on another model.
  useEffect(() => {
    if (selectedModel) {
      api.updateSetting('chat.lastModel', selectedModel).catch((error) => {
        console.warn('Could not remember the chat model:', error)
      })
    }
  }, [selectedModel])

  // Page-load normalization: enforce the "one chat model at a time" invariant
  // when the chat page first mounts. Anything stacked from a prior session
  // gets `keep_alive: 0` so it can be evicted; the embedding model is exempt
  // server-side. We wait for `selectedModel` to be populated by the
  // first-installed / lastModel effect so the request has a target to preserve.
  useEffect(() => {
    if (!enabled) return
    if (!selectedModel) return
    if (pageLoadNormalizedRef.current) return
    pageLoadNormalizedRef.current = true
    api.unloadChatModels(selectedModel).catch((err) => {
      console.warn('Failed to normalize loaded models on chat-page mount:', err)
    })
  }, [enabled, selectedModel])

  const handleUserSelectedModel = useCallback(
    (newModel: string) => {
      if (newModel === selectedModel) return
      // No active chat session yet → no conversation to lose, no popup needed.
      // Just update the dropdown silently; the next "New Chat" will use it.
      if (!activeSessionId) {
        setSelectedModel(newModel)
        return
      }
      // Active session: defer the actual model swap until the user confirms.
      // Setting `pendingModelSwitch` drives the dropdown's effective value
      // *and* opens the confirm modal — clearing it on cancel reverts the
      // visible selection without us having to touch `selectedModel`.
      setPendingModelSwitch(newModel)
    },
    [selectedModel, activeSessionId]
  )

  const handleConfirmModelSwitch = useCallback(async () => {
    const newModel = pendingModelSwitch
    if (!newModel) return
    // Best-effort unload of the previously-active chat model. Fire-and-forget:
    // Ollama queues the eviction until the runner is idle, so an in-flight
    // request on the old model finishes cleanly. We don't await this before
    // clearing the session — UI responsiveness wins over housekeeping.
    api.unloadChatModels(newModel).catch((err) => {
      console.warn('Failed to unload previous chat model:', err)
    })
    abortCurrentStream()
    setIsStreamingResponse(false)
    setSelectedModel(newModel)
    setPendingModelSwitch(null)
    // Clear the active session and messages — the next user message will
    // lazily create a new session via the existing handleSendMessage path,
    // which already calls api.createChatSession with `selectedModel`.
    setActiveSessionId(null)
    replaceMessages([])
  }, [pendingModelSwitch, abortCurrentStream, replaceMessages])

  const handleCancelModelSwitch = useCallback(() => {
    setPendingModelSwitch(null)
  }, [])

  const handleNewChat = useCallback(() => {
    // Just clear the active session and messages - don't create a session yet
    abortCurrentStream()
    setIsStreamingResponse(false)
    setActiveSessionId(null)
    replaceMessages([])
  }, [abortCurrentStream, replaceMessages])

  const handleClearHistory = useCallback(() => {
    openModal(
      <StyledModal
        title="Clear All Chat History?"
        onConfirm={() => deleteAllSessionsMutation.mutate()}
        onCancel={closeAllModals}
        open={true}
        confirmText="Clear All"
        cancelText="Cancel"
        confirmVariant="danger"
      >
        <p className="text-text-primary">
          Are you sure you want to delete all chat sessions? This action cannot be undone and all
          conversations will be permanently deleted.
        </p>
      </StyledModal>,
      'confirm-clear-history-modal'
    )
  }, [openModal, closeAllModals, deleteAllSessionsMutation])

  const handleSessionSelect = useCallback(
    async (sessionId: string) => {
      // Cancel any ongoing suggestions fetch
      queryClient.cancelQueries({ queryKey: ['chatSuggestions'] })
      abortCurrentStream()
      setIsStreamingResponse(false)

      setActiveSessionId(sessionId)
      // Load messages for this session
      const sessionData = await api.getChatSession(sessionId)
      if (sessionData?.messages) {
        replaceMessages(
          sessionData.messages.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            timestamp: new Date(m.timestamp),
            sources: m.sources,
          }))
        )
      } else {
        replaceMessages([])
      }

      // Set the model to match the session's model if it exists and is available
      if (sessionData?.model) {
        setSelectedModel(sessionData.model)
      }

      // Enforce the one-chat-model-at-a-time invariant: ask the backend to
      // unload anything that isn't the target session's model. Fire-and-forget;
      // this is housekeeping. Note we pass the *session's* model here rather
      // than reading `selectedModel`, because setSelectedModel above is async
      // and the effect-driven page-load normalize wouldn't catch a sidebar
      // click after the first render.
      const targetModel = sessionData?.model ?? selectedModel ?? null
      api.unloadChatModels(targetModel).catch((err) => {
        console.warn('Failed to unload non-target chat models on session switch:', err)
      })
    },
    [installedModels, queryClient, selectedModel, abortCurrentStream, replaceMessages]
  )

  const handleSendMessage = useCallback(
    async (content: string, images: ChatImageAttachment[] = []) => {
      let sessionId = activeSessionId

      // Render the user's message before anything can await (#1211). Creating the
      // session used to come first, so on a slow or stalled request the message the
      // user just sent simply did not appear, with no spinner and nothing to retry.
      const userMessage: ChatMessage = {
        id: `msg-${Date.now()}`,
        role: 'user',
        content,
        images,
        timestamp: new Date(),
      }

      setMessages((prev) => [...prev, userMessage])

      // Create a new session if none exists
      if (!sessionId) {
        let newSession: Awaited<ReturnType<typeof api.createChatSession>> | undefined
        setIsStartingSession(true)
        try {
          newSession = await api.createChatSession('New Chat', selectedModel)
        } catch {
          newSession = undefined
        }
        setIsStartingSession(false)

        if (!newSession) {
          // Previously a bare `return`: the message was never rendered and no error
          // was shown either, so a failed session creation looked like the app
          // ignoring the user. Surface it the same way a failed response is surfaced.
          setMessages((prev) => [
            ...prev,
            {
              id: `msg-${Date.now()}-error`,
              role: 'assistant',
              content: 'Sorry, there was an error starting this chat. Please try again.',
              timestamp: new Date(),
            },
          ])
          return
        }

        sessionId = newSession.id
        setActiveSessionId(sessionId)
        queryClient.invalidateQueries({ queryKey: ['chatSessions'] })
      }

      const chatMessages = [
        ...messages.map((m) => ({ role: m.role, content: m.content })),
        { role: 'user' as const, content },
      ]

      abortCurrentStream()

      if (streamingEnabled !== false) {
        // Streaming path
        const abortController = new AbortController()
        streamAbortRef.current = abortController

        setIsStreamingResponse(true)

        const assistantMsgId = `msg-${Date.now()}-assistant`
        let isFirstChunk = true
        let fullContent = ''
        let thinkingContent = ''
        let isThinkingPhase = true
        let thinkingStartTime: number | null = null
        let thinkingDuration: number | null = null

        try {
          await api.streamChatMessage(
            {
              model: selectedModel || 'llama3.2',
              messages: chatMessages,
              stream: true,
              sessionId: sessionId ? Number(sessionId) : undefined, think: effectiveThinking(selectedModel),
              collection: collectionFilter || undefined,
              images: images.map((image) => image.file),
            },
            (chunkContent, chunkThinking, done) => {
              if (chunkThinking.length > 0 && thinkingStartTime === null) {
                thinkingStartTime = Date.now()
              }
              if (isFirstChunk) {
                isFirstChunk = false
                setIsStreamingResponse(false)
                setMessages((prev) => [
                  ...prev,
                  {
                    id: assistantMsgId,
                    role: 'assistant',
                    content: chunkContent,
                    thinking: chunkThinking,
                    timestamp: new Date(),
                    isStreaming: true,
                    isThinking: chunkThinking.length > 0 && chunkContent.length === 0,
                    thinkingDuration: undefined,
                  },
                ])
              } else {
                if (isThinkingPhase && chunkContent.length > 0) {
                  isThinkingPhase = false
                  if (thinkingStartTime !== null) {
                    thinkingDuration = Math.max(
                      1,
                      Math.round((Date.now() - thinkingStartTime) / 1000)
                    )
                  }
                }
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId
                      ? {
                        ...m,
                        content: m.content + chunkContent,
                        thinking: (m.thinking ?? '') + chunkThinking,
                        isStreaming: !done,
                        isThinking: isThinkingPhase,
                        thinkingDuration: thinkingDuration ?? undefined,
                      }
                      : m
                  )
                )
              }
              fullContent += chunkContent
              thinkingContent += chunkThinking
            },
            abortController.signal,
            (sources) => {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantMsgId ? { ...m, sources } : m))
              )
            },
            (reason) => {
              if (reason !== 'length') return
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantMsgId ? { ...m, truncated: true } : m))
              )
            }
          )
        } catch (error: any) {
          if (error?.name !== 'AbortError') {
            setMessages((prev) => {
              const hasAssistantMsg = prev.some((m) => m.id === assistantMsgId)
              if (hasAssistantMsg) {
                return prev.map((m) => (m.id === assistantMsgId ? { ...m, isStreaming: false } : m))
              }
              return [
                ...prev,
                {
                  id: assistantMsgId,
                  role: 'assistant',
                  content:
                    error instanceof Error
                      ? error.message
                      : 'Sorry, there was an error processing your request. Please try again.',
                  timestamp: new Date(),
                },
              ]
            })
          }
        } finally {
          if (clearStreamIfCurrent(streamAbortRef, abortController)) {
            setIsStreamingResponse(false)
          }
        }

        // However the stream ended, drop the reply's cursor and live reasoning box; this
        // also ends the transcript's busy state. Used to run only when answer text had
        // arrived, so a reply aborted while reasoning kept both for good.
        setMessages((prev) => finishReply(prev, assistantMsgId))

        if (fullContent && sessionId) {
          // Refresh sessions to pick up backend-persisted messages and title
          queryClient.invalidateQueries({ queryKey: ['chatSessions'] })
          setTimeout(() => queryClient.invalidateQueries({ queryKey: ['chatSessions'] }), 3000)
        }
      } else {
        // Non-streaming (legacy) path
        chatMutation.mutate({
          model: selectedModel || 'llama3.2',
          messages: chatMessages,
          sessionId: sessionId ? Number(sessionId) : undefined,
          think: effectiveThinking(selectedModel),
          collection: collectionFilter || undefined,
          images: images.map((image) => image.file),
        })
      }
    },
    [activeSessionId, messages, selectedModel, collectionFilter, chatMutation, queryClient, streamingEnabled, effectiveThinking, abortCurrentStream]
  )

  return (
    <>
      {pendingModelSwitch && (
        <StyledModal
          title={`Switch to ${pendingModelSwitch}?`}
          onConfirm={handleConfirmModelSwitch}
          onCancel={handleCancelModelSwitch}
          open={true}
          confirmText="Switch & New Chat"
          cancelText="Cancel"
          confirmVariant="primary"
        >
          <p className="text-text-primary">
            Switching to <strong>{pendingModelSwitch}</strong> will start a new chat. Your current
            conversation stays available in the sidebar.
          </p>
        </StyledModal>
      )}
      <div
        ref={rootRef}
        className={classNames(
          'flex border border-border-subtle overflow-hidden shadow-sm w-full',
          isInModal ? 'h-full rounded-lg' : 'h-screen'
        )}
      >
        <ChatSidebar
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSessionSelect={handleSessionSelect}
          onNewChat={handleNewChat}
          onClearHistory={handleClearHistory}
          isInModal={isInModal}
          isMobileOpen={isMobileSidebarOpen}
          onMobileClose={() => setIsMobileSidebarOpen(false)}
        />
        {isMobileSidebarOpen && (
          <button
            type="button"
            aria-label="Close conversation sidebar"
            className="fixed inset-0 z-40 bg-black/40 md:hidden focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-focus-ring"
            onClick={() => setIsMobileSidebarOpen(false)}
          />
        )}
        {/* Inert under the open drawer, so Tab stays in the drawer and its backdrop. */}
        <div className="flex-1 flex flex-col min-h-0 min-w-0" inert={isMobileSidebarOpen || undefined}>
          <KbPolicyPromptBanner />
          {/* 75px tall on one row, level with the sidebar header. When the controls do not fit
              beside the title they wrap under it, onto as many rows as they need, instead of
              shrinking; the close button stays in the title row. */}
          <div className="px-3 sm:px-6 py-[15px] border-b border-border-subtle bg-surface-secondary flex items-start gap-2 flex-shrink-0">
            <div className="flex flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0 min-h-11">
                <button
                  ref={drawerOpenerRef}
                  type="button"
                  className="rounded-lg p-2.5 hover:bg-surface-primary focus-visible:focus-ring md:hidden"
                  aria-label="Open conversation sidebar"
                  aria-controls="chat-sidebar"
                  aria-expanded={isMobileSidebarOpen}
                  onClick={() => setIsMobileSidebarOpen(true)}
                >
                  <IconMenu2 className="h-6 w-6 text-text-muted" aria-hidden="true" />
                </button>
                <h2 className="text-lg font-semibold text-text-primary truncate">
                  {activeSession?.title || 'New Chat'}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-w-0">
                {remoteOllamaUrlSetting?.value && (
                  <span
                    className={classNames(
                      'text-xs rounded px-2 py-1 font-medium',
                      remoteStatus?.connected === false
                        ? 'text-danger-fg bg-danger-bg border border-danger-border'
                        : 'text-success-fg bg-success-bg border border-success-border'
                    )}
                  >
                    {remoteStatus?.connected === false ? 'Remote Disconnected' : 'Remote Connected'}
                  </span>
                )}
                {ragEnabled && (
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="collection-select"
                      className="text-sm text-text-secondary whitespace-nowrap"
                    >
                      Search in:
                    </label>
                    <select
                      id="collection-select"
                      value={collectionFilter}
                      onChange={(e) => setCollectionFilter(e.target.value)}
                      className="px-3 py-1.5 border border-line-strong rounded-lg text-sm focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring bg-surface-primary"
                    >
                      <option value="">All</option>
                      {knownCollections.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="flex items-center gap-2 min-w-0">
                  <label htmlFor="model-select" className="text-sm text-text-secondary">
                    Model:
                  </label>
                  {isLoadingModels ? (
                    <div className="text-sm text-text-muted">Loading models...</div>
                  ) : installedModels.length === 0 ? (
                    <div className="text-sm text-danger-fg">No models installed</div>
                  ) : (
                    <select
                      id="model-select"
                      value={pendingModelSwitch ?? selectedModel}
                      onChange={(e) => handleUserSelectedModel(e.target.value)}
                      className="min-w-28 max-w-full px-2 sm:px-3 py-1.5 border border-line-strong rounded-lg text-sm focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring bg-surface-primary"
                    >
                      {installedModels.map((model) => (
                        <option key={model.name} value={model.name}>
                          {model.name}
                          {model.size > 0 ? ` (${formatBytes(model.size)})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="flex items-center">
                  <span className="text-sm text-text-secondary select-none whitespace-nowrap">
                    Knowledge Base:
                  </span>
                  <InfoTooltip
                    position="bottom"
                    align="right"
                    text="When on, the assistant searches your knowledge base for relevant documents before answering. Turning this off is faster and lighter on hardware, which helps when your knowledge base is small or empty. This is the same setting as in AI Assistant settings."
                  />
                  <Switch
                    id="chat-rag-toggle"
                    ariaLabel="Knowledge Base"
                    checked={ragEnabled}
                    onChange={(v) => ragEnabledMutation.mutate(v)}
                  />
                </div>
                {selectedModelSupportsThinking && (
                  <div className="flex items-center">
                    <span className="text-sm text-text-secondary select-none whitespace-nowrap">
                      Thinking:
                    </span>
                    <InfoTooltip
                      position="bottom"
                      align="right"
                      text="When on, this model works through its reasoning before answering. Slower, but often better on tricky questions. Your choice is remembered for this model; the default for other models is set in AI Assistant settings."
                    />
                    <Switch
                      id="chat-thinking-toggle"
                      ariaLabel="Thinking"
                      checked={effectiveThinking(selectedModel)}
                      onChange={(v) => setModelThinking(selectedModel, v)}
                    />
                  </div>
                )}
              </div>
            </div>
            {isInModal && (
              <button
                type="button"
                aria-label="Close chat"
                onClick={() => {
                  if (onClose) {
                    onClose()
                  }
                }}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-surface-primary transition-[color,background-color] focus-visible:focus-ring"
              >
                <IconX className="h-6 w-6 text-text-muted" aria-hidden="true" />
              </button>
            )}
          </div>
          <ChatInterface
            messages={messages}
            transcriptKey={transcriptKey}
            onSendMessage={handleSendMessage}
            visionCapability={selectedModelVisionCapability}
            isLoading={isStreamingResponse || chatMutation.isPending || isStartingSession}
            chatSuggestions={chatSuggestions}
            chatSuggestionsEnabled={suggestionsEnabled}
            chatSuggestionsLoading={chatSuggestionsLoading}
          />
        </div>
      </div>
    </>
  )
}
