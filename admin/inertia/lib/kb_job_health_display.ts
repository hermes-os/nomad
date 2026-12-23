import { computeJobHealth, type JobHealthStatus } from '../../app/utils/kb_job_health.js'

export { computeJobHealth, type JobHealthStatus } from '../../app/utils/kb_job_health.js'

/**
 * Visual presentation for each health status: the dot colour (a role token, so it has a light
 * and a dark value) and the short label rendered alongside the dot. Kept in one place so
 * backend health decisions (`computeJobHealth`) and frontend rendering stay in sync.
 */
export const JOB_HEALTH_DISPLAY: Record<
  JobHealthStatus,
  { dot: string; label: string; ariaLabel: string }
> = {
  waiting: {
    dot: 'bg-ink-3',
    label: 'Waiting',
    ariaLabel: 'Job is queued and waiting to start',
  },
  healthy: {
    dot: 'bg-success-fg',
    label: 'Active',
    ariaLabel: 'Job is embedding at a normal rate',
  },
  slow: {
    dot: 'bg-warning-fg',
    label: 'Slow',
    ariaLabel: 'Job has not made progress for at least 2 minutes',
  },
  stalled: {
    dot: 'bg-danger-fg',
    label: 'Stalled',
    ariaLabel: 'Job has not made progress for at least 5 minutes',
  },
  failed: {
    dot: 'bg-danger-solid',
    label: 'Failed',
    ariaLabel: 'Job failed',
  },
}

/**
 * Format a relative timestamp as "Xs ago", "Xm ago", "Xh ago" with sensible
 * thresholds for the KB Processing Queue's "Last activity" line.
 */
export function formatTimeAgo(timestampMs: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - timestampMs) / 1000))
  if (seconds < 5) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ago`
}

/**
 * Convenience wrapper that resolves a job's health status without the caller
 * having to remember to pass `now`. Mostly for ergonomic frontend use.
 */
export function computeJobHealthNow(
  input: Omit<Parameters<typeof computeJobHealth>[0], 'now'>
): JobHealthStatus {
  return computeJobHealth({ ...input, now: Date.now() })
}
