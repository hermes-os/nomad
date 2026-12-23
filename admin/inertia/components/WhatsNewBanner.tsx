import { useState } from 'react'
import { router, usePage } from '@inertiajs/react'
import Alert from '~/components/Alert'
import { releaseLine } from '~/hooks/release_line'

/**
 * Post-upgrade "what's new" banner shown on the dashboard.
 *
 * It compares the running build's release line (major.minor) with the line the
 * user last saw, remembered in localStorage, so it appears after any upgrade to a
 * new line, including a jump over several lines, and stays until dismissed. Patch
 * releases within a line already seen do not bring it back. A browser with no
 * stored line (a fresh install, or the first upgrade from a build that predates
 * this banner) shows it too, pointing at the release notes.
 *
 * `HIGHLIGHTS` holds a short list for the lines worth calling out. A line without
 * an entry still gets the banner with the release-notes link, so nothing has to be
 * bumped on release; add an entry when a release deserves one.
 */
const HIGHLIGHTS: Record<string, string[]> = {
  '1.35': [
    'Supply Depot - install curated apps or your own Docker containers.',
    'Automatic updates - Nomad, its apps and your content can keep themselves current (opt-in).',
    'Drug Reference and Translate - offline FDA drug labels, and machine translation for the Information Library.',
    'AI chat - attach images for vision models, see source citations under answers, and give the assistant standing instructions in Nomad.md.',
    'Knowledge Base collections and regional map downloads.',
  ],
}

const LAST_SEEN_KEY = 'nomad:whatsnew-last-seen'

export default function WhatsNewBanner() {
  const { appVersion } = usePage<{ appVersion: string }>().props
  // Null for builds that name no release ("dev", the "0.0.0" placeholder): no banner.
  const currentLine = releaseLine(appVersion)

  const [lastSeenLine, setLastSeenLine] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_SEEN_KEY)
    } catch {
      return null
    }
  })

  // Only surface highlights until the user has seen this release line.
  if (!currentLine || lastSeenLine === currentLine) {
    return null
  }

  const markSeen = () => {
    setLastSeenLine(currentLine)
    try {
      localStorage.setItem(LAST_SEEN_KEY, currentLine)
    } catch {
      // localStorage unavailable (private mode, etc.) — banner just re-shows
      // next load, which is acceptable.
    }
  }

  const highlights = HIGHLIGHTS[currentLine]

  return (
    <div className="flex justify-center items-center p-4 w-full">
      <Alert
        title={`What's new in v${currentLine}`}
        type="info-inverted"
        variant="solid"
        className="w-full"
        dismissible
        onDismiss={markSeen}
        buttonProps={{
          variant: 'primary',
          children: 'See release notes',
          icon: 'IconBook',
          onClick: () => {
            markSeen()
            router.visit('/docs/release-notes')
          },
        }}
      >
        {highlights ? (
          <ul className="mt-1 list-disc list-inside space-y-1 text-white text-opacity-90 text-sm leading-relaxed">
            {highlights.map((highlight) => (
              <li key={highlight}>{highlight}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-white text-opacity-90 text-sm leading-relaxed">
            {/* No stored line also means a fresh install, so only claim an update when one is known. */}
            {lastSeenLine
              ? `Nomad has been updated from v${lastSeenLine}. The release notes list everything that changed.`
              : `You are running Nomad v${currentLine}. The release notes list what is new.`}
          </p>
        )}
      </Alert>
    </div>
  )
}
