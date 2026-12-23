import classNames from 'classnames'
import { JSX } from 'react'

export interface StyledSectionHeaderProps {
  title: React.ReactNode
  level?: 1 | 2 | 3 | 4 | 5 | 6
  className?: string
  /** Controls beside the heading, such as a refresh button. They wrap under it on phones. */
  actions?: React.ReactNode
}

const SIZE_BY_LEVEL: Record<number, string> = { 1: 'text-2xl', 2: 'text-xl' }

const StyledSectionHeader = ({
  title,
  level = 2,
  className,
  actions,
}: StyledSectionHeaderProps) => {
  const Heading = `h${level}` as keyof JSX.IntrinsicElements
  const heading = (
    <Heading
      className={classNames(
        SIZE_BY_LEVEL[level] ?? 'text-base',
        'font-semibold text-ink flex items-center gap-2',
        !actions && ['mb-6', className]
      )}
    >
      {title}
    </Heading>
  )

  if (!actions) return heading

  return (
    <div
      className={classNames(
        'mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between',
        className
      )}
    >
      {heading}
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </div>
  )
}

export default StyledSectionHeader
