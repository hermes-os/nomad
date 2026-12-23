import { formatBytes } from '~/lib/util'
import { WikipediaOption, WikipediaCurrentSelection } from '../../types/downloads'
import classNames from 'classnames'
import { IconCheck, IconDownload, IconWorld, IconAlertTriangle } from '@tabler/icons-react'
import StyledButton from './StyledButton'
import LoadingSpinner from './LoadingSpinner'

export interface WikipediaSelectorProps {
  options: WikipediaOption[]
  currentSelection: WikipediaCurrentSelection | null
  selectedOptionId: string | null // for wizard (pending selection)
  onSelect: (optionId: string) => void
  disabled?: boolean
  showSubmitButton?: boolean // true for Content Explorer, false for wizard
  onSubmit?: () => void
  isSubmitting?: boolean
}

const WikipediaSelector: React.FC<WikipediaSelectorProps> = ({
  options,
  currentSelection,
  selectedOptionId,
  onSelect,
  disabled = false,
  showSubmitButton = false,
  onSubmit,
  isSubmitting = false,
}) => {
  // Determine which option to highlight
  const highlightedOptionId = selectedOptionId ?? currentSelection?.optionId ?? null

  // Check if current selection is downloading or failed
  const isDownloading = currentSelection?.status === 'downloading'
  const isFailed = currentSelection?.status === 'failed'

  return (
    <div className="w-full">
      {/* Header with Wikipedia branding */}
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-full bg-surface-2 flex items-center justify-center">
          <IconWorld className="w-6 h-6 text-accent-ink" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-xl font-semibold text-text-primary">Wikipedia</h3>
          <p className="text-sm text-text-muted">Select your preferred Wikipedia package</p>
        </div>
      </div>

      {/* Downloading status message */}
      {isDownloading && (
        <div className="mb-4 p-3 bg-info-bg border border-info-border rounded-lg flex items-center gap-2">
          <LoadingSpinner fullscreen={false} iconOnly className="size-4" />
          <span className="text-sm text-info-fg">
            Downloading Wikipedia... This may take a while for larger packages.
          </span>
        </div>
      )}

      {/* Failed status message */}
      {isFailed && (
        <div className="mb-4 p-3 bg-danger-bg border border-danger-border rounded-lg flex items-center justify-between">
          <div className="flex items-center gap-2">
            <IconAlertTriangle className="w-5 h-5 text-danger-fg flex-shrink-0" aria-hidden="true" />
            <span className="text-sm text-danger-fg">
              Wikipedia download failed. Select a package and try again.
            </span>
          </div>
        </div>
      )}

      {/* Options grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {options.map((option) => {
          const isSelected = highlightedOptionId === option.id
          const isInstalled =
            currentSelection?.optionId === option.id && currentSelection?.status === 'installed'
          const isCurrentDownloading =
            currentSelection?.optionId === option.id && currentSelection?.status === 'downloading'
          const isCurrentFailed =
            currentSelection?.optionId === option.id && currentSelection?.status === 'failed'
          const isPending = selectedOptionId === option.id && selectedOptionId !== currentSelection?.optionId

          const unavailable = disabled || isCurrentDownloading

          // The option's name is a toggle button stretched over the card, so a package can be
          // picked from the keyboard as well as by clicking anywhere on the card.
          return (
            <div
              key={option.id}
              className={classNames(
                'relative p-4 rounded-lg border-2 transition-[color,background-color,border-color] has-[button:focus-visible]:focus-ring',
                unavailable ? 'opacity-60' : '',
                isInstalled
                  ? 'border-success-fg bg-success-bg'
                  : isSelected
                    ? 'border-accent-ink bg-accent-soft'
                    : classNames('border-line bg-surface', !unavailable && 'hover:border-line-strong')
              )}
            >
              {/* Status badges */}
              <div className="absolute top-2 right-2 flex gap-1">
                {isInstalled && (
                  <span className="text-xs bg-success-solid text-on-accent px-2 py-0.5 rounded-full flex items-center gap-1">
                    <IconCheck size={12} />
                    Installed
                  </span>
                )}
                {isPending && !isInstalled && (
                  <span className="text-xs bg-accent text-on-accent px-2 py-0.5 rounded-full">
                    Selected
                  </span>
                )}
                {isCurrentDownloading && (
                  <span className="text-xs bg-info-solid text-on-accent px-2 py-0.5 rounded-full flex items-center gap-1">
                    <IconDownload size={12} />
                    Downloading
                  </span>
                )}
                {isCurrentFailed && (
                  <span className="text-xs bg-danger-solid text-on-accent px-2 py-0.5 rounded-full flex items-center gap-1">
                    <IconAlertTriangle size={12} />
                    Failed
                  </span>
                )}
              </div>

              {/* Option content */}
              <div className="pr-16 flex flex-col h-full">
                <h4 className="text-lg font-semibold text-ink mb-1">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    aria-disabled={unavailable || undefined}
                    onClick={() => !unavailable && onSelect(option.id)}
                    className={classNames(
                      'text-left outline-none after:absolute after:inset-0 after:rounded-lg',
                      unavailable ? 'cursor-not-allowed' : 'cursor-pointer'
                    )}
                  >
                    {option.name}
                  </button>
                </h4>
                <p className="text-sm text-ink-2 mb-3 flex-grow">{option.description}</p>
                <div className="flex items-center gap-3">
                  {/* Radio indicator */}
                  <div
                    className={classNames(
                      'w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all flex-shrink-0',
                      isSelected
                        ? isInstalled
                          ? 'border-success-fg bg-success-fg'
                          : 'border-accent-ink bg-accent-ink'
                        : 'border-line-strong'
                    )}
                  >
                    {isSelected && <IconCheck size={12} className="text-surface" aria-hidden="true" />}
                  </div>
                  <span
                    className={classNames(
                      'text-sm font-medium px-2 py-1 rounded',
                      option.size_mb === 0 ? 'bg-surface-2 text-ink-3' : 'bg-surface-2 text-ink-2'
                    )}
                  >
                    {option.size_mb === 0 ? 'No download' : formatBytes(option.size_mb * 1024 * 1024, 1)}
                  </span>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Submit button for Content Explorer mode */}
      {showSubmitButton && selectedOptionId && (selectedOptionId !== currentSelection?.optionId || isFailed) && (
        <div className="mt-4 flex justify-end">
          <StyledButton
            variant="primary"
            onClick={onSubmit}
            disabled={isSubmitting || disabled}
            loading={isSubmitting}
            icon="IconDownload"
          >
            {selectedOptionId === 'none' ? 'Remove Wikipedia' : 'Download Selected'}
          </StyledButton>
        </div>
      )}
    </div>
  )
}

export default WikipediaSelector
