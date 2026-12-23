import { useId, useState } from 'react'
import { IconChevronDown } from '@tabler/icons-react'
import DrugResultRow from './DrugResultRow'
import type { DrugSearchResult } from '../../../types/drug_reference'
import { PRODUCT_TYPES } from '../../../types/drug_reference'

export interface IngredientGrouping {
  key: string
  /** Display name (title-cased ingredient list). */
  label: string
  /** True when this group is a single active ingredient (ranked above combos). */
  single: boolean
  products: DrugSearchResult[]
}

/**
 * A collapsible "active ingredient → its products" group for the drug-name search.
 * A single-product group renders as a plain (ingredient-first) row; multi-product
 * groups collapse behind the ingredient name so the list stays scannable.
 */
export default function IngredientGroup({
  group,
  defaultOpen = false,
}: {
  group: IngredientGrouping
  /** Expand this group on first render (used for the top/first result group). */
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()

  if (group.products.length === 1) {
    return <DrugResultRow result={group.products[0]} />
  }

  const anyOtc = group.products.some((p) => p.product_type === PRODUCT_TYPES.OTC)
  const anyRx = group.products.some((p) => p.product_type === PRODUCT_TYPES.RX)

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-surface-2 transition-[color,background-color] focus-visible:focus-ring focus-visible:-outline-offset-2"
      >
        <IconChevronDown
          size={16}
          aria-hidden="true"
          className={`flex-shrink-0 text-ink-3 transition-transform ${open ? 'rotate-0' : '-rotate-90'}`}
        />
        <span className="font-semibold text-sm text-ink truncate">{group.label}</span>
        {anyOtc && (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-success-bg text-success-fg border border-success-border flex-shrink-0">
            OTC
          </span>
        )}
        {anyRx && (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-warning-bg text-warning-fg border border-warning-border flex-shrink-0">
            Rx
          </span>
        )}
        <span className="ml-auto text-xs text-ink-3 flex-shrink-0">
          {group.products.length} products
        </span>
      </button>
      {open && (
        <div id={panelId} className="divide-y divide-line/40 border-t border-line/30 bg-canvas/10">
          {group.products.map((d) => (
            <DrugResultRow key={d.id} result={d} brandFirst />
          ))}
        </div>
      )}
    </div>
  )
}
