import { Component, Suspense, lazy, useEffect, useState } from 'react'
import { Link, usePage } from '@inertiajs/react'
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react'
import {
  IconBolt,
  IconBox,
  IconHelp,
  IconHome,
  IconMenu2,
  IconMoon,
  IconSettings,
  IconSun,
  IconX,
} from '@tabler/icons-react'
import clsx from 'clsx'
import NomadMark from '~/components/brand/NomadMark'
import ChatButton from '~/components/chat/ChatButton'
import Footer from '~/components/Footer'
import StyledModal from '~/components/StyledModal'
import StyledSidebar from '~/components/StyledSidebar'
import useServiceInstalledStatus from '~/hooks/useServiceInstalledStatus'
import { useThemeContext } from '~/providers/ThemeProvider'
import { SERVICE_NAMES } from '../../constants/service_names'
import { PRIMARY_LINKS, inSection, pageTitleFromDocument } from './shell'

// The chat tree (CodeMirror, Uppy, react-markdown) is over 1 MB of script. Load it when the chat
// button is first hovered or focused, and mount the modal on the first click only.
const loadChatModal = () => import('~/components/chat/ChatModal')
const ChatModal = lazy(loadChatModal)
// A prefetch that fails stays quiet: opening the chat tries again and ChatBoundary reports it.
const prefetchChatModal = () => void loadChatModal().catch(() => {})

/**
 * Keeps a chat that cannot load, or breaks, in its own dialog. A tab left open across an update
 * asks for a chat chunk the new build no longer has; without this the error would reach
 * PageErrorBoundary and replace the whole page.
 */
export class ChatBoundary extends Component<
  { open: boolean; onClose: () => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error('The chat failed to load:', error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <StyledModal
        open={this.props.open}
        onCancel={this.props.onClose}
        onConfirm={() => window.location.reload()}
        title="The chat could not be opened"
        cancelText="Close"
        confirmText="Reload"
        size="sm"
      >
        <p className="text-ink-2">
          Nomad may have been updated since this page was loaded. Reload the page to open the chat.
        </p>
      </StyledModal>
    )
  }
}

type NavItem = React.ComponentProps<typeof StyledSidebar>['items'][number]

const LINK_ICONS: Record<string, React.ElementType> = {
  '/supply-depot': IconBox,
  '/easy-setup': IconBolt,
  '/docs/home': IconHelp,
  '/settings/system': IconSettings,
}

const ICON_BUTTON =
  'inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring'

export interface AppShellProps {
  children: React.ReactNode
  /** Section navigation (Settings, Docs): a side column at lg and up, the menu drawer below. */
  nav?: { title: string; items: NavItem[] }
  /** Wrap the page in the <main> landmark. Off where the pages bring their own (Settings). */
  landmark?: boolean
  /** The one-line footer, for pages without a sidebar. */
  footer?: boolean
  /**
   * The page fills the space under the bar and never scrolls as a whole (Maps): <main> gets a
   * definite height, which the page's root takes with h-full.
   */
  fill?: boolean
}

/** The page's own title, kept in step with the <title> the Inertia head manager writes. */
function usePageTitle(): string {
  const [title, setTitle] = useState(() => pageTitleFromDocument(document.title))
  useEffect(() => {
    const update = () => setTitle(pageTitleFromDocument(document.title))
    const observer = new MutationObserver(update)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    update()
    return () => observer.disconnect()
  }, [])
  return title
}

/**
 * The chrome around every page: one 56px app bar (mark and wordmark home link, the section links,
 * theme and chat buttons), an optional section sidebar, and the content. Everything is in normal
 * flow; nothing is drawn over the page. #main takes focus after each visit (RouteAnnouncer).
 */
