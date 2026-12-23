import { useState } from 'react'
import { Head, Link, usePage } from '@inertiajs/react'
import { IconBug } from '@tabler/icons-react'
import NomadMark from '~/components/brand/NomadMark'
import DebugInfoModal from '~/components/DebugInfoModal'
import SettingsLayout from '~/layouts/SettingsLayout'
import { UsePageProps } from '../../types/system'

const LINKS = [
  { name: 'Documentation', href: '/docs/home' },
  { name: 'Support the project', href: '/settings/support' },
  { name: 'Legal notices', href: '/settings/legal' },
]

export default function About() {
  const { appVersion } = usePage().props as unknown as UsePageProps
  const [debugOpen, setDebugOpen] = useState(false)

  return (
    <SettingsLayout>
      <Head title="About Nomad" />
      <main className="max-w-3xl px-4 py-6 sm:px-6 lg:px-12 lg:py-8">
        <div className="flex items-center gap-4">
          <NomadMark className="size-16 shrink-0 text-accent-ink sm:size-24" />
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink">Nomad</h1>
            <p className="mt-1 text-base text-ink-2">Version {appVersion}</p>
          </div>
        </div>

        <div className="mt-8 space-y-4 text-base text-ink">
          <p>
            Nomad keeps a library, maps, reference tools and optional apps on a computer you
            control, and serves them to the phones and laptops on your network. It keeps working
            without an internet connection.
          </p>
          <p>
            It has no sign-in. Anyone who can reach it on the network can use it and change its
            settings, so keep it on a network you trust.
          </p>
        </div>

        <ul className="mt-8 flex flex-wrap gap-3">
          {LINKS.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="inline-flex h-10 items-center rounded-md border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2 focus-visible:focus-ring"
              >
                {link.name}
              </Link>
            </li>
          ))}
        </ul>

        <section className="mt-10 border-t border-line pt-6" aria-labelledby="about-debug">
          <h2 id="about-debug" className="text-base font-semibold text-ink">
            Reporting a problem
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            Debug info lists the version, the hardware, the host name, the storage path and the
            state of each app. It has no passwords, IP addresses or API keys. Copy it into a bug
            report, and read it over first if the report is public.
          </p>
          <button
            type="button"
            onClick={() => setDebugOpen(true)}
            className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2 focus-visible:focus-ring"
          >
            <IconBug className="size-4" stroke={1.75} aria-hidden="true" />
            Show debug info
          </button>
        </section>
      </main>
      <DebugInfoModal open={debugOpen} onClose={() => setDebugOpen(false)} />
    </SettingsLayout>
  )
}
