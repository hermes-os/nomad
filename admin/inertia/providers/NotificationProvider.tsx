import { useState, useEffect, useRef, useCallback } from 'react'
import { NotificationContext, Notification } from '../context/NotificationContext'
import { IconExclamationCircle, IconCircleCheck, IconInfoCircle, IconX } from '@tabler/icons-react'
import { setGlobalNotificationCallback } from '~/lib/util'

/** How long a toast stays when its caller names no duration. An error stays longer, so there is
 * time to read it, or to reach it from the keyboard. 0 keeps a toast until it is dismissed. */
export const DEFAULT_DURATION_MS = { info: 5000, success: 5000, error: 10000 } as const

export function toastDuration(notification: Notification): number {
  return notification.duration ?? DEFAULT_DURATION_MS[notification.type] ?? 5000
}

interface Clock {
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (handle: any) => void
  now: () => number
}

const realClock: Clock = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
  now: () => Date.now(),
}

/**
 * A countdown that can stop and go on with the time it had left. It starts paused: `resume`
 * starts it, and a countdown with no time left expires as soon as it does.
 */
export function pausableTimer(durationMs: number, onExpire: () => void, clock: Clock = realClock) {
  let remaining = durationMs
  let handle: unknown = null
  let startedAt = 0
  let expired = false

  const pause = () => {
    if (handle === null) return
    clock.clearTimeout(handle)
    handle = null
    remaining -= clock.now() - startedAt
  }
  const resume = () => {
    if (expired || handle !== null) return
    startedAt = clock.now()
    handle = clock.setTimeout(
      () => {
        handle = null
        expired = true
        remaining = 0
        onExpire()
      },
      Math.max(0, remaining)
    )
  }
  /** Time left, in milliseconds, counting a run in progress. */
  const timeLeft = () =>
    Math.max(0, handle === null ? remaining : remaining - (clock.now() - startedAt))
  return { pause, resume, timeLeft }
}

type Toast = Notification & { id: string; duration: number }

/**
 * Whether a click on a dismiss button came from the keyboard. Enter and Space, and a screen
 * reader's activation, send a click with no pointer presses (`detail` 0).
 */
export const isKeyboardClick = (event: { detail: number }) => event.detail === 0

/**
 * Where focus goes when the toast that holds it is dismissed. From the keyboard, it moves to the
 * next toast's dismiss button, else the previous one's, else back to where it was before it
 * entered the stack ('return'), so it does not drop to the page. A click or a tap focused the
 * button without the user meaning to put focus there, so focus is let go (null): left on the
 * stack, it would keep every other toast paused.
 */
export function focusAfterDismiss(
  ids: string[],
  id: string,
  fromKeyboard: boolean
): string | 'return' | null {
  if (!fromKeyboard) return null
  const own = ids.indexOf(id)
  if (own === -1) return 'return'
  return ids[own + 1] ?? ids[own - 1] ?? 'return'
}

const Icon = ({ type }: { type: string }) => {
  switch (type) {
    case 'error':
      return <IconExclamationCircle className="h-5 w-5 text-danger-fg" aria-hidden="true" />
    case 'success':
      return <IconCircleCheck className="h-5 w-5 text-success-fg" aria-hidden="true" />
    default:
      return <IconInfoCircle className="h-5 w-5 text-info-fg" aria-hidden="true" />
  }
}

