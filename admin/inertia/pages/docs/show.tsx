import { Head } from '@inertiajs/react'
import { useEffect } from 'react'
import MarkdocRenderer from '~/components/MarkdocRenderer'
import DocsLayout from '~/layouts/DocsLayout'
import { scrollBehavior } from '~/lib/motion'

/** The text of a rendered Markdoc node: a string, or its children's text joined. */
function textOf(node: any): string {
  if (typeof node === 'string') return node
  return Array.isArray(node?.children) ? node.children.map(textOf).join('') : ''
}

export default function Show({ content }: { content: any; }) {
  // The tab title, the bar's title on phones and the route announcement name the doc by its own
  // top heading ("Frequently Asked Questions") instead of "Documentation" on every page.
  const heading = content?.children?.find(
    (node: any) => node?.name === 'Heading' && node.attributes?.level === 1
  )
  const title = textOf(heading).trim() || 'Documentation'

  // Deep-link support: when arriving at /docs/<slug>#<anchor> (e.g. from a Supply Depot app's
  // "Docs" menu item), scroll to that section. The content renders synchronously from props, so a
  // double rAF lets the headings paint before we look one up.
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.replace(/^#/, ''))
    if (!hash) return
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document
          .getElementById(hash)
          ?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
      })
    )
  }, [content])

  return (
    <DocsLayout>
      <Head title={title} />
      {/* min-w-0: a flex item is never narrower than its widest line by default, so one long
          command in a code block would widen the whole page past a phone's screen. A deep link
          clears the sticky app bar through the shell's scroll padding. */}
      <div className="w-full min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-3xl">
          <MarkdocRenderer content={content} />
        </div>
      </div>
    </DocsLayout>
  )
}
