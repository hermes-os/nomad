import clsx from 'clsx'

export interface ProgressBarProps {
  /** Percent, 0 to 100. Values outside that range, or not a number, are clamped. */
  value: number
  /** The bar's accessible name, such as the file it tracks. */
  label: string
  /** 'progressbar' (default) for work that finishes, such as a download; 'meter' for a level
   * that is not progress, such as disk use. */
  role?: 'progressbar' | 'meter'
  /** Read out after the percentage, e.g. "400 MB of 1 GB" reads "40%, 400 MB of 1 GB". */
  detail?: string
  /** md: 24px tall, as in the download lists. lg: 32px, as in the storage bars. */
  size?: 'md' | 'lg'
  fillClassName?: string
  /** Colour of the percentage while it sits on the fill (past 15%), and beside it before. */
  insideTextClassName?: string
  outsideTextClassName?: string
}

const SIZE = {
  md: { track: 'h-6', text: 'text-xs', inside: 'left-2', outside: 'right-2' },
  lg: { track: 'h-8', text: 'text-sm', inside: 'left-3', outside: 'right-3' },
} as const

/** Clamps a percentage to 0-100; anything that is not a number reads as 0. */
export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, value))
}

/** A labelled bar with its percentage drawn on it, exposed to assistive tech with its value. */
export default function ProgressBar({
  value,
  label,
  role = 'progressbar',
  detail,
  size = 'md',
  fillClassName = 'bg-accent',
  insideTextClassName = 'text-on-accent',
  outsideTextClassName = 'text-accent-ink',
}: ProgressBarProps) {
  const percent = clampPercent(value)
  const rounded = Math.round(percent)
  const s = SIZE[size]
  return (
    <div
      className="relative"
      role={role}
      aria-label={label}
      aria-valuenow={rounded}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={detail ? `${rounded}%, ${detail}` : undefined}
    >
      <div
        className={clsx(
          s.track,
          'bg-surface-2 rounded-lg border border-line-strong overflow-hidden'
        )}
      >
        <div
          className={clsx(
            'h-full rounded-lg transition-[width] duration-1000 ease-out',
            fillClassName
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div
        aria-hidden="true"
        className={clsx(
          'absolute top-1/2 -translate-y-1/2 font-semibold tabular-nums',
          s.text,
          percent > 15 ? [s.inside, insideTextClassName] : [s.outside, outsideTextClassName]
        )}
      >
        {rounded}%
      </div>
    </div>
  )
}
