import classNames from '~/lib/classNames'

interface InfoCardProps {
  title: string
  icon?: React.ReactNode
  data: Array<{
    label: string
    value: string | number | undefined
  }>
  variant?: 'default' | 'bordered' | 'elevated'
}

export default function InfoCard({ title, icon, data, variant = 'default' }: InfoCardProps) {
  // A flat card: the variants differ only in their edge. Nothing here is clickable, so nothing
  // lifts on hover.
  const getVariantStyles = () => {
    switch (variant) {
      case 'bordered':
        return 'border-2 border-accent'
      default:
        return 'border border-line'
    }
  }

  return (
    <div className={classNames('rounded-lg bg-surface', getVariantStyles())}>
      <div className="flex items-center gap-3 border-b border-line-2 px-5 py-4">
        {icon && <div className="text-ink-2">{icon}</div>}
        <h3 className="text-base font-semibold text-ink">{title}</h3>
      </div>
      <dl className="px-5 py-2">
        {data.map((item, index) => (
          <div
            key={index}
            className="flex justify-between items-center gap-4 py-2.5 border-b border-line-2 last:border-b-0"
          >
            <dt className="text-sm text-ink-2">{item.label}</dt>
            <dd className="min-w-0 break-words text-sm font-medium text-right text-ink tabular-nums">
              {item.value || 'N/A'}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
