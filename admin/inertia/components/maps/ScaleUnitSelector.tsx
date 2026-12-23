type ScaleUnit = 'imperial' | 'metric' | 'nautical'

type ScaleUnitSelectorProps = {
  scaleUnit: ScaleUnit
  onChange: (unit: ScaleUnit) => void
  onMouseEnter?: () => void
}

const UNITS: Array<{ unit: ScaleUnit; label: string }> = [
  { unit: 'metric', label: 'Metric' },
  { unit: 'imperial', label: 'Imperial' },
  { unit: 'nautical', label: 'Nautical' },
]

export default function ScaleUnitSelector({
  scaleUnit,
  onChange,
  onMouseEnter,
}: ScaleUnitSelectorProps) {
  return (
    <div className="absolute bottom-[30px] left-[10px] z-[2]" onMouseEnter={onMouseEnter}>
      {/* No overflow-hidden: it would clip the focus ring. The end buttons round themselves.
          The colours are the theme's surface and accent roles, so the control follows the
          theme the way the map's other controls do not. */}
      <div
        role="group"
        aria-label="Scale units"
        className="inline-flex rounded text-[11px] font-semibold leading-none shadow-[0_0_0_2px_rgba(0,0,0,0.1)]"
      >
        {UNITS.map(({ unit, label }) => {
          const selected = scaleUnit === unit
          return (
            <button
              key={unit}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                if (!selected) onChange(unit)
              }}
              className={`cursor-pointer border-0 px-2 py-1 transition-[color,background-color] first:rounded-l last:rounded-r focus-visible:relative focus-visible:focus-ring ${
                selected
                  ? 'bg-accent text-on-accent'
                  : 'bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink'
              }`}
            >
              {label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