export function ToastItem({
  toast,
  paused,
  onDismiss,
}: {
  toast: Toast
  paused: boolean
  onDismiss: (id: string, fromKeyboard: boolean) => void
}) {
  // Time left survives a pause; each run of the effect counts down from it.
  const timeLeft = useRef(toast.duration)
  useEffect(() => {
    if (paused || toast.duration <= 0) return
    const timer = pausableTimer(timeLeft.current, () => onDismiss(toast.id, false))
    timer.resume()
    return () => {
      timer.pause()
      timeLeft.current = timer.timeLeft()
    }
  }, [paused, toast.id, toast.duration, onDismiss])

  return (
    <div
      data-toast={toast.id}
      role={toast.type === 'error' ? 'alert' : undefined}
      className="mb-4 p-4 rounded-lg shadow-md border border-line bg-surface text-ink max-w-96 pointer-events-auto"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onDismiss(toast.id, true)
      }}
    >
      <div className="flex flex-row items-start gap-3">
        <div className="flex-shrink-0 mt-0.5">
          <Icon type={toast.type} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="break-words">{toast.message}</p>
        </div>
        <button
          type="button"
          onClick={(e) => onDismiss(toast.id, isKeyboardClick(e))}
          data-dismiss={toast.id}
          aria-label="Dismiss notification"
          title="Dismiss"
          className="-m-1 flex-shrink-0 rounded p-1 text-ink-3 hover:bg-surface-2 hover:text-ink transition-[color,background-color] focus-visible:focus-ring pointer-coarse:-m-3.5 pointer-coarse:p-3.5"
        >
          <IconX className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

const NotificationsProvider = ({ children }: { children: React.ReactNode }) => {
  const [notifications, setNotifications] = useState<Toast[]>([])
  // The timers stop while the pointer is over the stack or focus is in it, so a toast does not
  // vanish while someone reads it or tabs to its dismiss button.
  const [hovered, setHovered] = useState(false)
  const [focusInside, setFocusInside] = useState(false)
  const stackRef = useRef<HTMLDivElement>(null)
  // Where focus was before it entered the stack, to hand it back when the last toast goes.
  const returnFocus = useRef<HTMLElement | null>(null)

  const removeNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id))
  }, [])

  // Removing the toast that holds focus would drop focus to the page: focusAfterDismiss says
  // where it goes instead. Focus on another toast stays where the user put it.
  const dismiss = useCallback(
    (id: string, fromKeyboard: boolean) => {
      const stack = stackRef.current
      const active = document.activeElement
      if (
        stack &&
        active instanceof HTMLElement &&
        active.closest('[data-toast]')?.getAttribute('data-toast') === id
      ) {
        const buttons = Array.from(stack.querySelectorAll<HTMLElement>('button[data-dismiss]'))
        const next = focusAfterDismiss(
          buttons.map((button) => button.dataset.dismiss ?? ''),
          id,
          fromKeyboard
        )
        const target =
          next === 'return'
            ? returnFocus.current
            : buttons.find((button) => next !== null && button.dataset.dismiss === next)
        // A blur reaches the stack's onBlur with no relatedTarget, which ends the pause.
        if (target?.isConnected) target.focus()
        else active.blur()
      }
      removeNotification(id)
    },
    [removeNotification]
  )

  const addNotification = useCallback((newNotif: Notification) => {
    const id = crypto.randomUUID()
    setNotifications((prev) => [
      ...prev,
      { id, message: newNotif.message, type: newNotif.type, duration: toastDuration(newNotif) },
    ])
  }, [])

  // Set the global notification callback when provider mounts
  useEffect(() => {
    setGlobalNotificationCallback(addNotification)
    return () => {
      setGlobalNotificationCallback(() => {})
    }
  }, [addNotification])

  // A dismissed toast takes its focused button with it, and a removed element sends no blur.
  useEffect(() => {
    if (focusInside && !stackRef.current?.contains(document.activeElement)) setFocusInside(false)
    if (notifications.length === 0) setHovered(false)
  }, [notifications, focusInside])

  const removeAllNotifications = () => {
    setNotifications([])
  }

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        addNotification,
        removeNotification,
        removeAllNotifications,
      }}
    >
      {children}
      {/* The empty stack must not catch clicks in the page's bottom-right corner. */}
      <div
        ref={stackRef}
        className="!fixed bottom-16 right-0 p-4 z-[9999] pointer-events-none"
        aria-live="polite"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            returnFocus.current = e.relatedTarget as HTMLElement | null
          }
          setFocusInside(true)
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusInside(false)
        }}
      >
        {notifications.map((notification) => (
          <ToastItem
            key={notification.id}
            toast={notification}
            paused={hovered || focusInside}
            onDismiss={dismiss}
          />
        ))}
      </div>
    </NotificationContext.Provider>
  )
}

export default NotificationsProvider
