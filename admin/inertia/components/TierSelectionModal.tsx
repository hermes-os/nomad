import { useState, useEffect, useMemo } from 'react'
import { Description, Field, Label, Radio, RadioGroup } from '@headlessui/react'
import { IconCheck, IconInfoCircle } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import type { CategoryWithStatus, SpecTier, SpecResource } from '../../types/collections'
import { resolveTierResources } from '~/lib/collections'
import { formatBytes } from '~/lib/util'
import api from '~/lib/api'
import classNames from 'classnames'
import DynamicIcon, { DynamicIconName } from './DynamicIcon'
import StyledModal from './StyledModal'
import KbGuardrailModal from './KbGuardrailModal'
import { evaluateGuardrail, type GuardrailVerdict } from '~/lib/kb_guardrail'
import { useSystemInfo } from '~/hooks/useSystemInfo'
import { getPrimaryDiskInfo } from '~/hooks/useDiskDisplayData'

/**
 * Filename for the embed-estimate registry lookup. Strips the URL path so
 * patterns like `wikipedia_en_simple_` continue to match upstream filenames
 * regardless of mirror domain.
 */
function resourceFilename(resource: SpecResource): string {
  const last = resource.url.split('/').pop()
  return last && last.length > 0 ? last : resource.id
}

interface TierSelectionModalProps {
  isOpen: boolean
  onClose: () => void
  category: CategoryWithStatus | null
  selectedTierSlug?: string | null
  onSelectTier: (category: CategoryWithStatus, tier: SpecTier) => void
}

