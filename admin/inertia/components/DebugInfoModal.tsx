import { useEffect, useState } from 'react'
import { IconBug, IconCopy, IconCheck } from '@tabler/icons-react'
import StyledModal from './StyledModal'
import api from '~/lib/api'

interface DebugInfoModalProps {
  open: boolean
  onClose: () => void
}

export default function DebugInfoModal({ open, onClose }: DebugInfoModalProps) {
  const [debugText, setDebugText] = useState('')
  const [loading, setLoading] = useState(false)
  // 'manual': neither the async clipboard API (unavailable over plain HTTP) nor the
  // execCommand fallback copied, so the text is left selected for a manual copy.
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle')

  useEffect(() => {
    if (!open) return

    setLoading(true)
    setCopyState('idle')

    api.getDebugInfo().then((text) => {
      if (text) {
        const browserLine = `Browser: ${navigator.userAgent}`
        setDebugText(text + '\n' + browserLine)
      } else {
        setDebugText('Failed to load debug info. Please try again.')
      }
      setLoading(false)
    }).catch(() => {
      setDebugText('Failed to load debug info. Please try again.')
      setLoading(false)
    })
  }, [open])

  const handleCopy = async () => {
    let copied = false
    try {
      await navigator.clipboard.writeText(debugText)
      copied = true
    } catch {
      // Fallback for insecure origins (plain HTTP on the LAN) and older browsers.
      const textarea = document.querySelector<HTMLTextAreaElement>('#debug-info-text')
      if (textarea) {
        textarea.focus()
        textarea.select()
        // iOS Safari ignores select() on a read-only textarea; set the range explicitly.
        textarea.setSelectionRange(0, textarea.value.length)
        try {
          copied = document.execCommand('copy')
        } catch {
          copied = false
        }
      }
    }
    setCopyState(copied ? 'copied' : 'manual')
    if (copied) setTimeout(() => setCopyState('idle'), 2000)
  }

  return (
    <StyledModal
      open={open}
      onClose={onClose}
      title="Debug Info"
      icon={<IconBug className="size-8 text-accent-ink" />}
      cancelText="Close"
      onCancel={onClose}
    >
      <p id="debug-info-note" className="text-sm text-ink-2 mb-3 text-left">
        This is non-sensitive system info you can share when reporting issues.
        No passwords, IPs, or API keys are included.
      </p>

      <textarea
        id="debug-info-text"
        readOnly
        aria-label="Debug info"
        aria-describedby="debug-info-note"
        value={loading ? 'Loading...' : debugText}
        rows={18}
        className="w-full font-mono text-xs text-ink bg-surface-2 border border-line-strong rounded-md p-3 resize-none focus-visible:focus-ring text-left"
      />

      <div className="mt-3 flex items-center justify-between">
        <button
          onClick={handleCopy}
          disabled={loading}
          type="button"
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-on-accent hover:bg-accent-hover transition-colors focus-visible:focus-ring disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-ink"
        >
          {copyState === 'copied' ? (
            <>
              <IconCheck className="size-4" />
              Copied!
            </>
          ) : copyState === 'manual' ? (
            <>
              <IconCopy className="size-4" />
              Text selected: press Ctrl/Cmd+C to copy
            </>
          ) : (
            <>
              <IconCopy className="size-4" />
              Copy to Clipboard
            </>
          )}
        </button>

        <a
          href="https://github.com/hermes-os/nomad/issues"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-6 items-center rounded-sm text-sm text-accent-ink underline underline-offset-2 hover:text-ink focus-visible:focus-ring"
        >
          Open a GitHub Issue
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
    </StyledModal>
  )
}
