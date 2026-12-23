import { Head, Link } from '@inertiajs/react'
import { IconArrowLeft, IconLeaf } from '@tabler/icons-react'
import AppLayout from '~/layouts/AppLayout'
import SafetyBanner from '~/components/conditions/SafetyBanner'
import RemedySafetyNote from '~/components/conditions/RemedySafetyNote'
import DrugResultRow from '~/components/drug-reference/DrugResultRow'
import type { ConditionSummary, NaturalRemedy } from '../../../types/conditions'
import { remedySourceName } from '../../../util/conditions'
import type { DrugSearchResult } from '../../../types/drug_reference'

interface PageProps {
  condition: ConditionSummary | null
  drugs: DrugSearchResult[]
  remedies: NaturalRemedy[]
  drugRowCount: number
}

/**
 * "When to use what" — condition detail page.
 *
 * Header (condition label + category) + a prominent SafetyBanner + the OTC-first
 * list of drugs whose FDA label indications match this situation. Each row links
 * to its existing Drug Reference detail page. The empty state distinguishes
 * "no FDA data yet" (drugRowCount === 0 → point to Drug Reference) from
 * "data present, but nothing matched this situation".
 */
export default function ConditionsShow({ condition, drugs, remedies, drugRowCount }: PageProps) {
  const label = condition?.label ?? 'Condition'
  const noData = drugRowCount === 0

  return (
    <AppLayout compact>
      <Head title={label} />

      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* Back nav */}
        <div className="mb-4">
          <Link
            href="/drug-reference"
            className="inline-flex items-center gap-1 rounded-sm text-sm text-accent-ink hover:underline focus-visible:focus-ring"
          >
            <IconArrowLeft size={16} />
            Drug Reference
          </Link>
        </div>

        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink">{label}</h1>
          {condition?.category && (
            <p className="text-sm text-ink-2 mt-0.5">{condition.category}</p>
          )}
        </div>

        {/* Safety banner — hard ship requirement, top of content. */}
        <SafetyBanner />

        {/* Drug list / empty states */}
        {noData ? (
          <div className="border-2 border-dashed border-line-strong rounded-lg p-8 text-center">
            <p className="text-lg font-semibold mb-2 text-ink">No drug data yet</p>
            <p className="mb-6 text-ink-2">
              Download the offline FDA drug labels from Drug Reference to see matches for this
              situation.
            </p>
            {/* One link styled as a primary button: a button inside a link is two tab stops. */}
            <Link
              href="/drug-reference"
              className="inline-block rounded bg-accent px-4 py-2 text-sm font-medium text-on-accent transition-[color,background-color] hover:bg-accent-hover focus-visible:focus-ring"
            >
              Go to Drug Reference
            </Link>
          </div>
        ) : drugs.length === 0 ? (
          <div className="text-center py-8 text-ink-3">
            No over-the-counter drugs match &ldquo;{label}&rdquo; in the current label data. Try
            searching by drug name in{' '}
            <Link href="/drug-reference" className="rounded-sm text-accent-ink underline hover:no-underline focus-visible:focus-ring">
              Drug Reference
            </Link>
            .
          </div>
        ) : (
          <>
            <div className="flex items-baseline justify-between mb-2">
              <h2 className="text-base font-semibold text-ink">Over-the-counter options</h2>
              <span className="text-xs text-ink-3">
                {drugs.length} result{drugs.length !== 1 ? 's' : ''}
              </span>
            </div>
            <div className="divide-y divide-line border border-line rounded-lg bg-surface overflow-hidden">
              {drugs.map((d) => (
                <DrugResultRow key={`${d.id}`} result={d} />
              ))}
            </div>
          </>
        )}

        {/* ── Natural remedies section (Phase 2) ───────────────────────────── */}
        {remedies.length > 0 && (
          <div className="mt-8">
            <div className="flex items-center gap-2 mb-3">
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2">
                <IconLeaf size={16} />
              </span>
              <h2 className="text-base font-semibold text-ink-2">Natural remedies</h2>
              <span className="text-xs text-ink-3 ml-auto">
                {remedies.length} {remedies.length !== 1 ? 'remedies' : 'remedy'}
              </span>
            </div>

            {/* Safety note — co-located with the affirmative remedy guidance,
                not just the page-top banner (upstream PR #1040 requirement). */}
            <div className="mb-3">
              <RemedySafetyNote />
            </div>

            <div className="space-y-3">
              {remedies.map((r) => (
                <NaturalRemedyCard key={r.slug} remedy={r} />
              ))}
            </div>

            {/* Plain-text credit — no link-out; the reference is fully bundled. */}
            <p className="mt-3 text-xs text-ink-3">
              Sources: NCCIH &ldquo;Herbs at a Glance&rdquo; (NIH) and US-government health
              guidance (CDC, MedlinePlus/NLM, FDA). Public domain (US government works).
            </p>
          </div>
        )}

        {/* ── Source citation ───────────────────────────────────────────────── */}
        <footer className="mt-8 pt-4 border-t border-line text-xs text-ink-3 space-y-1">
          <p>
            <strong>Source:</strong> U.S. Food &amp; Drug Administration drug labeling, via{' '}
            <strong>openFDA</strong> — public domain (CC0 1.0). Nomad is not affiliated with or
            endorsed by the FDA.
          </p>
          <p>
            Matches are FDA label-indication text, not medical recommendations. Do not rely on this
            data to make decisions regarding medical care.
          </p>
        </footer>
      </div>
    </AppLayout>
  )
}

// ─── Natural remedy card ──────────────────────────────────────────────────────

function NaturalRemedyCard({ remedy }: { remedy: NaturalRemedy }) {
  return (
    <div className="rounded-lg border border-line bg-surface overflow-hidden">
      {/* Card header */}
      <div className="flex items-start justify-between gap-2 bg-surface-2 px-4 py-3 border-b border-line">
        <div>
          <p className="font-semibold text-sm text-ink-2">
            {remedy.name}
            <span className="ml-2 inline-block rounded-full bg-canvas px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-2 align-middle">
              {remedy.kind === 'self-care' ? 'Self-care' : 'Herb'}
            </span>
          </p>
          {remedy.commonNames.length > 0 && (
            <p className="text-xs text-ink-3 mt-0.5">{remedy.commonNames.join(', ')}</p>
          )}
        </div>
        {/* Plain-text attribution — deliberately NOT a link. The card is fully
            self-contained for offline use; nothing on it needs internet. */}
        <span className="flex-shrink-0 text-xs text-ink-3 mt-0.5">
          Source: {remedySourceName(remedy)}
        </span>
      </div>

      {/* Card body */}
      <div className="px-4 py-3 space-y-2 text-sm">
        <p className="text-ink">{remedy.uses}</p>
        {remedy.how && (
          <p className="text-xs text-ink bg-surface-2 rounded px-2 py-1.5 border border-line">
            <strong>How:</strong> {remedy.how}
          </p>
        )}
        <p className="text-xs text-ink-2 border-l-2 border-line pl-2">
          <strong className="text-ink-2">Evidence:</strong> {remedy.evidence}
        </p>
        <p className="text-xs text-danger-fg bg-danger-bg rounded px-2 py-1.5 border border-danger-border">
          <strong>Cautions:</strong> {remedy.cautions}
        </p>
      </div>
    </div>
  )
}
