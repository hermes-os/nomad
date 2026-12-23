import { useEffect, useState } from 'react'
import classNames from '~/lib/classNames'

export type GaugeLevel = 'success' | 'warning' | 'danger'

/** Usage, where high is bad: 90% and up is danger, 75% and up warning, otherwise success. */
export function usageLevel(percent: number): GaugeLevel {
  if (percent >= 90) return 'danger'
  if (percent >= 75) return 'warning'
  return 'success'
}

/** Benchmark scores, where high is good: 50 and up is success, 25 and up warning. */
function scoreLevel(score: number): GaugeLevel {
  if (score >= 50) return 'success'
  if (score >= 25) return 'warning'
  return 'danger'
}

// The status text tokens: they keep 3:1 on the card in both themes, where the status fills do not.
const RING_COLOR: Record<GaugeLevel, string> = {
  success: 'text-success-fg',
  warning: 'text-warning-fg',
  danger: 'text-danger-fg',
}

interface CircularGaugeProps {
  value: number // percentage
  label: string
  icon?: React.ReactNode
  size?: 'sm' | 'md' | 'lg'
  /** @deprecated Has no effect: the ring colour comes from `scale`. Kept for existing callers. */
  variant?: 'cpu' | 'memory' | 'disk' | 'default'
  /** 'score' (default): higher is better, as on the benchmark page (50 success, 25 warning,
   * otherwise danger). 'usage': higher is worse (90 danger, 75 warning, otherwise success), for
   * CPU, memory and swap. */
  scale?: 'score' | 'usage'
  subtext?: string
  animated?: boolean
  /** Render the ring in a neutral tone (e.g. for a partial, non-Nomad score). */
  muted?: boolean
}

export default function CircularGauge({
  value,
  label,
  icon,
  size = 'md',
  scale = 'score',
  subtext,
  animated = true,
  muted = false,
}: CircularGaugeProps) {
  const [animatedValue, setAnimatedValue] = useState(animated ? 0 : value)

  useEffect(() => {
    if (animated) {
      const timeout = setTimeout(() => setAnimatedValue(value), 100)
      return () => clearTimeout(timeout)
    }
  }, [value, animated])

  const displayValue = animated ? animatedValue : value

  // Size configs: container size must match SVG size (2 * (radius + strokeWidth))
  const sizes = {
    sm: {
      container: 'w-28 h-28',  // 112px = 2 * (48 + 8)
      strokeWidth: 8,
      radius: 48,
      fontSize: 'text-xl',
      labelSize: 'text-xs',
    },
    md: {
      container: 'w-[140px] h-[140px]',  // 140px = 2 * (60 + 10)
      strokeWidth: 10,
      radius: 60,
      fontSize: 'text-2xl',
      labelSize: 'text-sm',
    },
    lg: {
      container: 'w-[244px] h-[244px]',  // 244px = 2 * (110 + 12)
      strokeWidth: 12,
      radius: 110,
      fontSize: 'text-4xl',
      labelSize: 'text-base',
    },
  }

  const config = sizes[size]
  const circumference = 2 * Math.PI * config.radius
  const offset = circumference - (displayValue / 100) * circumference

  // Neutral tone signals this isn't a real Nomad Score (partial run).
  const color = muted
    ? 'text-ink-3'
    : RING_COLOR[scale === 'usage' ? usageLevel(value) : scoreLevel(value)]

  const center = config.radius + config.strokeWidth

  return (
    <div className="flex flex-col items-center gap-3">
      <div className={classNames('relative', config.container)}>
        <svg
          className="transform -rotate-90"
          width={center * 2}
          height={center * 2}
          viewBox={`0 0 ${center * 2} ${center * 2}`}
        >
          {/* Track: half the ring's width, so the ring stands out against it. */}
          <circle
            cx={center}
            cy={center}
            r={config.radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={config.strokeWidth / 2}
            className="text-line-strong"
          />

          {/* Progress circle */}
          <circle
            cx={center}
            cy={center}
            r={config.radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={config.strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            className={classNames(color, 'transition-all duration-1000 ease-out')}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {icon && <div className="text-ink-3 mb-1">{icon}</div>}
          <div className={classNames('font-semibold text-ink', config.fontSize)}>
            {Math.round(displayValue)}%
          </div>
          {subtext && <div className="text-xs text-ink-2 mt-0.5">{subtext}</div>}
        </div>
      </div>
      <div className={classNames('font-medium text-ink text-center', config.labelSize)}>
        {label}
      </div>
    </div>
  )
}
