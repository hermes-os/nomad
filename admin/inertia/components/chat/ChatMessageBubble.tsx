import classNames from '~/lib/classNames'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ChatMessage } from '../../../types/chat'

export interface ChatMessageBubbleProps {
  message: ChatMessage
  // Offered on the latest answer when it was cut off at the length limit.
  onContinue?: () => void
}

export default function ChatMessageBubble({ message, onContinue }: ChatMessageBubbleProps) {
  return (
    <div
      className={classNames(
        'max-w-[70%] rounded-lg px-4 py-3',
        message.role === 'user' ? 'bg-accent text-on-accent' : 'bg-surface-2 text-ink'
      )}
    >
      {message.images && message.images.length > 0 && (
        <div className="mb-3 grid grid-cols-2 gap-2">
          {message.images.map((image) => (
            <img
              key={image.id}
              src={image.previewUrl}
              alt={image.name}
              className="max-h-64 w-full rounded-md bg-surface/20 object-contain"
            />
          ))}
        </div>
      )}
      {message.isThinking && message.thinking && (
        <div className="mb-3 rounded border border-warning-border bg-warning-bg px-3 py-2 text-xs">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-warning-fg">
            <span>Reasoning</span>
            <span className="h-1.5 w-1.5 rounded-full bg-warning-solid animate-pulse inline-block" />
          </div>
          <div className="prose prose-xs max-w-none text-ink-2 max-h-32 overflow-y-auto">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.thinking}</ReactMarkdown>
          </div>
        </div>
      )}
      {!message.isThinking && message.thinking && (
        <details className="mb-3 rounded border border-line bg-surface-2 text-xs">
          <summary className="cursor-pointer rounded px-3 py-2 font-medium text-ink-3 hover:text-ink select-none focus-visible:focus-ring">
            {message.thinkingDuration !== undefined
              ? `Thought for ${message.thinkingDuration}s`
              : 'Reasoning'}
          </summary>
          <div className="px-3 pb-3 prose prose-xs max-w-none text-ink-2 max-h-48 overflow-y-auto border-t border-line pt-2">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.thinking}</ReactMarkdown>
          </div>
        </details>
      )}
      <div
        className={classNames(
          'break-words',
          message.role === 'assistant' ? 'prose prose-sm max-w-none' : 'whitespace-pre-wrap'
        )}
      >
        {message.role === 'assistant' ? (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              code: ({ node, className, children, ...props }: any) => {
                const isInline = !className?.includes('language-')
                if (isInline) {
                  return (
                    <code
                      className="bg-code-surface text-code-ink px-2 py-0.5 rounded font-mono text-sm"
                      {...props}
                    >
                      {children}
                    </code>
                  )
                }
                return (
                  <code
                    className="block bg-code-surface text-code-ink p-3 rounded-lg overflow-x-auto font-mono text-sm my-2"
                    {...props}
                  >
                    {children}
                  </code>
                )
              },
              p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
              ul: ({ children }) => <ul className="list-disc pl-5 mb-2">{children}</ul>,
              ol: ({ children }) => <ol className="list-decimal pl-5 mb-2">{children}</ol>,
              li: ({ children }) => <li className="mb-1">{children}</li>,
              h1: ({ children }) => <h1 className="text-xl font-bold mb-2">{children}</h1>,
              h2: ({ children }) => <h2 className="text-lg font-bold mb-2">{children}</h2>,
              h3: ({ children }) => <h3 className="text-base font-bold mb-2">{children}</h3>,
              blockquote: ({ children }) => (
                <blockquote className="border-l-4 border-line-strong pl-4 italic my-2">
                  {children}
                </blockquote>
              ),
              a: ({ children, href }) => (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-sm text-link underline hover:text-ink focus-visible:focus-ring"
                >
                  {children}
                </a>
              ),
            }}
          >
            {message.content}
          </ReactMarkdown>
        ) : (
          message.content
        )}
        {message.isStreaming && (
          <span className="inline-block w-2 h-4 ml-1 bg-current animate-pulse" aria-hidden="true" />
        )}
      </div>
      {message.role === 'assistant' && message.truncated && !message.isStreaming && (
        <div
          className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-xs text-ink-2"
          role="status"
        >
          <span>This answer hit the length limit and was cut off.</span>
          {onContinue && (
            <button
              type="button"
              onClick={onContinue}
              className="rounded border border-line-strong px-2 py-0.5 font-medium text-accent-ink hover:bg-surface transition-[color,background-color] focus-visible:focus-ring"
            >
              Continue
            </button>
          )}
        </div>
      )}
      {message.role === 'assistant' && message.sources && message.sources.length > 0 && (
        <div className="mt-3 border-t border-line pt-2 text-xs text-ink">
          <div className="mb-1 font-medium">Sources</div>
          <ul className="space-y-0.5">
            {message.sources.map((src, idx) => (
              <li key={idx}>
                {src.title}
                {src.date && <span className="text-ink-2"> ({src.date})</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div
        className={classNames(
          'text-xs mt-2',
          message.role === 'user' ? 'text-on-accent/80' : 'text-ink-3'
        )}
      >
        {message.timestamp.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}
      </div>
    </div>
  )
}
