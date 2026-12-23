import { Head, router } from '@inertiajs/react'
import AppLayout from '~/layouts/AppLayout'
import StyledButton from '~/components/StyledButton'
import Alert from '~/components/Alert'
import useInternetStatus from '~/hooks/useInternetStatus'
import useServiceInstallationActivity from '~/hooks/useServiceInstallationActivity'
import InstallActivityFeed from '~/components/InstallActivityFeed'
import ActiveDownloads from '~/components/ActiveDownloads'
import StyledSectionHeader from '~/components/StyledSectionHeader'

export default function EasySetupWizardComplete() {
  const { isOnline } = useInternetStatus()
  const installActivity = useServiceInstallationActivity()

  return (
    <AppLayout>
      <Head title="Easy Setup Wizard Complete" />
      <h1 className="sr-only">Easy Setup Complete</h1>
      {!isOnline && (
        <Alert
          title="No Internet Connection"
          message="It looks like you're not connected to the internet. Installing apps and downloading content will require an internet connection."
          type="warning"
          variant="standard"
          className="mb-8"
        />
      )}
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="bg-surface-primary rounded-md shadow-md p-6">
          <StyledSectionHeader title="App Installation Activity" className=" mb-4" />
          {/* The feed holds only what arrived since this page loaded, so after a reload it starts
              empty while installs carry on in the background. */}
          {installActivity.length > 0 ? (
            <InstallActivityFeed
              activity={installActivity}
              className="!shadow-none border-line border"
            />
          ) : (
            <p className="text-sm text-ink-3">
              No new install steps since this page loaded. Installs started earlier keep running in
              the background.
            </p>
          )}
          <ActiveDownloads withHeader />
          <Alert
            title="Running in the Background"
            message='Feel free to leave this page at any time - your app installs and downloads will continue in the background! Please note, the Information Library (if installed) may be unavailable until all initial downloads complete.'
            type="info"
            variant="standard"
            className='mt-12'
          />
          <div className="flex justify-center mt-8 pt-4 border-t border-desert-stone-light">
            <div className="flex space-x-4">
              <StyledButton onClick={() => router.visit('/home')} icon="IconHome">
                Go to Home
              </StyledButton>
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
