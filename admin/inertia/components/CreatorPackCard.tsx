import { useState } from 'react'
import { formatBytes } from '~/lib/util'
import type { CreatorPackWithStatus } from '../../types/collections'
import classNames from 'classnames'
import {
  IconChevronRight,
  IconCircleCheck,
  IconLoader2,
  IconMovie,
  IconTrash,
} from '@tabler/icons-react'

export interface CreatorPackCardProps {
  pack: CreatorPackWithStatus
  /** In-session wizard selection highlight (before anything is installed). */
  selected?: boolean
  onClick?: (pack: CreatorPackWithStatus) => void
  /** When set, an installed pack shows an uninstall control (settings surface only). */
  onUninstall?: (pack: CreatorPackWithStatus) => void
}

const CreatorPackCard: React.FC<CreatorPackCardProps> = ({ pack, selected, onClick, onUninstall }) => {
  const isInstalled = pack.status === 'installed'
  const isDownloading = pack.status === 'downloading'
  const hasUpdate = !!pack.available_update_version
  const sizeBytes = pack.size_mb * 1024 * 1024

  // Installed packs are inert unless a newer version is available (click = update).
  const clickable = selected || !isInstalled || hasUpdate
  const highlighted = selected || isDownloading || (isInstalled && !hasUpdate)

  // Prefer a catalog-supplied banner (future remote creators); otherwise the
  // banner bundled with the app by pack id. Both are the branded 1060x175 art we
  // build into the ZIM. Fall back to a simple header only if the image is absent.
  const [bannerFailed, setBannerFailed] = useState(false)
  const bannerSrc = pack.banner_url || `/creator-packs/${pack.id}.webp`

  const statusBadge = selected ? (
    <span className="flex items-center text-accent-ink text-sm font-medium">
      <IconCircleCheck className="w-5 h-5 mr-1" aria-hidden="true" />
      Selected
    </span>
  ) : isDownloading ? (
    <span className="flex items-center text-accent-ink text-sm font-medium">
      <IconLoader2 className="w-5 h-5 mr-1 animate-spin" aria-hidden="true" />
      Downloading
    </span>
  ) : isInstalled ? (
    <span className="flex items-center text-accent-ink text-sm font-medium">
      <IconCircleCheck className="w-5 h-5 mr-1" aria-hidden="true" />
      Installed
    </span>
  ) : (
    <span className="flex items-center text-ink-3 text-sm font-medium">
      Install
      <IconChevronRight className="w-5 h-5 ml-1" aria-hidden="true" />
    </span>
  )

  // The whole card takes a mouse click; the keyboard reaches the same action through a real
  // button: the update badge on an installed pack, the status everywhere else. The pack name
  // follows its visible text so each card's button has its own name.
  const activate = (e: React.MouseEvent) => {
    e.stopPropagation()
    onClick?.(pack)
  }
  const actionClass =
    'rounded transition-[color,background-color] cursor-pointer focus-visible:focus-ring'
  // In the setup wizard (where `selected` is given) the button toggles the pack. A toggle keeps
  // one name while aria-pressed carries the state, so the visible "Selected" does not rename it;
  // the name starts with the unpressed text, so a voice user can say what they see.
  const toggle = selected !== undefined
  const pressed = toggle ? selected : undefined
  const packName = <span className="sr-only"> {pack.name}</span>
  const updateBadge = hasUpdate ? (
    clickable && onClick ? (
      <button
        type="button"
        onClick={activate}
        aria-pressed={pressed}
        aria-label={toggle ? `Update ${pack.name}` : undefined}
        className={classNames(
          'inline-block mt-1 text-xs px-2 py-0.5 bg-warning-bg text-warning-fg hover:underline',
          actionClass
        )}
      >
        Update available{packName}
      </button>
    ) : (
      <span className="inline-block mt-1 text-xs px-2 py-0.5 rounded bg-warning-bg text-warning-fg">
        Update available
      </span>
    )
  ) : null
  // Outside the wizard a downloading pack has nothing to install, so its status is only text.
  const status =
    clickable && onClick && !(isInstalled && hasUpdate) && (toggle || !isDownloading) ? (
      <button
        type="button"
        onClick={activate}
        aria-pressed={pressed}
        aria-label={toggle ? `Install ${pack.name}` : undefined}
        className={classNames('px-1 -mx-1 hover:bg-ink/5', actionClass)}
      >
        {statusBadge}
        {packName}
      </button>
    ) : (
      statusBadge
    )

  return (
    <div
      className={classNames(
        'flex flex-col rounded-lg overflow-hidden bg-surface border shadow-sm transition-shadow',
        // The highlight edge is accent-ink: the accent fill is under 3:1 on the dark surface.
        highlighted ? 'border-accent-ink border-2' : 'border-line',
        // An installed pack is finished, not disabled: it keeps full contrast and only stops
        // taking clicks.
        clickable ? 'cursor-pointer hover:shadow-lg' : 'cursor-default'
      )}
      onClick={() => {
        if (!clickable) return
        onClick?.(pack)
      }}
    >
      {!bannerFailed ? (
        <img
          src={bannerSrc}
          alt={pack.name}
          className="w-full block aspect-[1060/175] object-cover"
          onError={() => setBannerFailed(true)}
        />
      ) : (
        <div className="flex items-center gap-2 bg-accent text-on-accent px-5 py-6">
          <IconMovie className="w-6 h-6 shrink-0" aria-hidden="true" />
          <h3 className="text-lg font-semibold truncate">{pack.name}</h3>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 px-5 py-3">
        <div className="min-w-0">
          <p className="text-sm text-ink-2 truncate">
            {pack.video_count} videos &middot; {formatBytes(sizeBytes, 0)}
          </p>
          {updateBadge}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {status}
          {onUninstall && isInstalled && (
            <button
              type="button"
              title="Uninstall pack"
              aria-label={`Uninstall ${pack.name}`}
              className="p-1 rounded text-ink-3 hover:text-danger-fg hover:bg-danger-bg transition-[color,background-color] cursor-pointer focus-visible:focus-ring"
              onClick={(e) => {
                e.stopPropagation()
                onUninstall(pack)
              }}
            >
              <IconTrash className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default CreatorPackCard
