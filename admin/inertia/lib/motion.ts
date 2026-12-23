/** The `behavior` that scrollIntoView and scrollTo accept, without the DOM library's types. */
export type ScrollMotion = 'auto' | 'smooth'

type MediaQueryHost = { matchMedia?: (query: string) => { matches: boolean } }

/**
 * The behaviour for a scroll the page starts itself (scrollIntoView, window.scrollTo). An explicit
 * `behavior: 'smooth'` there wins over the CSS scroll-behavior that tokens.css turns off for
 * prefers-reduced-motion, so scripts ask here instead: an instant jump ('auto') when the user
 * prefers reduced motion, a smooth scroll otherwise.
 */
export function scrollBehavior(host: MediaQueryHost = globalThis as MediaQueryHost): ScrollMotion {
  return host.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}
