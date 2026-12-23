import { icons } from '../lib/icons'

export type { DynamicIconName } from '../lib/icons'

interface DynamicIconProps {
  icon?: keyof typeof icons
  className?: string
  /** Width and height in px: 14, 16, 20 or 24. A size class in className still wins. */
  size?: number
  stroke?: number
  onClick?: () => void
}

const DynamicIcon: React.FC<DynamicIconProps> = ({
  icon,
  className,
  size = 20,
  stroke,
  onClick,
}) => {
  if (!icon) return null

  const Icon = icons[icon]

  if (!Icon) {
    console.warn(`Icon "${icon}" not found in icon map.`)
    return null
  }

  return (
    <Icon
      className={className}
      size={size}
      strokeWidth={stroke ?? 2}
      onClick={onClick}
      aria-hidden="true"
    />
  )
}

export default DynamicIcon
