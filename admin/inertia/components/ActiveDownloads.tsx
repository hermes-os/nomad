import { useRef, useState, useCallback } from 'react'
import useDownloads, { useDownloadsProps } from '~/hooks/useDownloads'
import { extractFileName, formatBytes } from '~/lib/util'
import { formatSpeed } from '../../app/utils/misc'
import StyledSectionHeader from './StyledSectionHeader'
import StyledButton from './StyledButton'
import { IconAlertTriangle, IconX, IconLoader2, IconExternalLink } from '@tabler/icons-react'
import api from '~/lib/api'

interface ActiveDownloadProps {
  filetype?: useDownloadsProps['filetype']
  withHeader?: boolean
  /** Keep the section, with a "No active downloads" line, while nothing is downloading.
   * Defaults to true for the unfiltered list (Easy Setup's summary of everything it started)
   * and false for a list of one file type, which stays out of the way of its page until a
   * download starts. */
  showEmpty?: boolean
}

type DownloadStatus = 'queued' | 'active' | 'stalled' | 'failed'

function getDownloadStatus(download: {
  progress: number
  lastProgressTime?: number
  status?: string
}): DownloadStatus {
  if (download.status === 'failed') return 'failed'
  if (download.status === 'waiting' || download.status === 'delayed') return 'queued'
  // Fallback heuristic for model jobs and in-flight jobs from before this deploy
  if (download.progress === 0 && !download.lastProgressTime) return 'queued'
  if (download.lastProgressTime) {
    const elapsed = Date.now() - download.lastProgressTime
    if (elapsed > 60_000) return 'stalled'
  }
  return 'active'
}

