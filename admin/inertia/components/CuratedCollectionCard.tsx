import { formatBytes } from '~/lib/util'
import DynamicIcon, { DynamicIconName } from './DynamicIcon'
import type { CollectionWithStatus } from '../../types/collections'
import classNames from 'classnames'
import { IconCircleCheck } from '@tabler/icons-react'

export interface CuratedCollectionCardProps {
  collection: CollectionWithStatus
  onClick?: (collection: CollectionWithStatus) => void;
  size?: 'small' | 'large'
  /** Set where the card toggles a pick (Easy Setup); the title button reports it as pressed. */
  selected?: boolean
}

const CuratedCollectionCard: React.FC<CuratedCollectionCardProps> = ({
  collection,
  onClick,
  size = 'small',
  selected,
}) => {
  const totalSizeBytes = collection.resources?.reduce(
    (acc, resource) => acc + resource.size_mb * 1024 * 1024,
    0
  )
  // A light card like the rest of the app. With onClick the title is a button stretched over
  // the whole card, so the card works from the keyboard too and the heading stays a heading.
  return (
    <div
      className={classNames(
        'relative flex flex-col rounded-lg border bg-surface p-6 text-ink',
        selected ? 'border-accent-ink ring-1 ring-accent-ink' : 'border-line',
        onClick &&
          !collection.all_installed &&
          'transition-[color,background-color,border-color] hover:border-line-strong has-[button:focus-visible]:focus-ring',
        { 'opacity-65': collection.all_installed },
        { 'h-56': size === 'small', 'h-80': size === 'large' }
      )}
    >
      <div className="flex items-center mb-4">
        <div className="flex justify-between w-full items-center gap-3">
          <div className="flex min-w-0">
            <DynamicIcon
              icon={collection.icon as DynamicIconName}
              className="w-6 h-6 mr-2 shrink-0 text-accent-ink"
            />
            <h3 className="text-lg font-semibold">
              {onClick ? (
                <button
                  type="button"
                  aria-pressed={selected}
                  disabled={collection.all_installed}
                  onClick={() => onClick(collection)}
                  className="cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-lg disabled:cursor-not-allowed"
                >
                  {collection.name}
                </button>
              ) : (
                collection.name
              )}
            </h3>
          </div>
          {collection.all_installed && (
            <div className="flex items-center shrink-0 text-success-fg">
              <IconCircleCheck className="w-5 h-5 ml-2" aria-hidden="true" />
              <p className="text-sm ml-1">All items downloaded</p>
            </div>
          )}
        </div>
      </div>
      <p className="text-ink-2 grow">{collection.description}</p>
      <p className="text-ink-3 text-xs mt-2">
        Items: {collection.resources?.length} | Size: {formatBytes(totalSizeBytes, 0)}
      </p>
    </div>
  )
}
export default CuratedCollectionCard