export default function AppShell({
  children,
  nav,
  landmark = true,
  footer = false,
  fill = false,
}: AppShellProps) {
  const pathname = usePage().url.split(/[?#]/)[0]
  const title = usePageTitle()
  const { theme, toggleTheme } = useThemeContext()
  const { isInstalled: chatInstalled } = useServiceInstalledStatus(SERVICE_NAMES.OLLAMA)
  const [menuOpen, setMenuOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatLoaded, setChatLoaded] = useState(false)

  const isDark = theme === 'dark'
  const Main = landmark ? 'main' : 'div'
  // The bar's links fold into the menu below md; a section sidebar folds into it below lg.
  const menuOnly = nav ? 'lg:hidden' : 'md:hidden'
  const menuItems: NavItem[] = [
    { name: 'Home', href: '/home', icon: IconHome, current: false },
    ...PRIMARY_LINKS.map((link) => ({
      name: link.name,
      href: link.href,
      icon: LINK_ICONS[link.href],
      current: inSection(pathname, link.sections),
    })),
  ]

  return (
    <div
      className={clsx(
        'flex flex-col bg-canvas text-ink',
        fill ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      )}
    >
      <a
        href="#main"
        className="fixed left-2 top-2 z-50 -translate-y-20 rounded-md bg-surface px-3 py-2 text-sm font-medium text-ink shadow-md focus:translate-y-0 focus-visible:focus-ring"
      >
        Skip to content
      </a>

      {/* The bar covers the top 57px of the page, so while it is there the document keeps 4rem
          clear under it whenever it scrolls something into view: the skip link's target, a Tab
          stop, an anchor, scrollIntoView. */}
      <header className="sticky top-0 z-40 border-b border-line bg-surface print:hidden [:root:has(&)]:scroll-pt-16">
        <div className="flex h-14 items-center gap-1 px-2 sm:px-4">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className={clsx(ICON_BUTTON, menuOnly)}
            aria-label={nav ? `Open ${nav.title.toLowerCase()} menu` : 'Open menu'}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
          >
            <IconMenu2 className="size-5" stroke={1.75} aria-hidden="true" />
          </button>

          <Link
            href="/home"
            aria-current={pathname === '/home' ? 'page' : undefined}
            className="flex h-11 shrink-0 items-center gap-2 rounded-md px-2 text-ink hover:text-accent-ink focus-visible:focus-ring"
          >
            <NomadMark className="size-6 text-accent-ink" />
            <span
              className={clsx(
                'text-[15px] font-semibold tracking-[-0.01em]',
                title && 'sr-only sm:not-sr-only'
              )}
            >
              Nomad
            </span>
          </Link>

          {/* The page's title on phones, where the links are folded away; a spacer from md. */}
          <p className="min-w-0 flex-1 truncate px-1 text-center text-[15px] font-semibold md:invisible">
            {title}
          </p>

          <nav aria-label="Main" className="hidden items-center md:flex">
            {PRIMARY_LINKS.map((link) => {
              const current = inSection(pathname, link.sections)
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={pathname === link.href ? 'page' : current ? 'true' : undefined}
                  className={clsx(
                    'inline-flex h-14 items-center whitespace-nowrap px-3 text-sm font-medium focus-visible:focus-ring',
                    current
                      ? 'text-ink shadow-[inset_0_-2px_0_var(--color-accent-ink)]'
                      : 'text-ink-2 hover:text-ink'
                  )}
                >
                  {link.name}
                </Link>
              )
            })}
          </nav>

          <button
            type="button"
            onClick={toggleTheme}
            className={ICON_BUTTON}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {isDark ? (
              <IconSun className="size-5" stroke={1.75} aria-hidden="true" />
            ) : (
              <IconMoon className="size-5" stroke={1.75} aria-hidden="true" />
            )}
          </button>
          {chatInstalled && (
            <ChatButton
              onPrefetch={prefetchChatModal}
              onClick={() => {
                setChatLoaded(true)
                setChatOpen(true)
              }}
            />
          )}
        </div>
      </header>

      <Dialog open={menuOpen} onClose={setMenuOpen} className={clsx('relative z-50', menuOnly)}>
        <DialogBackdrop
          transition
          className="fixed inset-0 bg-black/50 transition-opacity duration-200 ease-out data-[closed]:opacity-0"
        />
        <div className="fixed inset-0 flex">
          <DialogPanel
            transition
            className="flex w-full max-w-xs flex-col overflow-y-auto border-r border-line bg-surface shadow-xl transition duration-200 ease-out data-[closed]:-translate-x-full"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-2">
              <DialogTitle className="flex items-center gap-2 px-2 text-[15px] font-semibold">
                <NomadMark className="size-6 text-accent-ink" />
                Menu
              </DialogTitle>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className={ICON_BUTTON}
                aria-label="Close menu"
              >
                <IconX className="size-5" stroke={1.75} aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-6 px-3 py-4">
              <div className="md:hidden">
                <StyledSidebar title="Nomad" items={menuItems} />
              </div>
              {nav && <StyledSidebar title={nav.title} items={nav.items} />}
            </div>
          </DialogPanel>
        </div>
      </Dialog>

      {nav && (
        <div className="fixed bottom-0 left-0 top-14 z-30 hidden w-72 overflow-y-auto border-r border-line bg-surface px-3 py-5 lg:block">
          <StyledSidebar title={nav.title} items={nav.items} />
        </div>
      )}

      <div className={clsx('flex min-h-0 min-w-0 flex-1 flex-col', nav && 'lg:pl-72')}>
        <Main
          id="main"
          tabIndex={-1}
          className={clsx(
            'min-w-0 flex-1 focus:outline-none',
            fill && 'relative min-h-0 overflow-hidden'
          )}
        >
          {nav ? (
            // Upstream's settings pages still offset themselves from the old fixed sidebar with
            // xl:pl-72. The shell owns that offset now, so theirs is cancelled here.
            <div className="mx-auto w-full max-w-6xl [&>[class~='xl:pl-72']]:pl-0">{children}</div>
          ) : (
            children
          )}
        </Main>
        {footer && <Footer />}
      </div>

      {chatLoaded && (
        <ChatBoundary open={chatOpen} onClose={() => setChatOpen(false)}>
          <Suspense fallback={null}>
            <ChatModal open={chatOpen} onClose={() => setChatOpen(false)} />
          </Suspense>
        </ChatBoundary>
      )}
    </div>
  )
}
