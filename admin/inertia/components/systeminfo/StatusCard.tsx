export type StatusCardProps = {
  title: string
  value: string | number
}

export default function StatusCard({ title, value }: StatusCardProps) {
  return (
    <div className="bg-surface rounded-lg p-5 border border-line">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium text-ink-2">{title}</span>
      </div>
      <div className="text-2xl font-semibold text-ink">{value}</div>
    </div>
  )
}
