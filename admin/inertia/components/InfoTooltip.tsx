import { IconInfoCircle } from '@tabler/icons-react'
import { useEffect, useId, useRef, useState } from 'react'

interface InfoTooltipProps {
  text: string
  className?: string
  /** Accessible name of the trigger; the tooltip text is its description. Defaults to
   * "More information:" and the start of the text, so triggers can be told apart. */
  label?: string
  // Which side of the icon the tooltip pops toward. Defaults to 'top' (existing behavior);
  // use 'bottom' when the icon sits near the top of the viewport so it isn't clipped.
  position?: 'top' | 'bottom'
  // Horizontal anchoring. 'center' (default) centers the bubble on the icon. Use 'left' near the
  // left edge so the bubble expands rightward, or 'right' near the right edge so it expands leftward.
  align?: 'center' | 'left' | 'right'
}

/** "More information:" and up to eight words of the first sentence. */
function labelFrom(text: string) {
  const firstSentence = text.trim().split(/[.!?](?:\s|$)/)[0]
  return `More information: ${firstSentence.split(/\s+/).slice(0, 8).join(' ')}`
}

export default function InfoTooltip({
  text,
  className = '',
  label,
  position = 'top',
  align = 'center',
}: InfoTooltipProps) {
  const [isVisible, setIsVisible] = useState(false)
  const isHovered = useRef(false)
  const tooltipId = useId()

  // Escape closes an open bubble wherever focus is, so a bubble opened by hover can be dismissed
  // too. Capture runs first, and preventDefault keeps an enclosing dialog open: Headless UI skips
  // a keydown whose default is already prevented.
  useEffect(() => {
    if (!isVisible) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setIsVisible(false)
    }
    window.addEventListener('keydown', closeOnEscape, true)
    return () => window.removeEventListener('keydown', closeOnEscape, true)
  }, [isVisible])

  // Hover is tracked on the wrapper, which holds the bubble, so the pointer can move onto the
  // bubble to read or select its text. A click there takes focus from the trigger, so blur leaves
  // a hovered bubble open.
  return (
    <span
      className={`relative inline-flex items-center ${className}`}
      onMouseEnter={() => {
        isHovered.current = true
        setIsVisible(true)
      }}
      onMouseLeave={() => {
        isHovered.current = false
        setIsVisible(false)
      }}
    >
      <button
        type="button"
        className="rounded-full text-ink-2 hover:text-accent-ink transition-colors p-0.5 focus-visible:focus-ring"
        onFocus={() => setIsVisible(true)}
        onBlur={() => {
          if (!isHovered.current) setIsVisible(false)
        }}
        onClick={() => setIsVisible(true)}
        aria-label={label ?? labelFrom(text)}
        aria-describedby={tooltipId}
      >
        <IconInfoCircle className="w-4 h-4" aria-hidden="true" />
      </button>
      {/* Always rendered so aria-describedby resolves; hidden until hover or focus. Padding, not
          margin, spaces it from the icon, so the gap still counts as hovering the wrapper. */}
      <div
        hidden={!isVisible}
        className={`absolute z-50 ${position === 'bottom' ? 'top-full pt-2' : 'bottom-full pb-2'} ${
          align === 'left' ? 'left-0' : align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'
        }`}
      >
        <div
          id={tooltipId}
          role="tooltip"
          className={`relative bg-tooltip-bg text-tooltip-fg text-xs rounded-lg px-3 py-2 whitespace-normal shadow-lg ${
            align === 'center' ? 'max-w-xs' : 'w-64'
          }`}
        >
          {text}
          <div
            className={`absolute border-4 border-transparent ${
              position === 'bottom'
                ? 'bottom-full border-b-tooltip-bg'
                : 'top-full border-t-tooltip-bg'
            } ${
              align === 'left'
                ? 'left-3'
                : align === 'right'
                  ? 'right-3'
                  : 'left-1/2 -translate-x-1/2'
            }`}
          />
        </div>
      </div>
    </span>
  )
}
