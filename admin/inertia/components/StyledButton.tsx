import clsx from 'clsx'
import DynamicIcon, { DynamicIconName } from './DynamicIcon'
import { IconRefresh } from '@tabler/icons-react'

export interface StyledButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode
  icon?: DynamicIconName
  disabled?: boolean
  /** 'action' and 'success' render as 'primary', and 'outline' as 'secondary'; the names stay
   * for existing call sites. */
  variant?: 'primary' | 'secondary' | 'danger' | 'action' | 'success' | 'ghost' | 'outline'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
  fullWidth?: boolean
}

const ICON_SIZE = { sm: 14, md: 16, lg: 20 } as const

const ICON_GAP = { sm: 'mr-1.5', md: 'mr-2', lg: 'mr-2.5' } as const

// Control heights 32, 36 and 44px; min-h so a label that wraps on a phone still fits.
const SIZE_CLASSES = {
  sm: 'min-h-8 px-2.5 py-1 text-xs',
  md: 'min-h-9 px-3 py-1.5 text-sm',
  lg: 'min-h-11 px-4 py-2 text-base',
} as const

const PRIMARY = clsx(
  'border-transparent bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-active',
  'disabled:bg-disabled-bg disabled:text-disabled-ink'
)

const SECONDARY = clsx(
  'border-line-strong bg-surface text-ink hover:bg-surface-2 active:bg-surface-2',
  'disabled:bg-disabled-bg disabled:text-disabled-ink'
)

const VARIANT_CLASSES = {
  primary: PRIMARY,
  action: PRIMARY,
  success: PRIMARY,
  secondary: SECONDARY,
  outline: SECONDARY,
  danger: clsx(
    'border-transparent bg-danger-solid text-on-accent hover:bg-danger-solid-hover active:bg-danger-solid-hover',
    'disabled:bg-disabled-bg disabled:text-disabled-ink'
  ),
  ghost: clsx(
    'border-transparent bg-transparent text-accent-ink hover:bg-accent-soft active:bg-accent-soft',
    'disabled:bg-transparent disabled:text-disabled-ink'
  ),
} as const

const StyledButton: React.FC<StyledButtonProps> = ({
  children,
  icon,
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  className,
  ...props
}) => {
  // A loading button is never natively disabled, even when the caller also passes disabled: a
  // disabled button drops keyboard focus to <body>. The click guard below stops a second click or
  // an Enter-key form submit, and aria-disabled, aria-busy and pointer-events-none say the rest.
  const isBlocked = props.disabled || loading
  const iconSize = ICON_SIZE[size]

  const onClickHandler = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (isBlocked) {
      e.preventDefault()
      return
    }
    props.onClick?.(e)
  }

  return (
    <button
      type="button"
      {...props}
      className={clsx(
        fullWidth ? 'flex w-full' : 'inline-flex',
        SIZE_CLASSES[size],
        VARIANT_CLASSES[variant],
        loading
          ? 'pointer-events-none opacity-60'
          : isBlocked
            ? 'cursor-not-allowed'
            : 'cursor-pointer',
        'items-center justify-center rounded-md border font-medium',
        // Not transition-colors: it would fade the focus outline in from currentColor.
        'transition-[color,background-color,border-color] duration-150',
        'focus-visible:focus-ring',
        className
      )}
      disabled={props.disabled && !loading}
      aria-disabled={isBlocked || undefined}
      aria-busy={loading || undefined}
      onClick={onClickHandler}
    >
      {loading ? (
        <>
          <IconRefresh size={iconSize} className="animate-spin" aria-hidden="true" />
          <span className="sr-only">{children}</span>
        </>
      ) : (
        <>
          {icon && <DynamicIcon icon={icon} size={iconSize} className={ICON_GAP[size]} />}
          {children}
        </>
      )}
    </button>
  )
}

export default StyledButton
