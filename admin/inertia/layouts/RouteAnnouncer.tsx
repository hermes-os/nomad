import { useEffect, useState } from 'react'
import { router } from '@inertiajs/react'
import { APP_NAME, isNewPage, pageTitleFromDocument } from './shell'

/** Time for the Inertia head manager to write the new page's <title> (it debounces by 1 ms). */
const TITLE_SETTLE_MS = 100

/**
 * Inertia swaps pages in place, so the browser neither moves focus nor announces the new page:
 * keyboard users restart at the top of the document and screen readers hear nothing. After each
 * visit that puts a new page in place this moves focus to the page's #main (when the old page
 * took focus away with it), and after each visit to another path it announces the new title in a
 * polite live region. Mounted once, in app.tsx, so the region exists before its text changes.
 */
export default function RouteAnnouncer() {
  const [announcement, setAnnouncement] = useState('')

  useEffect(() => {
    let lastUrl = window.location.href
    let lastMain = document.getElementById('main')
    let timer: ReturnType<typeof setTimeout> | undefined

    // When a visit put a new page in place (a new #main) and the focused element went with the
    // old one, the new page's content takes focus. A partial reload or a poll keeps its #main,
    // so it never moves focus; neither does the first load, which keeps its page.
    const refocus = () => {
      const main = document.getElementById('main')
      const replaced = main !== lastMain
      lastMain = main
      const active = document.activeElement
      if (replaced && (!active || active === document.body || !active.isConnected)) {
        main?.focus({ preventScroll: true })
      }
    }

    const stopNavigate = router.on('navigate', () => {
      refocus()
      const url = window.location.href
      const moved = isNewPage(lastUrl, url)
      lastUrl = url
      // The first load, a filter that only changes the query, and an anchor announce nothing.
      if (!moved) return
      clearTimeout(timer)
      setAnnouncement('')
      timer = setTimeout(
        () => setAnnouncement(pageTitleFromDocument(document.title) || APP_NAME),
        TITLE_SETTLE_MS
      )
    })
    // A visit to the page already open (its own link, a form that returns to it) replaces the
    // history entry instead of adding one, and Inertia fires no navigate event for that.
    const stopSuccess = router.on('success', refocus)
    return () => {
      stopNavigate()
      stopSuccess()
      clearTimeout(timer)
    }
  }, [])

  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      {announcement}
    </div>
  )
}
