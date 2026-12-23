import { Link } from '@inertiajs/react'

/**
 * One quiet line under the pages without a sidebar. The version, the build details and Debug
 * Info live on the About page (Settings > About Nomad), so the chrome carries no build string.
 */
export default function Footer() {
  return (
    <footer className="border-t border-line">
      <nav
        aria-label="Footer"
        className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 px-4 py-3 text-sm text-ink-2"
      >
        <Link
          href="/about"
          className="whitespace-nowrap rounded-sm py-2 hover:text-ink hover:underline focus-visible:focus-ring"
        >
          About Nomad
        </Link>
        <Link
          href="/settings/legal"
          className="whitespace-nowrap rounded-sm py-2 hover:text-ink hover:underline focus-visible:focus-ring"
        >
          Legal Notices
        </Link>
      </nav>
    </footer>
  )
}
