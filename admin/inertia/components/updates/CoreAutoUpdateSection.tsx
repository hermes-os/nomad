import { useEffect, useState } from 'react'
import StyledButton from '~/components/StyledButton'
import StyledSectionHeader from '~/components/StyledSectionHeader'
import Alert from '~/components/Alert'
import api from '~/lib/api'
import Input from '~/components/inputs/Input'
import Switch from '~/components/inputs/Switch'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNotifications } from '~/context/NotificationContext'
import { useAutoUpdateStatus } from '~/hooks/useAutoUpdateStatus'
import { refusalToast, saveSettingsInOrder } from './save_settings'

const COOLOFF_OPTIONS = [
  { value: 24, label: '24 hours (1 day)' },
  { value: 48, label: '48 hours (2 days)' },
  { value: 72, label: '72 hours (3 days)' },
  { value: 168, label: '7 days' },
]

export default function CoreAutoUpdateSection() {
  const { addNotification } = useNotifications()
  const queryClient = useQueryClient()
  const { data: status, isLoading } = useAutoUpdateStatus()

  const [windowStart, setWindowStart] = useState('02:00')
  const [windowEnd, setWindowEnd] = useState('05:00')
  const [cooloff, setCooloff] = useState(72)

  // Seed editable fields once the persisted status loads.
  useEffect(() => {
    if (status) {
      setWindowStart(status.windowStart)
      setWindowEnd(status.windowEnd)
      setCooloff(status.cooloffHours)
    }
  }, [status?.windowStart, status?.windowEnd, status?.cooloffHours])

  const toggleMutation = useMutation({
    mutationFn: (value: boolean) => api.updateSetting('autoUpdate.enabled', value),
    onSuccess: (data, value) => {
      // No data: the request failed and api.ts has already shown the error.
      if (!data) return
      queryClient.invalidateQueries({ queryKey: ['auto-update-status'] })
      addNotification({
        type: 'success',
        message: value ? 'Automatic updates enabled.' : 'Automatic updates disabled.',
      })
    },
    onError: (error) => {
      // The server's reason for refusing the value.
      addNotification({
        type: 'error',
        message: refusalToast('Failed to update auto-update setting.', error.message),
      })
    },
  })

  const enabled = status?.enabled ?? false
  const autoDisabled = !!status?.autoDisabledReason

  const handleSaveWindow = async () => {
    const result = await saveSettingsInOrder(
      [
        ['autoUpdate.windowStart', windowStart],
        ['autoUpdate.windowEnd', windowEnd],
        ['autoUpdate.cooloffHours', String(cooloff)],
      ],
      (key, value) => api.updateSetting(key, value)
    )
    if (result.status === 'saved') {
      queryClient.invalidateQueries({ queryKey: ['auto-update-status'] })
      addNotification({ type: 'success', message: 'Auto-update schedule saved.' })
    } else if (result.status === 'refused') {
      addNotification({
        type: 'error',
        message: refusalToast('Failed to save auto-update schedule.', result.reason),
      })
    }
  }

  return (
    <>
      <StyledSectionHeader title="Automatic Core Updates" className="mt-8" />
      <div className="bg-surface-primary rounded-lg border overflow-hidden mt-6 p-6">
        {autoDisabled && (
          <Alert
            type="warning"
            title="Automatic Core Updates Disabled"
            message={status?.autoDisabledReason || 'Automatic core updates were disabled after repeated failures.'}
            variant="bordered"
            className="mb-4"
          />
        )}

        <Switch
          checked={enabled}
          onChange={(value) => toggleMutation.mutate(value)}
          disabled={isLoading}
          busy={toggleMutation.isPending}
          label="Enable Automatic Core Updates"
          description="Automatically install minor and patch updates during your chosen window. Major versions always require a manual update due to their potentially breaking nature."
        />

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          <Input
            name="autoUpdateWindowStart"
            label="Window Start"
            type="time"
            value={windowStart}
            onChange={(e) => setWindowStart(e.target.value)}
            disabled={!enabled}
            helpText="Local server time"
          />
          <Input
            name="autoUpdateWindowEnd"
            label="Window End"
            type="time"
            value={windowEnd}
            onChange={(e) => setWindowEnd(e.target.value)}
            disabled={!enabled}
            helpText="Local server time"
          />
          <div>
            <label
              htmlFor="autoUpdateCooloff"
              className="block text-base/6 font-medium text-text-primary"
            >
              Cool-off Period
            </label>
            <p className="mt-1 text-sm text-text-muted">Delay after a release is published</p>
            <select
              id="autoUpdateCooloff"
              value={cooloff}
              onChange={(e) => setCooloff(Number(e.target.value))}
              disabled={!enabled}
              className="mt-1.5 block w-full rounded-md bg-surface-primary px-3 py-2 text-base text-text-primary border border-line-strong focus:outline focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring sm:text-sm/6 disabled:bg-disabled-bg disabled:text-disabled-ink"
            >
              {COOLOFF_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <StyledButton
            variant="primary"
            size="sm"
            className="pointer-coarse:min-h-11"
            onClick={handleSaveWindow}
            disabled={!enabled}
          >
            Save Schedule
          </StyledButton>
        </div>

        {enabled && status && (
          <div className="mt-6 pt-4 border-t border-desert-stone-light text-sm space-y-1">
            <p className="text-desert-stone-dark">
              <span className="font-medium">Status: </span>
              {status.eligibleTarget
                ? `Eligible update ready: ${status.eligibleTarget.version}`
                : 'No eligible update — system is current or the latest release is a major version / still in cool-off.'}
            </p>
            <p className="text-desert-stone">
              <span className="font-medium">Update window: </span>
              {status.withinWindow ? 'Currently inside the window' : 'Currently outside the window'}
            </p>
            {status.lastResult && (
              <p className="text-desert-stone">
                <span className="font-medium">Last check: </span>
                {status.lastResult}
                {status.lastAttemptAt
                  ? ` (${new Date(status.lastAttemptAt).toLocaleString()})`
                  : ''}
              </p>
            )}
            {status.lastError && (
              <p className="text-desert-red">
                <span className="font-medium">Last error: </span>
                {status.lastError}
              </p>
            )}
          </div>
        )}
      </div>
    </>
  )
}