const TierSelectionModal: React.FC<TierSelectionModalProps> = ({
  isOpen,
  onClose,
  category,
  selectedTierSlug,
  onSelectTier,
}) => {
  // Local selection state - initialized from prop
  const [localSelectedSlug, setLocalSelectedSlug] = useState<string | null>(null)

  // Reset local selection when modal opens or category changes
  useEffect(() => {
    if (isOpen && category) {
      setLocalSelectedSlug(selectedTierSlug || null)
    }
  }, [isOpen, category, selectedTierSlug])

  // Pre-compute the selected tier's resources outside the JSX so hooks below
  // don't re-run on every render. Empty array when no selection.
  const selectedTierResources = useMemo<SpecResource[]>(() => {
    if (!category || !localSelectedSlug) return []
    const tier = category.tiers.find((t) => t.slug === localSelectedSlug)
    return tier ? resolveTierResources(tier, category.tiers) : []
  }, [category, localSelectedSlug])

  const embedEstimateRequest = useMemo(
    () =>
      selectedTierResources.map((r) => ({
        filename: resourceFilename(r),
        sizeBytes: Math.round(r.size_mb * 1024 * 1024),
      })),
    [selectedTierResources]
  )

  const { data: embedEstimate, isLoading: isEstimating } = useQuery({
    queryKey: ['embedEstimateBatch', embedEstimateRequest],
    queryFn: () => api.estimateEmbeddingBatch(embedEstimateRequest),
    enabled: embedEstimateRequest.length > 0,
    staleTime: 5 * 60_000,
  })

  const { data: ingestPolicySetting } = useQuery({
    queryKey: ['ingestPolicy'],
    queryFn: () => api.getSetting('rag.defaultIngestPolicy'),
  })

  // System info for the disk-free side of the guardrail. Shared queryKey with
  // the home / easy-setup pages so we don't refetch when the user already has
  // a fresh copy in cache from a sibling component.
  const { data: systemInfo } = useSystemInfo({ enabled: true })

  // Open state for the guardrail modal — separate from the tier modal so the
  // user sees the warning as an overlay without losing their tier selection
  // underneath. Cancel returns to the tier modal as-is; Proceed closes both
  // and runs the original onSelectTier path.
  const [guardrailVerdict, setGuardrailVerdict] = useState<GuardrailVerdict | null>(null)

  // Compute disk-free bytes from system info; 0 means "unknown", which the
  // guardrail helper treats as "skip the relative-disk check".
  // Must be declared before the `!category` early return so the hook count
  // stays constant across renders (category transitions null → non-null when
  // the user opens the modal).
  const freeBytes = useMemo<number>(() => {
    const primary = getPrimaryDiskInfo(systemInfo?.disk, systemInfo?.fsSize)
    if (!primary) return 0
    return Math.max(0, primary.totalSize - primary.totalUsed)
  }, [systemInfo])

  const ingestPolicy: 'Always' | 'Manual' =
    ingestPolicySetting?.value === 'Manual' ? 'Manual' : 'Always'

  if (!category) return null

  /**
   * Runs the original onSelectTier-then-onClose flow. Pulled out of
   * handleSubmit so the guardrail modal's confirm path can call it after
   * the user has consented to the large operation.
   */
  const finalizeSubmit = () => {
    if (!localSelectedSlug || !category) return
    const selectedTier = category.tiers.find((t) => t.slug === localSelectedSlug)
    if (selectedTier) {
      onSelectTier(category, selectedTier)
    }
    onClose()
  }

  const handleSubmit = () => {
    if (!localSelectedSlug || !category) return

    // Guardrail only runs when we have an estimate AND the global policy
    // would auto-index this batch. Under Manual the user has already opted
    // out of automatic ingestion, so the bulk-disk warning would be a false
    // alarm — the files would just queue as pending_decision.
    if (ingestPolicy === 'Always' && embedEstimate) {
      const verdict = evaluateGuardrail({
        estimateBytes: embedEstimate.totalBytes,
        freeBytes,
      })
      if (verdict.trips) {
        setGuardrailVerdict(verdict)
        return
      }
    }

    finalizeSubmit()
  }

  return (
    <StyledModal
      open={isOpen}
      onClose={onClose}
      onCancel={onClose}
      title={category.name}
      icon={<DynamicIcon icon={category.icon as DynamicIconName} className="text-accent-ink" size={24} />}
      confirmText="Submit"
      onConfirm={handleSubmit}
      confirmDisabled={!localSelectedSlug || (embedEstimateRequest.length > 0 && isEstimating)}
      size="lg"
    >
      <p className="text-sm text-ink-2">{category.description}</p>
      <p className="mt-4 mb-6 text-ink-2">
        Select a tier based on your storage capacity and needs. Higher tiers include all content
        from lower tiers.
      </p>

      <TierOptions
        category={category}
        selectedSlug={localSelectedSlug}
        onChange={setLocalSelectedSlug}
      />

      {/* Embedding-cost preview — visible whenever a tier is
          selected. The estimate uses #891's ratio registry to
          project how much extra disk space the AI Assistant will
          need for these files on top of the raw downloads. */}
      {localSelectedSlug && embedEstimate && embedEstimate.totalBytes > 0 && (
        <div className="mt-4 bg-surface-2 border border-line-2 rounded p-3 text-sm">
          <div className="flex items-start gap-2">
            <DynamicIcon icon="IconBrain" className="w-5 h-5 text-accent-ink flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-ink">
                <span className="font-medium">+~{formatBytes(embedEstimate.totalBytes, 1)}</span>
                {' '}of additional storage if these are indexed for the AI Assistant
                {embedEstimate.hasUnknown && (
                  <span className="text-ink-3"> (estimate excludes some files we have no prior data for)</span>
                )}
                .
              </p>
              <p className="text-ink-3 text-xs mt-1">
                {ingestPolicy === 'Always' ? (
                  <>
                    Your <strong>Auto-index</strong> setting is <strong>Always</strong>, so these files will be indexed automatically once downloaded. You can change this in the Knowledge Base settings.
                  </>
                ) : (
                  <>
                    Your <strong>Auto-index</strong> setting is <strong>Manual</strong>, so these files will sit unindexed until you opt in from the Knowledge Base settings.
                  </>
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Info note */}
      <div className="mt-4 flex items-start gap-2 text-sm text-info-fg bg-info-bg p-3 rounded">
        <IconInfoCircle size={18} className="text-info-fg flex-shrink-0 mt-0.5" aria-hidden="true" />
        <p>You can change your selection at any time. Click Submit to confirm your choice.</p>
      </div>

      {/* Inside the tier dialog, so Headless UI treats it as a nested dialog: it opens on top,
          and Cancel returns to the tier dialog with the selection kept. */}
      {guardrailVerdict && (
        <KbGuardrailModal
          isOpen={true}
          verdict={guardrailVerdict}
          onConfirm={() => {
            setGuardrailVerdict(null)
            finalizeSubmit()
          }}
          onCancel={() => setGuardrailVerdict(null)}
        />
      )}
    </StyledModal>
  )
}

type TierOptionsProps = {
  category: CategoryWithStatus
  selectedSlug: string | null
  onChange: (slug: string | null) => void
}

/**
 * The tiers as one radio group: Tab reaches the group, the arrow keys move the selection, and
 * each tier reports whether it is checked. Exported for the unit tests.
 */
export function TierOptions({ category, selectedSlug, onChange }: TierOptionsProps) {
  return (
    <RadioGroup
      value={selectedSlug}
      onChange={onChange}
      aria-label={`${category.name} tiers`}
      className="space-y-4"
    >
      {category.tiers.map((tier) => {
        const totalSize = resolveTierResources(tier, category.tiers).reduce(
          (acc, r) => acc + r.size_mb * 1024 * 1024,
          0
        )
        const isSelected = selectedSlug === tier.slug
        const includedTierName = tier.includesTier
          ? category.tiers.find((t) => t.slug === tier.includesTier)?.name
          : null
        // Only show this tier's own resources (not inherited)
        const ownResources = tier.resources
        const ownResourceCount = ownResources.length

        return (
          // Radio takes its name and description from the Label and Descriptions of an enclosing
          // Field, so the card sits inside one.
          <Field key={tier.slug}>
            <Radio
              as="div"
              value={tier.slug}
              className={classNames(
                'block border-2 rounded-lg p-5 cursor-pointer transition-[border-color,background-color,box-shadow] focus-visible:focus-ring',
                isSelected
                  ? 'border-accent-ink bg-accent-soft/40 shadow-md'
                  : 'border-line hover:border-line-strong hover:shadow-sm'
              )}
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <Label as="span" className="text-lg font-semibold text-ink">
                      {tier.name}
                    </Label>
                    {includedTierName && (
                      <span className="text-xs text-ink-3">(includes {includedTierName})</span>
                    )}
                  </div>
                  <Description as="p" className="text-ink-2 text-sm mb-3">
                    {tier.description}
                  </Description>

                  {/* Resources preview - only show this tier's own resources. The count is a
                      Description too: a radio's children are presentational, and some screen
                      readers drop them, so the count must reach the radio's description. */}
                  <div className="bg-surface-2 rounded p-3">
                    <Description as="p" className="text-xs text-ink-3 mb-2 font-medium">
                      {includedTierName ? (
                        <>
                          {ownResourceCount} additional {ownResourceCount === 1 ? 'resource' : 'resources'}
                          <span> (plus everything in {includedTierName})</span>
                        </>
                      ) : (
                        <>{ownResourceCount} {ownResourceCount === 1 ? 'resource' : 'resources'} included</>
                      )}
                    </Description>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {ownResources.map((resource, idx) => (
                        <div key={idx} className="flex items-start text-sm">
                          <IconCheck
                            size={14}
                            className="text-accent-ink mr-1.5 mt-0.5 flex-shrink-0"
                            aria-hidden="true"
                          />
                          <div>
                            <span className="text-ink">{resource.title}</span>
                            <span className="text-ink-3 text-xs ml-1">
                              ({formatBytes(resource.size_mb * 1024 * 1024, 0)})
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="ml-4 text-right flex-shrink-0">
                  <Description as="div" className="text-lg font-semibold text-ink">
                    {formatBytes(totalSize, 1)}
                  </Description>
                  <div
                    aria-hidden="true"
                    className={classNames(
                      'w-6 h-6 rounded-full border-2 flex items-center justify-center mt-2 ml-auto',
                      isSelected ? 'border-accent-ink bg-accent' : 'border-line-strong'
                    )}
                  >
                    {isSelected && <IconCheck size={16} className="text-on-accent" />}
                  </div>
                </div>
              </div>
            </Radio>
          </Field>
        )
      })}
    </RadioGroup>
  )
}

export default TierSelectionModal
