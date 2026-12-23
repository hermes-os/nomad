/**
 * The pure parts of the app shell (AppShell.tsx, RouteAnnouncer.tsx) and of the title template
 * in app.tsx. No DOM or Vite APIs here, so tests/unit/app_shell.spec.ts can import this module.
 */

export const APP_NAME = 'Nomad'

/**
 * The app bar's links, in order. Home is the mark and wordmark on the bar's left. A link is
 * current anywhere in its sections; About renders in the Settings layout, so it is Settings too.
 */
export const PRIMARY_LINKS = [
  { name: 'Supply Depot', href: '/supply-depot', sections: ['/supply-depot'] },
  { name: 'Easy Setup', href: '/easy-setup', sections: ['/easy-setup'] },
  { name: 'Docs', href: '/docs/home', sections: ['/docs'] },
  { name: 'Settings', href: '/settings/system', sections: ['/settings', '/about'] },
] as const

const BASE = 'http://nomad.invalid'

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Whether a path is in one of a bar link's sections, such as any page under /settings. */
export function inSection(pathname: string, sections: readonly string[]): boolean {
  return sections.some((section) => pathname === section || pathname.startsWith(`${section}/`))
}

/**
 * The browser tab title for a page's <Head title>, naming the product once. Upstream pages still
 * hard-code it ("Advanced Settings | Nomad"), so a trailing "| Nomad" or "- Nomad" is dropped
 * first. A title that names it already ("Welcome to Nomad", a doc's heading) stays as it is; any
 * other gets " - Nomad". No title (the home page) is the product name alone.
 */
export function formatDocumentTitle(title: string, appName: string = APP_NAME): string {
  const name = escapeRegExp(appName)
  const page = title.replace(new RegExp(`\\s*[|-]\\s*${name}\\s*$`, 'i'), '').trim()
  if (!page || page.toLowerCase() === appName.toLowerCase()) return appName
  return new RegExp(`(^|\\W)${name}(\\W|$)`, 'i').test(page) ? page : `${page} - ${appName}`
}

/** A page's own title read back from document.title: '' on a page with no title of its own. */
export function pageTitleFromDocument(documentTitle: string, appName: string = APP_NAME): string {
  const suffix = new RegExp(`\\s+-\\s+${escapeRegExp(appName)}$`)
  const page = documentTitle.trim().replace(suffix, '')
  return page === appName ? '' : page
}

/** True when a visit reached another page, not only another query or hash on the same one. */
export function isNewPage(previousUrl: string, nextUrl: string): boolean {
  return new URL(previousUrl, BASE).pathname !== new URL(nextUrl, BASE).pathname
}