const ActiveDownloads = ({
  filetype,
  withHeader = false,
  showEmpty = filetype === undefined,
}: ActiveDownloadProps) => {
  const { data: downloads, invalidate } = useDownloads({ filetype })
  const [cancellingJobs, setCancellingJobs] = useState<Set<string>>(new Set())
  const [confirmingCancel, setConfirmingCancel] = useState<string | null>(null)
  const [retryingJobs, setRetryingJobs] = useState<Set<string>>(new Set())

  // Track previous downloadedBytes for speed calculation
  const prevBytesRef = useRef<Map<string, { bytes: number; time: number }>>(new Map())
  const speedRef = useRef<Map<string, number[]>>(new Map())

  const getSpeed = useCallback(
    (jobId: string, currentBytes?: number): number => {
      if (!currentBytes || currentBytes <= 0) return 0

      const prev = prevBytesRef.current.get(jobId)
      const now = Date.now()

      if (prev && prev.bytes > 0 && currentBytes > prev.bytes) {
        const deltaBytes = currentBytes - prev.bytes
        const deltaSec = (now - prev.time) / 1000
        if (deltaSec > 0) {
          const instantSpeed = deltaBytes / deltaSec

          // Simple moving average (last 5 samples)
          const samples = speedRef.current.get(jobId) || []
          samples.push(instantSpeed)
          if (samples.length > 5) samples.shift()
          speedRef.current.set(jobId, samples)

          const avg = samples.reduce((a, b) => a + b, 0) / samples.length
          prevBytesRef.current.set(jobId, { bytes: currentBytes, time: now })
          return avg
        }
      }

      // Only set initial observation; never advance timestamp when bytes unchanged
      if (!prev) {
        prevBytesRef.current.set(jobId, { bytes: currentBytes, time: now })
      }
      return speedRef.current.get(jobId)?.at(-1) || 0
    },
    []
  )

  const handleDismiss = async (jobId: string) => {
    await api.removeDownloadJob(jobId)
    invalidate()
  }

  const handleRetry = async (jobId: string) => {
    setRetryingJobs((prev) => new Set(prev).add(jobId))
    try {
      await api.retryDownloadJob(jobId)
    } finally {
      setRetryingJobs((prev) => {
        const next = new Set(prev)
        next.delete(jobId)
        return next
      })
      invalidate()
    }
  }

  const handleCancel = async (jobId: string) => {
    setCancellingJobs((prev) => new Set(prev).add(jobId))
    setConfirmingCancel(null)
    try {
      await api.cancelDownloadJob(jobId)
      // Clean up speed tracking refs
      prevBytesRef.current.delete(jobId)
      speedRef.current.delete(jobId)
    } finally {
      setCancellingJobs((prev) => {
        const next = new Set(prev)
        next.delete(jobId)
        return next
      })
      invalidate()
    }
  }

  const hasDownloads = !!downloads && downloads.length > 0
  if (!hasDownloads && !showEmpty) return null

  return (
    <>
      {withHeader && <StyledSectionHeader title="Active Downloads" className="mt-12 mb-4" />}
      <div className="space-y-4">
        {hasDownloads ? (
          downloads.map((download) => {
            const filename = extractFileName(download.filepath) || download.url
            const status = getDownloadStatus(download)
            const speed = getSpeed(download.jobId, download.downloadedBytes)
            const isCancelling = cancellingJobs.has(download.jobId)
            const isConfirming = confirmingCancel === download.jobId

            const isRetrying = retryingJobs.has(download.jobId)

            return (
              <div
                key={download.jobId}
                className={`rounded-lg border bg-surface p-4 ${
                  status === 'failed' ? 'border-danger-border' : 'border-line'
                }`}
              >
                {status === 'failed' ? (
                  <div className="space-y-3">
                    <div className="flex items-start gap-2">
                      <IconAlertTriangle className="w-5 h-5 text-danger-fg flex-shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-text-primary truncate">
                          {download.title || filename}
                        </p>
                        {download.title && (
                          <p className="text-xs text-text-muted truncate">{filename}</p>
                        )}
                        <p className="text-xs text-danger-fg mt-0.5">
                          Download failed{download.failedReason ? `: ${download.failedReason}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDismiss(download.jobId)}
                        className="flex-shrink-0 p-1 rounded text-ink-3 hover:bg-danger-bg hover:text-danger-fg transition-[color,background-color] focus-visible:focus-ring"
                        title="Dismiss failed download"
                        aria-label="Dismiss failed download"
                      >
                        <IconX className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 pl-7">
                      <StyledButton
                        size="sm"
                        icon="IconRefresh"
                        onClick={() => handleRetry(download.jobId)}
                        loading={isRetrying}
                        title="Retry download"
                      >
                        Retry
                      </StyledButton>
                      {download.url && download.url.startsWith('http') && (
                        <a
                          href={download.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-surface-2 transition-[color,background-color] focus-visible:focus-ring"
                          title="Open resource download page"
                        >
                          <IconExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          Download page
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {/* Title + Cancel button row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-desert-green truncate">
                          {download.title || filename}
                        </p>
                        {download.title && (
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-xs text-text-muted truncate font-mono">
                              {filename}
                            </span>
                            <span className="text-xs px-1.5 py-0.5 rounded bg-desert-stone-lighter text-desert-stone-dark font-mono flex-shrink-0">
                              {download.filetype}
                            </span>
                          </div>
                        )}
                        {!download.title && download.filetype && (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-desert-stone-lighter text-desert-stone-dark font-mono">
                            {download.filetype}
                          </span>
                        )}
                      </div>
                      {isConfirming ? (
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <StyledButton
                            size="sm"
                            variant="danger"
                            onClick={() => handleCancel(download.jobId)}
                          >
                            Confirm
                          </StyledButton>
                          <StyledButton
                            size="sm"
                            variant="secondary"
                            onClick={() => setConfirmingCancel(null)}
                          >
                            Keep
                          </StyledButton>
                        </div>
                      ) : isCancelling ? (
                        <IconLoader2 className="w-4 h-4 text-text-muted animate-spin flex-shrink-0" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingCancel(download.jobId)}
                          className="flex-shrink-0 p-1 rounded text-ink-3 hover:bg-danger-bg hover:text-danger-fg transition-[color,background-color] focus-visible:focus-ring"
                          title="Cancel download"
                          aria-label="Cancel download"
                        >
                          <IconX className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {/* Size info */}
                    <div className="flex justify-between items-baseline text-sm text-text-muted tabular-nums">
                      <span>
                        {download.downloadedBytes && download.totalBytes
                          ? `${formatBytes(download.downloadedBytes, 1)} / ${formatBytes(download.totalBytes, 1)}`
                          : `${download.progress}% / 100%`}
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div className="relative">
                      <div className="h-6 bg-surface-2 rounded-lg border border-line-strong overflow-hidden">
                        <div
                          className="h-full rounded-lg transition-all duration-1000 ease-out bg-accent"
                          style={{ width: `${download.progress}%` }}
                        />
                      </div>
                      <div
                        className={`absolute top-1/2 -translate-y-1/2 font-semibold text-xs tabular-nums ${
                          download.progress > 15
                            ? 'left-2 text-on-accent'
                            : 'right-2 text-accent-ink'
                        }`}
                      >
                        {Math.round(download.progress)}%
                      </div>
                    </div>

                    {/* Status indicator */}
                    <div className="flex items-center gap-2">
                      {status === 'queued' && (
                        <>
                          <div className="w-2 h-2 rounded-full bg-desert-stone" />
                          <span className="text-xs text-text-muted">Waiting...</span>
                        </>
                      )}
                      {status === 'active' && (
                        <>
                          <div className="w-2 h-2 rounded-full bg-success-solid" />
                          <span className="text-xs text-text-muted">
                            Downloading...{speed > 0 ? ` ${formatSpeed(speed)}` : ''}
                          </span>
                        </>
                      )}
                      {status === 'stalled' && download.lastProgressTime && (
                        <>
                          <div className="w-2 h-2 rounded-full bg-warning-solid" />
                          <span className="text-xs text-warning-fg">
                            No data received for{' '}
                            {Math.floor((Date.now() - download.lastProgressTime) / 60_000)}m...
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })
        ) : (
          <p className="text-text-muted">No active downloads</p>
        )}
      </div>
    </>
  )
}

export default ActiveDownloads
