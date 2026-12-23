import classNames from '~/lib/classNames'
import DynamicIcon, { DynamicIconName } from './DynamicIcon'
import StyledButton, { StyledButtonProps } from './StyledButton'

export type AlertProps = React.HTMLAttributes<HTMLDivElement> & {
  title: string
  message?: string
  type: 'warning' | 'error' | 'success' | 'info' | 'info-inverted'
  children?: React.ReactNode
  dismissible?: boolean
  onDismiss?: () => void
  icon?: DynamicIconName
  variant?: 'standard' | 'bordered' | 'solid'
  buttonProps?: StyledButtonProps
}

type Tone = {
  icon: DynamicIconName
  /** Standard variant: the status tint with its edge colour. */
  soft: string
  /** Bordered variant: the edge colour on the card surface. */
  edge: string
  /** Solid variant: the filled banner (text is on-accent). */
  solid: string
  /** Title, message and icon on a tint or on the card surface. */
  text: string
}

// Status quads from tokens.css; every class is written out so Tailwind sees it.
const TONES: Record<AlertProps['type'], Tone> = {
  'warning': {
    icon: 'IconAlertTriangle',
    soft: 'bg-warning-bg border-warning-border',
    edge: 'border-warning-solid',
    solid: 'bg-warning-solid border-warning-solid-hover',
    text: 'text-warning-fg',
  },
  'error': {
    icon: 'IconXboxX',
    soft: 'bg-danger-bg border-danger-border',
    edge: 'border-danger-solid',
    solid: 'bg-danger-solid border-danger-solid-hover',
    text: 'text-danger-fg',
  },
  'success': {
    icon: 'IconCircleCheck',
    soft: 'bg-success-bg border-success-border',
    edge: 'border-success-solid',
    solid: 'bg-success-solid border-success-solid-hover',
    text: 'text-success-fg',
  },
  'info': {
    icon: 'IconInfoCircle',
    soft: 'bg-info-bg border-info-border',
    edge: 'border-line-strong',
    solid: 'bg-accent border-accent-hover',
    text: 'text-info-fg',
  },
  'info-inverted': {
    icon: 'IconInfoCircle',
    soft: 'bg-info-bg border-info-border',
    edge: 'border-info-solid',
    solid: 'bg-info-solid border-info-solid-hover',
    text: 'text-info-fg',
  },
}

export default function Alert({
  title,
  message,
  type,
  children,
  dismissible = false,
  onDismiss,
  icon,
  variant = 'standard',
  buttonProps,
  ...props
}: AlertProps) {
  const tone = TONES[type] ?? TONES.info
  const isSolid = variant === 'solid'
  const textColor = isSolid ? 'text-on-accent' : tone.text

  // A filled banner draws keyboard focus in on-accent, like its text: the plain ring (accent in
  // light, signal in dark) is under 3:1 against most of the fills.
  const surface =
    variant === 'solid'
      ? classNames('border [--color-focus-ring:var(--color-on-accent)]', tone.solid)
      : variant === 'bordered'
        ? classNames('border bg-surface', tone.edge)
        : classNames('border-l-4 border-y border-r', tone.soft)

  return (
    <div
      role={type === 'error' || type === 'warning' ? 'alert' : 'status'}
      {...props}
      className={classNames('rounded-lg p-5', surface, props.className)}
    >
      {/* Below sm a button wraps under the text, lined up with it, instead of squeezing it. */}
      <div className="flex flex-wrap gap-4 items-center sm:flex-nowrap">
        <div className="flex-shrink-0 mt-0.5">
          <DynamicIcon icon={icon || tone.icon} size={24} className={textColor} />
        </div>

        <div className="min-w-0 grow basis-48">
          {/* A paragraph, not a heading: an alert's title heads no section of the page. */}
          <p className={classNames('text-base font-semibold leading-tight', textColor)}>
            {title}
          </p>
          {message && (
            <div className={classNames('mt-2 text-sm leading-relaxed', textColor)}>
              <p>{message}</p>
            </div>
          )}
          {children && <div className="mt-3">{children}</div>}
        </div>

        {buttonProps && (
          <div className="ml-10 flex-shrink-0 sm:ml-auto">
            <StyledButton {...buttonProps} />
          </div>
        )}

        {dismissible && (
          <button
            type="button"
            onClick={onDismiss}
            className={classNames(
              'flex-shrink-0 rounded-lg p-1.5 transition-[color,background-color] duration-150 focus-visible:focus-ring',
              textColor,
              isSolid ? 'hover:bg-black/20' : 'hover:bg-ink/10'
            )}
            aria-label="Dismiss alert"
          >
            <DynamicIcon icon="IconX" size={16} />
          </button>
        )}
      </div>
    </div>
  )
}
