import { Head, Link } from '@inertiajs/react'
import AppLayout from '~/layouts/AppLayout'
import { IconArrowLeft, IconAlertTriangle, IconFirstAidKit } from '@tabler/icons-react'
import type { DrugLabelDetail } from '../../../types/drug_reference'
import type { ConditionSummary } from '../../../types/conditions'
import { PRODUCT_TYPES } from '../../../types/drug_reference'
import LabelBlocks from '../../components/drug-reference/LabelBlocks'

interface PageProps {
  label: DrugLabelDetail
  /** Curated situations this label treats (matched from its indications text). */
  situations?: ConditionSummary[]
}

type LabelSectionKey = Extract<
  keyof DrugLabelDetail,
  | 'indications'
  | 'contraindications'
  | 'warnings'
  | 'when_using'
  | 'stop_use'
  | 'drug_interactions'
  | 'dosage'
>

/**
 * The label sections after the Boxed Warning, in display order. Each renders
 * only when the label has that text.
 *
 * The order is the OTC Drug Facts panel's (21 CFR 201.66: Uses, then every
 * Warning, then Directions), with Contraindications leading the warnings as the
 * prescription format does: a reader scanning for "how much" passes the age
 * limits, "do not use if" and "stop use" text before reaching the dose, instead
 * of stopping at Directions with the warnings unread below it. Kept as one
 * array so a change of order is a one-line, reviewable diff.
 */
const LABEL_SECTIONS: { key: LabelSectionKey; title: string; footnote?: string }[] = [
  { key: 'indications', title: 'Indications & Usage' },
  { key: 'contraindications', title: 'Contraindications' },
  { key: 'warnings', title: 'Warnings' },
  { key: 'when_using', title: 'When Using' },
  { key: 'stop_use', title: 'Stop Use' },
  {
    key: 'drug_interactions',
    title: 'Drug Interactions',
    footnote: 'Single-drug label information — not a cross-drug interaction checker',
  },
  { key: 'dosage', title: 'Dosage & Administration' },
]

/**
 * Drug Reference detail page.
 *
 * Renders the Boxed Warning first as a prominent red callout, then the label
 * sections in LABEL_SECTIONS order (warnings before dosage), then the curated
 * "Commonly used for" chips. Drug Interactions carries a note that this is
 * single-drug label text.
 */
