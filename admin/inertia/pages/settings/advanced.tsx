import { Head } from '@inertiajs/react'
import { useState } from 'react'
import SettingsLayout from '~/layouts/SettingsLayout'
import StyledButton from '~/components/StyledButton'
import StyledSectionHeader from '~/components/StyledSectionHeader'
import Alert from '~/components/Alert'
import Input from '~/components/inputs/Input'
import { useNotifications } from '~/context/NotificationContext'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import api from '~/lib/api'

export default function AdvancedPage(props: {
  advanced: {
    internetStatusTestUrl: string
    internetStatusTestUrlEnvOverride: boolean
    serviceLogsUrl: string
  }
}) {
  const { addNotification } = useNotifications()
  const queryClient = useQueryClient()
  const { internetStatusTestUrlEnvOverride } = props.advanced

  const [internetStatusTestUrl, setInternetStatusTestUrl] = useState(
    props.advanced.internetStatusTestUrl ?? ''
  )
  const [testUrlError, setTestUrlError] = useState<string | null>(null)

  const [serviceLogsUrl, setServiceLogsUrl] = useState(props.advanced.serviceLogsUrl ?? '')
  const [serviceLogsUrlError, setServiceLogsUrlError] = useState<string | null>(null)

  // Mirror the backend's format check (admin/app/validators/settings.ts) for instant feedback.
  // The backend remains the source of truth: it also refuses loopback and link-local hosts, and
  // its 422 reason is shown in the same place.
  function validateTestUrl(value: string): string | null {
    if (value.trim() === '') return null // empty clears the setting
    try {
      const url = new URL(value)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return 'Test URL must use http or https.'
      }
    } catch {
      return 'Test URL must be a valid URL (e.g. "https://example.com").'
    }
    return null
  }

  const updateTestUrlMutation = useMutation({
    mutationFn: async (value: string) => {
      return await api.updateSetting('system.internetStatusTestUrl', value)
    },
    onSuccess: (data) => {
      // No data: the request failed and api.ts has already shown the error.
      if (data) addNotification({ message: 'Setting updated successfully.', type: 'success' })
    },
    onError: (error) => {
      // The server's reason for refusing the value.
      const msg = error.message || 'There was an error updating the setting. Please try again.'
      setTestUrlError(msg)
      addNotification({ message: msg, type: 'error' })
    },
  })

  function handleSaveTestUrl() {
    const trimmed = internetStatusTestUrl.trim()
    const validationError = validateTestUrl(trimmed)
    if (validationError) {
      setTestUrlError(validationError)
      return
    }
    setTestUrlError(null)
    updateTestUrlMutation.mutate(trimmed)
  }

  // Mirrors the backend's `ui.serviceLogsUrl` validation
  // (admin/app/validators/settings.ts). A bare host is accepted — normalizeCustomUrl
  // prepends http:// before it reaches an href.
  function validateServiceLogsUrl(value: string): string | null {
    if (value.trim() === '') return null // empty clears the override
    const trimmed = value.trim()
    const isHttpUrl = /^https?:\/\//i.test(trimmed)
    if (!isHttpUrl && /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
      return 'Service logs URL must use http or https.'
    }
    try {
      const url = new URL(isHttpUrl ? trimmed : `http://${trimmed}`)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return 'Service logs URL must use http or https.'
      }
    } catch {
      return 'Service logs URL must be a valid URL (e.g. "https://logs.example.com").'
    }
    return null
  }

  const updateServiceLogsUrlMutation = useMutation({
    mutationFn: async (value: string) => {
      return await api.updateSetting('ui.serviceLogsUrl', value)
    },
    onSuccess: (data) => {
      // No data: the request failed and api.ts has already shown the error.
      if (!data) return
      // The sidebar reads this setting through useSystemSetting; refresh it so the
      // link picks up the new address without a page reload.
      queryClient.invalidateQueries({ queryKey: ['system-setting', 'ui.serviceLogsUrl'] })
      addNotification({ message: 'Setting updated successfully.', type: 'success' })
    },
    onError: (error) => {
      // The server's reason for refusing the value.
      const msg = error.message || 'There was an error updating the setting. Please try again.'
      setServiceLogsUrlError(msg)
      addNotification({ message: msg, type: 'error' })
    },
  })

  function handleSaveServiceLogsUrl() {
    const trimmed = serviceLogsUrl.trim()
    const validationError = validateServiceLogsUrl(trimmed)
    if (validationError) {
      setServiceLogsUrlError(validationError)
      return
    }
    setServiceLogsUrlError(null)
    updateServiceLogsUrlMutation.mutate(trimmed)
  }

  return (
    <SettingsLayout>
      <Head title="Advanced" />
      <div className="xl:pl-72 w-full">
        <main className="px-4 sm:px-6 lg:px-12 py-6 lg:py-8">
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink mb-4">Advanced</h1>
          <p className="text-text-muted mb-4">
            Advanced configuration for operators. These settings are optional — the defaults work
            for most deployments.
          </p>

          <StyledSectionHeader title="Connectivity" className="mt-8 mb-4" />
          <div className="bg-surface-primary rounded-lg border border-line p-5 sm:p-6">
            <p className="text-sm text-text-secondary mb-4">
              Nomad periodically checks whether it can reach the internet. By default it probes
              Cloudflare's utility endpoint with a few fallbacks. Set a custom endpoint below if your
              network blocks the defaults. Leave blank to use the built-in defaults.
            </p>

            {internetStatusTestUrlEnvOverride && (
              <Alert
                type="info"
                variant="bordered"
                title="Managed by environment variable"
                message="The INTERNET_STATUS_TEST_URL environment variable is set and takes precedence over this setting. Remove it to manage the test URL here."
                className="!mb-4"
              />
            )}

            {/* One column on phones (field, error, button); from sm the button sits beside the
                field and the error under it, so the button never drops below the field. */}
            <div className="grid gap-x-3 gap-y-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="sm:col-start-1 sm:row-start-1">
                <Input
                  name="internetStatusTestUrl"
                  label="Internet Status Test URL"
                  helpText="A single http(s) URL used to check connectivity. Any HTTP response counts as online."
                  placeholder="https://1.1.1.1/cdn-cgi/trace"
                  value={internetStatusTestUrl}
                  disabled={internetStatusTestUrlEnvOverride}
                  error={Boolean(testUrlError)}
                  aria-describedby={
                    testUrlError
                      ? 'internetStatusTestUrl-help internetStatusTestUrl-error'
                      : 'internetStatusTestUrl-help'
                  }
                  onChange={(e) => {
                    setInternetStatusTestUrl(e.target.value)
                    setTestUrlError(null)
                  }}
                />
              </div>
              {testUrlError && (
                <p
                  id="internetStatusTestUrl-error"
                  className="text-sm text-danger-fg sm:col-start-1 sm:row-start-2"
                >
                  {testUrlError}
                </p>
              )}
              <StyledButton
                variant="primary"
                onClick={handleSaveTestUrl}
                loading={updateTestUrlMutation.isPending}
                disabled={updateTestUrlMutation.isPending || internetStatusTestUrlEnvOverride}
                className="mb-0.5 sm:col-start-2 sm:row-start-1"
              >
                Save
              </StyledButton>
            </div>
          </div>

          <StyledSectionHeader title="Reverse Proxy" className="mt-8 mb-4" />
          <div className="bg-surface-primary rounded-lg border border-line p-5 sm:p-6">
            <p className="text-sm text-text-secondary mb-4">
              If you reach Nomad through a reverse proxy or a local DNS name, enter the address of
              the &ldquo;Service Logs &amp; Metrics&rdquo; page here. Leave blank to use the default
              (port 9999 on this server).
            </p>

            <div className="grid gap-x-3 gap-y-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="sm:col-start-1 sm:row-start-1">
                <Input
                  name="serviceLogsUrl"
                  label="Service Logs & Metrics URL"
                  helpText="Where the Dozzle container is reachable, e.g. https://logs.example.com or logs.lan"
                  placeholder="https://logs.example.com"
                  value={serviceLogsUrl}
                  error={Boolean(serviceLogsUrlError)}
                  aria-describedby={
                    serviceLogsUrlError
                      ? 'serviceLogsUrl-help serviceLogsUrl-error'
                      : 'serviceLogsUrl-help'
                  }
                  onChange={(e) => {
                    setServiceLogsUrl(e.target.value)
                    setServiceLogsUrlError(null)
                  }}
                />
              </div>
              {serviceLogsUrlError && (
                <p
                  id="serviceLogsUrl-error"
                  className="text-sm text-danger-fg sm:col-start-1 sm:row-start-2"
                >
                  {serviceLogsUrlError}
                </p>
              )}
              <StyledButton
                variant="primary"
                onClick={handleSaveServiceLogsUrl}
                loading={updateServiceLogsUrlMutation.isPending}
                disabled={updateServiceLogsUrlMutation.isPending}
                className="mb-0.5 sm:col-start-2 sm:row-start-1"
              >
                Save
              </StyledButton>
            </div>
          </div>
        </main>
      </div>
    </SettingsLayout>
  )
}
