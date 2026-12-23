import { IconAlertTriangle } from '@tabler/icons-react'
import StyledModal from '~/components/StyledModal'

/**
 * localStorage key for the Drug Reference disclaimer acknowledgement. Versioned:
 * bump the suffix if the disclaimer text changes materially so every browser is
 * re-prompted. Per-browser by design — a new browser/device gets the gate again.
 */
export const DRUG_DISCLAIMER_ACK_KEY = 'nomad:drugReferenceDisclaimer:v1'

export function hasAcknowledgedDrugDisclaimer(): boolean {
  if (typeof window === 'undefined') return true
  try {
    return window.localStorage.getItem(DRUG_DISCLAIMER_ACK_KEY) === 'ack'
  } catch {
    return false
  }
}

/**
 * First-open disclaimer gate for the Drug Reference. Blocks the page until the
 * user acknowledges (no backdrop / Escape dismissal). On acknowledgement the
 * acceptance is saved to this browser's localStorage so it isn't shown again on
 * this browser — other browsers/devices see it on their first open.
 */
export default function DrugDisclaimerModal({ open, onAcknowledge }: { open: boolean; onAcknowledge: () => void }) {
  const acknowledge = () => {
    try {
      window.localStorage.setItem(DRUG_DISCLAIMER_ACK_KEY, 'ack')
    } catch {
      // Private mode / storage disabled — still let them through for this session.
    }
    onAcknowledge()
  }

  // StyledModal with no onCancel and an onClose that does nothing: no Cancel button, and Escape
  // or a backdrop click leaves the gate up until the reader acknowledges it.
  return (
    <StyledModal
      open={open}
      onClose={() => {}}
      title="Before you use the Drug Reference"
      icon={<IconAlertTriangle className="text-warning-fg" aria-hidden="true" />}
      confirmText="I understand — continue"
      confirmVariant="primary"
      onConfirm={acknowledge}
      size="md"
    >
      <div className="space-y-3 text-sm text-ink-2">
        <p>
          This tool shows general health information from official <strong>FDA drug labels</strong> and
          matches symptoms to over-the-counter options. It is provided for <strong>information only</strong>.
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            It is <strong>not medical advice</strong> and not a substitute for a doctor, pharmacist, or nurse.
          </li>
          <li>
            It is <strong>not a drug-interaction checker</strong>. Always read each product&rsquo;s full label
            and check with a professional before combining medicines.
          </li>
          <li>
            Situation matches come from label text, not clinical recommendations — they can be incomplete or
            include products you wouldn&rsquo;t expect.
          </li>
          <li>
            Always follow the directions on the <strong>actual product you have</strong>; dosages and warnings
            differ between products.
          </li>
          <li>
            In an emergency, or if symptoms are severe, worsening, or you&rsquo;re unsure,{' '}
            <strong>contact a medical professional or call emergency services</strong>.
          </li>
        </ul>
        <p className="text-xs text-ink-3">
          Data is from openFDA (U.S. FDA, public domain). Nomad is not affiliated with or endorsed by the FDA.
        </p>
      </div>
    </StyledModal>
  )
}
