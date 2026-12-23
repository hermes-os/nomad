import { Head } from '@inertiajs/react'
import SettingsLayout from '~/layouts/SettingsLayout'
import CreatorPacksSection from '~/components/CreatorPacksSection'
import ActiveDownloads from '~/components/ActiveDownloads'
import useCreatorPacks from '~/hooks/useCreatorPacks'

export default function CreatorPacksPage() {
  const { configured } = useCreatorPacks()

  return (
    <SettingsLayout>
      <Head title="Creator Packs" />
      <div className="xl:pl-72 w-full">
        <main className="px-4 sm:px-6 lg:px-12 py-6 lg:py-8">
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink mb-2">Creator Packs</h1>
          <p className="text-text-muted mb-4">
            Install branded video collections from creators. Packs download in the background and
            play offline through Kiwix.
          </p>

          {configured ? (
            <>
              <CreatorPacksSection allowUninstall />
              {/* Nothing renders here while idle; the section's heading brings its own margin. */}
              <ActiveDownloads filetype="zim" withHeader />
            </>
          ) : (
            <p className="text-text-muted mt-4">
              Creator Packs aren&apos;t available on this build.
            </p>
          )}
        </main>
      </div>
    </SettingsLayout>
  )
}
