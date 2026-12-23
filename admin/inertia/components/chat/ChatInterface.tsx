import { IconPhoto, IconSend, IconWand, IconX } from '@tabler/icons-react'
import { useState, useRef, useEffect } from 'react'
import classNames from '~/lib/classNames'
import { scrollBehavior } from '~/lib/motion'
import { ChatImageAttachment, ChatMessage } from '../../../types/chat'
import type { ModelVisionCapability } from '../../../types/ollama'
import ChatMessageBubble from './ChatMessageBubble'
import ChatAssistantAvatar from './ChatAssistantAvatar'
import BouncingDots from '../BouncingDots'
import { usePage } from '@inertiajs/react'
import InfoTooltip from '../InfoTooltip'
import { visionAttachmentGuidance } from '../../lib/vision_guidance'
import { useNotifications } from '~/context/NotificationContext'
import { replyActivity } from './reply_state'

interface ChatInterfaceProps {
  messages: ChatMessage[]
  /** Changes when the transcript is replaced rather than extended; remounts the live log. */
  transcriptKey?: number
  onSendMessage: (message: string, images: ChatImageAttachment[]) => void
  visionCapability: ModelVisionCapability
  isLoading?: boolean
  chatSuggestions?: string[]
  chatSuggestionsEnabled?: boolean
  chatSuggestionsLoading?: boolean
}

// Sent as an ordinary turn, so it goes through retrieval, budgeting and
// persistence like any other message. The cut-off answer is the newest turn in
// history, which the budget keeps first.
const CONTINUE_PROMPT = 'Continue exactly where you left off. Do not repeat what you already wrote.'

