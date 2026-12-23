import classNames from '~/lib/classNames'
import { formatBytes } from '~/lib/util'
import { IconAlertTriangle, IconServer } from '@tabler/icons-react'

interface StorageProjectionBarProps {
  totalSize: number // Total disk size in bytes
  currentUsed: number // Currently used space in bytes
  projectedAddition: number // Additional space that will be used in bytes
}

export default function StorageProjectionBar({
  totalSize,
  currentUsed,
  projectedAddition,
}: StorageProjectionBarProps) {
  const projectedTotal = currentUsed + projectedAddition
  const currentPercent = (currentUsed / totalSize) * 100
  const projectedPercent = (projectedAddition / totalSize) * 100
  const projectedTotalPercent = (projectedTotal / totalSize) * 100
  const remainingAfter = totalSize - projectedTotal
  const willExceed = projectedTotal > totalSize

  // The same three steps as the disk bars and gauges: danger from 90%, warning from 75%.
  const getProjectedColor = () => {
    if (willExceed || projectedTotalPercent >= 90) return 'bg-desert-red'
    if (projectedTotalPercent >= 75) return 'bg-desert-orange'
    return 'bg-desert-olive'
  }

  return (
    <div className="rounded-lg border border-line bg-surface-2 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-2">
          <IconServer size={20} className="text-accent-ink" aria-hidden="true" />
          <span className="font-semibold text-ink">Storage</span>
        </div>
        {/* The percentage sits here rather than on the bar, so no text is drawn over a fill. */}
        <div className="text-sm text-ink-2 tabular-nums">
          <span className="font-semibold text-ink">{Math.round(projectedTotalPercent)}%</span>
          <span className="ml-2">
            {formatBytes(projectedTotal, 1)} / {formatBytes(totalSize, 1)}
          </span>
          {projectedAddition > 0 && (
            <span className="ml-2 whitespace-nowrap text-ink-3">
              (+{formatBytes(projectedAddition, 1)} selected)
            </span>
          )}
        </div>
      </div>

      {/* Progress bar. The text above and the legend below say the same, so it is hidden from
          screen readers. */}
      <div
        aria-hidden="true"
        className="relative h-3 overflow-hidden rounded-full border border-line-strong bg-surface"
      >
        {/* Current usage */}
        <div
          className="absolute inset-y-0 left-0 bg-desert-stone transition-all duration-300"
          style={{ width: `${Math.min(currentPercent, 100)}%` }}
        />
        {/* Projected addition, set off from the current usage by a thin gap */}
        {projectedAddition > 0 && (
          <div
            className={classNames(
              'absolute inset-y-0 border-l-2 border-surface transition-all duration-300',
              getProjectedColor()
            )}
            style={{
              left: `${Math.min(currentPercent, 100)}%`,
              width: `${Math.min(projectedPercent, 100 - currentPercent)}%`,
              // A small selection still shows a sliver of colour past the gap.
              minWidth: '6px',
            }}
          />
        )}
      </div>

      {/* Legend and warnings */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
          <div className="flex items-center gap-1.5">
            <div className="h-3 w-3 rounded-sm bg-desert-stone" aria-hidden="true" />
            <span>Current ({formatBytes(currentUsed, 1)})</span>
          </div>
          {projectedAddition > 0 && (
            <div className="flex items-center gap-1.5">
              <div
                className={classNames('h-3 w-3 rounded-sm', getProjectedColor())}
                aria-hidden="true"
              />
              <span>Selected (+{formatBytes(projectedAddition, 1)})</span>
            </div>
          )}
        </div>

        {willExceed ? (
          <div className="flex items-center gap-1.5 text-xs font-medium text-danger-fg">
            <IconAlertTriangle size={14} aria-hidden="true" />
            <span>Exceeds available space by {formatBytes(projectedTotal - totalSize, 1)}</span>
          </div>
        ) : (
          <div className="text-xs text-ink-3 tabular-nums">
            {formatBytes(remainingAfter, 1)} will remain free
          </div>
        )}
      </div>
    </div>
  )
}
