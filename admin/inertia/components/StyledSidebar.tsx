import { Link, usePage } from '@inertiajs/react'
import { IconExternalLink } from '@tabler/icons-react'
import clsx from 'clsx'

type SidebarItem = {
  name: string
  href: string
  icon?: React.ElementType
  current: boolean
  target?: string
  /** Neighbouring items with the same group are listed together under it as a small heading. */
  group?: string
}

interface StyledSidebarProps {
  title: string
  items: SidebarItem[]
}

/**
 * A titled list of navigation links: the Settings and Docs side column at lg and up, and the
 * groups in the app bar's menu drawer below that (layouts/AppShell.tsx places it). The item whose
 * href is the URL's path is the current page; one the caller marks current (the bar's section
 * links in the drawer) is shown the same way but announced as current, not as this page. Items
 * may name a group; each run of items in one group gets that name as a heading above it.
 */
const StyledSidebar: React.FC<StyledSidebarProps> = ({ title, items }) => {
  const currentPath = usePage().url.split(/[?#]/)[0]

  const groups: { name?: string; items: SidebarItem[] }[] = []
  for (const item of items) {
    const last = groups[groups.length - 1]
    if (last && last.name === item.group) last.items.push(item)
    else groups.push({ name: item.group, items: [item] })
  }

  return (
    <nav aria-label={title}>
      <h2 className="px-3 pb-2 text-sm font-semibold text-ink-2">{title}</h2>
      {groups.map((group, index) => (
        // A group name can head two runs that are not neighbours, so the key includes the index.
        <div key={`${index}:${group.name ?? ''}`}>
          {group.name && (
            <h3
              className={clsx(
                'px-3 pb-1 text-xs font-medium text-ink-3',
                index === 0 ? 'pt-1' : 'pt-4'
              )}
            >
              {group.name}
            </h3>
          )}
          <ul role="list" className="space-y-0.5">
            {group.items.map((item) => {
              const page = currentPath === item.href
              const current = page || item.current
              const external = item.target === '_blank'
              const className = clsx(
                'flex min-h-11 items-center gap-x-3 rounded-md px-3 py-2 text-sm focus-visible:focus-ring lg:min-h-9',
                current
                  ? 'bg-accent-soft font-semibold text-accent-ink'
                  : 'font-medium text-ink-2 hover:bg-surface-2 hover:text-ink'
              )
              const content = (
                <>
                  {item.icon && (
                    <item.icon aria-hidden="true" className="size-5 shrink-0" stroke={1.75} />
                  )}
                  <span className="min-w-0 flex-1">{item.name}</span>
                  {external && (
                    <>
                      <IconExternalLink
                        aria-hidden="true"
                        className="size-4 shrink-0 text-ink-3"
                        stroke={1.75}
                      />
                      <span className="sr-only">(opens in a new tab)</span>
                    </>
                  )}
                </>
              )
              return (
                <li key={item.name}>
                  {external ? (
                    <a href={item.href} target="_blank" rel="noopener noreferrer" className={className}>
                      {content}
                    </a>
                  ) : (
                    <Link
                      href={item.href}
                      className={className}
                      aria-current={page ? 'page' : current ? 'true' : undefined}
                    >
                      {content}
                    </Link>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

export default StyledSidebar