const MAX_VISION_IMAGES = 4
const MAX_VISION_IMAGE_BYTES = 8 * 1024 * 1024
const SUPPORTED_VISION_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export default function ChatInterface({
  messages,
  transcriptKey,
  onSendMessage,
  visionCapability,
  isLoading = false,
  chatSuggestions = [],
  chatSuggestionsEnabled = false,
  chatSuggestionsLoading = false,
}: ChatInterfaceProps) {
  const { aiAssistantName } = usePage<{ aiAssistantName: string }>().props
  const { addNotification } = useNotifications()
  const [input, setInput] = useState('')
  const [images, setImages] = useState<ChatImageAttachment[]>([])
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const previewUrlsRef = useRef<Set<string>>(new Set())

  useEffect(
    () => () => {
      previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      previewUrlsRef.current.clear()
    },
    []
  )

  useEffect(() => {
    if (visionCapability !== 'unsupported') return
    setImages((current) => {
      current.forEach((image) => {
        URL.revokeObjectURL(image.previewUrl)
        previewUrlsRef.current.delete(image.previewUrl)
      })
      return []
    })
  }, [visionCapability])

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: scrollBehavior() })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if ((input.trim() || images.length > 0) && !isLoading) {
      onSendMessage(input.trim() || 'Describe the attached image.', images)
      setInput('')
      setImages([])
      if (imageInputRef.current) imageInputRef.current.value = ''
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto'
      }
    }
  }

  const handleImageSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (selected.length === 0) return

    const availableSlots = MAX_VISION_IMAGES - images.length
    if (availableSlots <= 0) {
      addNotification({ type: 'error', message: `You can attach up to ${MAX_VISION_IMAGES} images.` })
      return
    }

    const attachments: ChatImageAttachment[] = []
    for (const file of selected.slice(0, availableSlots)) {
      if (!SUPPORTED_VISION_TYPES.has(file.type)) {
        addNotification({
          type: 'error',
          message: `${file.name} is not supported. Use JPEG, PNG, or WebP.`,
        })
        continue
      }
      if (file.size > MAX_VISION_IMAGE_BYTES) {
        addNotification({
          type: 'error',
          message: `${file.name} exceeds the 8 MB per-image limit.`,
        })
        continue
      }

      const previewUrl = URL.createObjectURL(file)
      previewUrlsRef.current.add(previewUrl)
      attachments.push({
        id: crypto.randomUUID(),
        name: file.name,
        file,
        previewUrl,
      })
    }

    if (selected.length > availableSlots) {
      addNotification({
        type: 'error',
        message: `Only the first ${availableSlots} selected image(s) were attached.`,
      })
    }
    setImages((current) => [...current, ...attachments])
  }

  const removeImage = (image: ChatImageAttachment) => {
    URL.revokeObjectURL(image.previewUrl)
    previewUrlsRef.current.delete(image.previewUrl)
    setImages((current) => current.filter((item) => item.id !== image.id))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit(e)
    }
  }

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value)
    // Auto-resize textarea
    e.target.style.height = 'auto'
    e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`
  }

  const activity = replyActivity(messages, isLoading)
  // While a reply runs, the box and the Send button refuse input without being disabled: a
  // disabled control drops keyboard focus to <body>. handleSubmit ignores a send while busy.
  const sendBlocked = (!input.trim() && images.length === 0) || isLoading

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-surface-primary shadow-sm">
      {/* The transcript is a live log: messages added to it are announced. It is
          remounted when the conversation is replaced (transcriptKey), because a fresh
          live region does not read out the content it starts with. It stays busy from
          the request until the reply is complete, so the reply is read once, whole,
          instead of its first words; the status below says what is happening meanwhile. */}
      <div
        key={transcriptKey}
        className="flex-1 overflow-y-auto px-6 py-4 space-y-6"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-busy={activity !== null}
      >
        {messages.length === 0 ? (
          // Not a message: loading the suggestions must not be read out unprompted.
          <div className="h-full flex items-center justify-center" aria-live="off">
            <div className="text-center max-w-md">
              <IconWand className="h-16 w-16 text-desert-green mx-auto mb-4 opacity-50" />
              <h3 className="text-lg font-medium text-text-primary mb-2">Start a conversation</h3>
              <p className="text-text-muted text-sm">
                Interact with your installed language models directly in Nomad.
              </p>
              {chatSuggestionsEnabled &&
                chatSuggestions &&
                chatSuggestions.length > 0 &&
                !chatSuggestionsLoading && (
                  <div className="mt-8">
                    <h4 className="text-sm font-medium text-text-secondary mb-2">Suggestions:</h4>
                    <div className="flex flex-col gap-2">
                      {chatSuggestions.map((suggestion, index) => (
                        <button
                          key={index}
                          type="button"
                          onClick={() => {
                            setInput(suggestion)
                            // Focus the textarea after setting input
                            setTimeout(() => {
                              textareaRef.current?.focus()
                            }, 0)
                          }}
                          className="px-4 py-2 bg-surface-2 hover:bg-accent-soft rounded-lg text-sm text-ink transition-[color,background-color] focus-visible:focus-ring"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              {/* Display bouncing dots while loading suggestions */}
              {chatSuggestionsEnabled && chatSuggestionsLoading && (
                <BouncingDots text="Thinking" containerClassName="mt-8" />
              )}
              {!chatSuggestionsEnabled && (
                <div className="mt-8 text-sm text-text-muted">
                  Need some inspiration? Enable chat suggestions in settings to get started with
                  example prompts.
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {messages.map((message, idx) => (
              <div
                key={message.id}
                className={classNames(
                  'flex gap-4',
                  message.role === 'user' ? 'justify-end' : 'justify-start'
                )}
              >
                {message.role === 'assistant' && <ChatAssistantAvatar />}
                <ChatMessageBubble
                  message={message}
                  onContinue={
                    idx === messages.length - 1 && !isLoading
                      ? () => onSendMessage(CONTINUE_PROMPT, [])
                      : undefined
                  }
                />
              </div>
            ))}
            {/* Loading/thinking indicator */}
            {isLoading && (
              <div className="flex gap-4 justify-start">
                <ChatAssistantAvatar />
                <div className="max-w-[85%] sm:max-w-[70%] rounded-lg px-4 py-3 bg-surface-secondary text-text-primary">
                  <BouncingDots text="Thinking" />
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </>
        )}
      </div>
      {/* Present from the start and outside the busy log, so its changes are announced. */}
      <p role="status" className="sr-only">
        {activity ? `${aiAssistantName} is ${activity}` : ''}
      </p>
      <div className="border-t border-border-subtle bg-surface-primary px-6 py-4 flex-shrink-0 min-h-[90px]">
        {images.length > 0 && (
          <ul className="mb-3 flex flex-wrap gap-3" aria-label="Attached images">
            {images.map((image) => (
              <li
                key={image.id}
                className="relative h-20 w-20 overflow-hidden rounded-lg border border-border-default bg-surface-secondary"
              >
                <img src={image.previewUrl} alt={image.name} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => removeImage(image)}
                  className="absolute right-1 top-1 rounded-full bg-surface-primary/90 p-1 text-text-primary hover:bg-surface-primary"
                  aria-label={`Remove ${image.name}`}
                  disabled={isLoading}
                >
                  <IconX className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={handleSubmit} className="flex gap-3 items-end">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={handleImageSelection}
          />
          <div className="mb-2 flex items-center">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={
                isLoading ||
                images.length >= MAX_VISION_IMAGES ||
                visionCapability === 'unsupported'
              }
              className={classNames(
                'p-3 rounded-lg transition-[color,background-color] flex-shrink-0 focus-visible:focus-ring',
                isLoading ||
                  images.length >= MAX_VISION_IMAGES ||
                  visionCapability === 'unsupported'
                  ? 'bg-border-default text-text-muted cursor-not-allowed'
                  : 'border border-border-default text-text-secondary hover:bg-surface-secondary'
              )}
              aria-label="Attach images"
            >
              <IconPhoto className="h-6 w-6" aria-hidden="true" />
            </button>
            {visionCapability !== 'supported' && (
              <InfoTooltip
                position="top"
                align="left"
                text={
                  visionAttachmentGuidance(visionCapability)
                }
              />
            )}
          </div>
          <div className="flex-1 relative">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={handleInput}
              onKeyDown={handleKeyDown}
              aria-label={`Message to ${aiAssistantName}`}
              placeholder={`Type your message to ${aiAssistantName}... (Shift+Enter for new line)`}
              className="w-full resize-none rounded-lg border border-line-strong px-4 py-3 pr-12 focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring read-only:bg-surface-secondary read-only:text-text-muted"
              rows={1}
              readOnly={isLoading}
              style={{ maxHeight: '200px' }}
            />
          </div>
          <button
            type="submit"
            aria-label="Send message"
            aria-disabled={sendBlocked || undefined}
            aria-busy={isLoading || undefined}
            className={classNames(
              'p-3 rounded-lg transition-[color,background-color] duration-200 flex-shrink-0 mb-2 focus-visible:focus-ring',
              sendBlocked
                ? 'bg-border-default text-text-muted cursor-not-allowed'
                : 'bg-desert-green text-white hover:bg-desert-green/90'
            )}
          >
            {isLoading ? (
              <div
                className="h-6 w-6 border-2 border-current border-t-transparent rounded-full animate-spin"
                aria-hidden="true"
              />
            ) : (
              <IconSend className="h-6 w-6" aria-hidden="true" />
            )}
          </button>
        </form>
        <p className="mt-2 text-xs text-text-muted" aria-live="polite">
          {visionAttachmentGuidance(visionCapability)}
        </p>
      </div>
    </div>
  )
}
