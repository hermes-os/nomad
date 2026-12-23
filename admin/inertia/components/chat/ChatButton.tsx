import { IconMessages } from '@tabler/icons-react'

interface ChatButtonProps {
  onClick: () => void
  /** Called on hover and focus, so the chat code can start loading before the click. */
  onPrefetch?: () => void
}

/** The app bar's chat control. It sits in the bar, so it never covers page content. */
export default function ChatButton({ onClick, onPrefetch }: ChatButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={onPrefetch}
      onFocus={onPrefetch}
      className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring"
      aria-label="Open chat"
      title="Open chat"
    >
      <IconMessages className="size-5" stroke={1.75} aria-hidden="true" />
    </button>
  )
}