export default function DrugReferenceShow({ label, situations = [] }: PageProps) {
  const isRx = label.product_type === PRODUCT_TYPES.RX
  const isOtc = label.product_type === PRODUCT_TYPES.OTC

  return (
    <AppLayout compact>
      <Head title={label.brand_name ?? label.generic_name ?? 'Drug Detail'} />

      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* Back nav + comparison entry */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <Link
            href="/drug-reference"
            className="inline-flex items-center gap-1 rounded-sm text-sm text-accent-ink hover:underline focus-visible:focus-ring"
          >
            <IconArrowLeft size={16} />
            Drug Reference
          </Link>
          <Link
            href={`/drug-reference/interactions?ids=${label.id}`}
            className="text-xs px-2.5 py-1 rounded border border-accent text-accent-ink hover:bg-accent hover:text-on-accent transition-[color,background-color] focus-visible:focus-ring"
          >
            Add to interaction comparison
          </Link>
        </div>

        {/* ── Header ──────────────────────────────────────────────────────── */}
        <div className="mb-6">
          <div className="flex flex-wrap items-start gap-2 mb-1">
            <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink">
              {label.brand_name ?? label.generic_name ?? 'Unknown Drug'}
            </h1>
            {/* OTC / Rx badge */}
            {isRx && (
              <span className="inline-block mt-1 px-2 py-0.5 rounded text-xs font-semibold bg-warning-bg text-warning-fg border border-warning-border">
                Rx
              </span>
            )}
            {isOtc && (
              <span className="inline-block mt-1 px-2 py-0.5 rounded text-xs font-semibold bg-success-bg text-success-fg border border-success-border">
                OTC
              </span>
            )}
          </div>

          {label.brand_name && label.generic_name && (
            <p className="text-base text-ink-2 italic">{label.generic_name}</p>
          )}

          <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
            {label.manufacturer && (
              <div>
                <dt className="inline font-semibold">Manufacturer: </dt>
                <dd className="inline">{label.manufacturer}</dd>
              </div>
            )}
            {label.route && (
              <div>
                <dt className="inline font-semibold">Route: </dt>
                <dd className="inline">{label.route}</dd>
              </div>
            )}
            {label.product_ndc && (
              <div>
                <dt className="inline font-semibold">NDC: </dt>
                <dd className="inline font-mono text-xs">{label.product_ndc}</dd>
              </div>
            )}
            {label.source_updated_at && (
              <div>
                <dt className="inline font-semibold">Label date: </dt>
                <dd className="inline">{label.source_updated_at}</dd>
              </div>
            )}
          </dl>
        </div>

        {/* ── Label sections, Drug Facts order ───────────────────────────────── */}

        {/* Boxed Warning — red callout, most serious, always first */}
        {label.boxed_warning && (
          <section className="mb-6 border-2 border-danger-solid rounded-lg p-4 bg-danger-bg">
            <div className="flex items-center gap-2 mb-2">
              <IconAlertTriangle size={20} className="text-danger-fg flex-shrink-0" />
              <h2 className="text-base font-bold text-danger-fg uppercase tracking-wide">
                Boxed Warning
              </h2>
            </div>
            <LabelBlocks text={label.boxed_warning} tone="danger" />
          </section>
        )}

        {LABEL_SECTIONS.map(({ key, title, footnote }) => {
          const body = label[key]
          return body ? (
            <LabelSection key={key} title={title} body={body} footnote={footnote} />
          ) : null
        })}

        {/* Reverse link — curated situations this label treats. The other half of
            the symbiotic surface: each chip jumps back to Drug Reference with the
            situation pre-searched. Last, after the label's own text, because the
            match comes from indication wording and can be loose; the warnings and
            dose above are the label's words, these are ours. */}
        {situations.length > 0 && (
          <section className="mb-6 rounded-2xl border border-line bg-surface-2 p-4">
            <div className="mb-2 flex items-center gap-2">
              <IconFirstAidKit size={18} className="flex-shrink-0 text-success-fg" />
              <h2 className="text-sm font-bold uppercase tracking-wide text-ink">
                Commonly used for
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              {situations.map((s) => (
                <Link
                  key={s.slug}
                  href={`/drug-reference?situation=${encodeURIComponent(s.slug)}`}
                  className="rounded-full border border-success-solid/40 bg-surface px-3 py-1 text-sm text-success-fg transition-[color,background-color,border-color] hover:border-success-solid hover:bg-success-solid hover:text-on-accent focus-visible:focus-ring"
                >
                  {s.label}
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* ── Footer citation ───────────────────────────────────────────────── */}
        <footer className="mt-8 pt-4 border-t border-line-2 text-xs text-ink-2 space-y-1">
          <p>
            <strong>Source:</strong> U.S. Food &amp; Drug Administration drug labeling, via{' '}
            <strong>openFDA</strong> — public domain (CC0 1.0). Nomad is not affiliated with or
            endorsed by the FDA.
          </p>
          <p>
            Do not rely on this data to make decisions regarding medical care. While every effort
            is made to ensure accuracy, you should assume all results are unvalidated.
          </p>
          {label.set_id && (
            <p className="font-mono text-ink-3">set_id: {label.set_id}</p>
          )}
          <p className="text-ink-3">Last refreshed: {label.ingested_at.slice(0, 10)}</p>
        </footer>
      </div>
    </AppLayout>
  )
}

// ─── Section component ────────────────────────────────────────────────────────

function LabelSection({
  title,
  body,
  footnote,
}: {
  title: string
  body: string
  footnote?: string
}) {
  return (
    <section className="mb-6">
      <h2 className="text-base font-bold text-ink mb-2 border-b border-line pb-1">{title}</h2>
      <LabelBlocks text={body} />
      {footnote && (
        <p className="mt-2 text-xs text-ink-2 italic">{footnote}</p>
      )}
    </section>
  )
}
