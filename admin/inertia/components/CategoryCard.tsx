import { formatBytes } from '~/lib/util'
import DynamicIcon, { DynamicIconName } from './DynamicIcon'
import type { CategoryWithStatus, SpecTier } from '../../types/collections'
import classNames from 'classnames'
import { IconChevronRight, IconCircleCheck, IconLoader2 } from '@tabler/icons-react'

export interface CategoryCardProps {
  category: CategoryWithStatus
  selectedTier?: SpecTier | null
  onClick?: (category: CategoryWithStatus) => void
}

const CategoryCard: React.FC<CategoryCardProps> = ({ category, selectedTier, onClick }) => {
  // Calculate total size range across all tiers
  const getTierTotalSize = (tier: SpecTier, allTiers: SpecTier[]): number => {
    let total = tier.resources.reduce((acc, r) => acc + r.size_mb * 1024 * 1024, 0)

    // Add included tier sizes recursively
    if (tier.includesTier) {
      const includedTier = allTiers.find(t => t.slug === tier.includesTier)
      if (includedTier) {
        total += getTierTotalSize(includedTier, allTiers)
      }
    }

    return total
  }

  const minSize = getTierTotalSize(category.tiers[0], category.tiers)
  const maxSize = getTierTotalSize(category.tiers[category.tiers.length - 1], category.tiers)

  // Priority order for the prominent corner badge + lime border:
  //   1. selectedTier — in-session wizard pick (highest priority, reflects
  //      what the user is editing right now)
  //   2. downloadingTierSlug — backend-derived from in-flight downloads, so
  //      the card shows the user's intent immediately after Submit, before
  //      any single file has finished downloading
  //   3. installedTierSlug — fully on disk
  const downloadingTier = !selectedTier && category.downloadingTierSlug
    ? category.tiers.find((t) => t.slug === category.downloadingTierSlug)
    : null
  const installedTier = !selectedTier && !downloadingTier && category.installedTierSlug
    ? category.tiers.find((t) => t.slug === category.installedTierSlug)
    : null
  const badgeTier = selectedTier || downloadingTier || installedTier
  const badgeStatus: 'selected' | 'downloading' | 'installed' | null = selectedTier
    ? 'selected'
    : downloadingTier
      ? 'downloading'
      : installedTier
        ? 'installed'
        : null
  const highlightedTierSlug = badgeTier?.slug

  // A light card like the rest of the app, with an olive edge when a tier is picked or on disk.
  // The title is a button stretched over the whole card, so the card opens the tier picker from
  // the keyboard too and the heading stays a heading.
  return (
    <div
      className={classNames(
        'relative flex h-80 w-full flex-col rounded-lg border bg-surface p-6 text-left text-ink',
        onClick &&
          'transition-[color,background-color,border-color] hover:border-line-strong has-[button:focus-visible]:focus-ring',
        badgeTier ? 'border-accent-ink ring-1 ring-accent-ink' : 'border-line'
      )}
    >
      <div className="flex items-center mb-4">
        <div className="flex justify-between w-full items-center gap-3">
          <div className="flex items-center min-w-0">
            <DynamicIcon
              icon={category.icon as DynamicIconName}
              className="size-6 mr-2 shrink-0 text-accent-ink"
            />
            <h3 className="text-lg font-semibold">
              {onClick ? (
                <button
                  type="button"
                  onClick={() => onClick(category)}
                  className="cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-lg"
                >
                  {category.name}
                </button>
              ) : (
                category.name
              )}
            </h3>
          </div>
          {badgeTier ? (
            <div className="flex items-center shrink-0 text-accent-ink">
              {badgeStatus === 'downloading' ? (
                <IconLoader2 className="size-5 animate-spin" aria-hidden="true" />
              ) : (
                <IconCircleCheck className="size-5" aria-hidden="true" />
              )}
              <span className="text-sm font-medium ml-1">
                {badgeTier.name}
                {badgeStatus === 'downloading' &&
                  (category.downloadingTierIndexing ? ' (indexing)' : ' (downloading)')}
              </span>
            </div>
          ) : (
            <IconChevronRight className="size-5 shrink-0 text-ink-3" aria-hidden="true" />
          )}
        </div>
      </div>

      <p className="text-ink-2 grow">{category.description}</p>

      <div className="mt-4 pt-4 border-t border-line-2">
        <p className="text-sm text-ink-2 mb-2">
          {category.tiers.length} tiers available
          {!highlightedTierSlug && <span className="text-ink-3"> - Click to choose</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          {category.tiers.map((tier) => {
            const isInstalled = tier.slug === highlightedTierSlug
            return (
              <span
                key={tier.slug}
                className={classNames(
                  'text-xs px-2 py-1 rounded',
                  isInstalled
                    ? 'bg-accent-soft font-medium text-accent-ink'
                    : 'bg-surface-2 text-ink-2',
                  selectedTier?.slug === tier.slug && 'ring-1 ring-accent-ink'
                )}
              >
                {tier.name}
              </span>
            )
          })}
        </div>
        <p className="text-ink-3 text-xs mt-3">
          Size: {formatBytes(minSize, 1)} - {formatBytes(maxSize, 1)}
        </p>
      </div>
    </div>
  )
}

export default CategoryCard
