export function List({
  ordered = false,
  start,
  children,
}: {
  ordered?: boolean
  start?: number
  children: React.ReactNode
}) {
  const className = ordered
    ? 'list-decimal list-outside ml-6 mb-5 space-y-2 marker:text-ink-2'
    : 'list-disc list-outside ml-6 mb-5 space-y-2 marker:text-ink-3'
  const Tag = ordered ? 'ol' : 'ul'
  return (
    // @ts-ignore
    <Tag start={ordered ? start : undefined} className={className}>
      {children}
    </Tag>
  )
}
