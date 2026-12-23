import clsx from 'clsx'
import { useId } from 'react'

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  /** Accessible name for a switch without a visible label, such as a row toggle in a table. */
  ariaLabel?: string
  description?: string
  /** The switch is unavailable. */
  disabled?: boolean
  /** A change is saving: the switch ignores clicks but keeps keyboard focus, which a natively
   * disabled button would drop to <body>. */
  busy?: boolean
  id?: string
  /** Renders a third, visually distinct "mixed" state (e.g. a collection
   * toggle whose member files aren't uniformly active/inactive) instead of
   * the normal on/off look. Clicking a mixed switch always resolves to the
   * less-destructive direction -- turning everything on -- regardless of
   * `checked`. */
  indeterminate?: boolean
}

export default function Switch({
  checked,
  onChange,
  label,
  ariaLabel,
  description,
  disabled = false,
  busy = false,
  id,
  indeterminate = false,
}: SwitchProps) {
  const generatedId = useId()
  const switchId =
    id || (label ? `switch-${label.replace(/\s+/g, '-').toLowerCase()}` : generatedId)
  const descriptionId = description ? `${switchId}-description` : undefined
  const state = indeterminate ? 'mixed' : checked ? 'on' : 'off'

  return (
    <div className="flex items-start justify-between py-2">
      {(label || description) && (
        <div className="flex-1">
          {label && (
            <label
              htmlFor={switchId}
              className="text-base font-medium text-text-primary cursor-pointer"
            >
              {label}
            </label>
          )}
          {description && (
            <p id={descriptionId} className="text-sm text-text-muted mt-1">
              {description}
            </p>
          )}
        </div>
      )}
      <div className="flex items-center ml-4">
        {/* The button is a 44px hit area around the 44x24 track; the negative margin keeps the
            layout of the track alone. Off is a hollow track, on a filled one, so the two states
            differ by shape as well as colour. The fills are text-strength tokens (accent-ink,
            warning-fg) so the track keeps 3:1 against the page in dark mode too. */}
        <button
          id={switchId}
          type="button"
          role="switch"
          aria-checked={indeterminate ? 'mixed' : !!checked}
          aria-label={ariaLabel}
          aria-describedby={descriptionId}
          aria-disabled={busy || undefined}
          aria-busy={busy || undefined}
          disabled={disabled}
          onClick={() => !disabled && !busy && onChange(indeterminate ? true : !checked)}
          className={clsx(
            'group -m-2.5 inline-flex flex-shrink-0 rounded-full p-2.5 focus-visible:outline-none',
            disabled ? 'cursor-not-allowed' : busy ? 'cursor-wait' : 'cursor-pointer'
          )}
        >
          <span
            className={clsx(
              'relative inline-flex h-6 w-11 rounded-full border-2',
              'transition-[color,background-color,border-color] duration-200 ease-in-out group-focus-visible:focus-ring',
              state === 'mixed'
                ? 'border-warning-fg bg-warning-fg'
                : state === 'on'
                  ? 'border-accent-ink bg-accent-ink'
                  : 'border-line-strong bg-transparent',
              disabled || busy ? 'opacity-50' : ''
            )}
          >
            <span
              className={clsx(
                'pointer-events-none inline-block transform rounded-full',
                'transition-all duration-200 ease-in-out',
                state === 'mixed'
                  ? 'm-0.5 size-4 translate-x-2.5 bg-surface shadow'
                  : state === 'on'
                    ? 'size-5 translate-x-5 bg-surface shadow'
                    : 'm-1 size-3 translate-x-0 bg-line-strong'
              )}
            />
          </span>
        </button>
      </div>
    </div>
  )
}
