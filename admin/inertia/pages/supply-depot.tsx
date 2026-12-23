import { Head, router } from '@inertiajs/react'
import { Fragment, useEffect, useState } from 'react'
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import {
  IconAlertTriangle,
  IconArrowUp,
  IconBook,
  IconBrandDocker,
  IconChartBar,
  IconClockBolt,
  IconCloudDownload,
  IconExternalLink,
  IconFileText,
  IconLock,
  IconPackage,
  IconPencil,
  IconPlayerPlay,
  IconPlayerStop,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconWorld,
} from '@tabler/icons-react'
import AppLayout from '~/layouts/AppLayout'
import DynamicIcon, { DynamicIconName } from '~/components/DynamicIcon'
import StyledButton from '~/components/StyledButton'
import StyledModal from '~/components/StyledModal'
import InstallActivityFeed from '~/components/InstallActivityFeed'
import LoadingSpinner from '~/components/LoadingSpinner'
import Alert from '~/components/Alert'
import CustomAppModal, { CustomAppInitial } from '~/components/CustomAppModal'
import AppUrlModal from '~/components/AppUrlModal'
import ServiceLogsModal from '~/components/ServiceLogsModal'
import ServiceStatsModal from '~/components/ServiceStatsModal'
import StyledSectionHeader from '~/components/StyledSectionHeader'
import UpdateServiceModal from '~/components/UpdateServiceModal'
import useErrorNotification from '~/hooks/useErrorNotification'
import { useNotifications } from '~/context/NotificationContext'
import useInternetStatus from '~/hooks/useInternetStatus'
import { useAppAutoUpdateStatus } from '~/hooks/useAppAutoUpdateStatus'
import useServiceInstallationActivity from '~/hooks/useServiceInstallationActivity'
import { useTransmit } from 'react-adonis-transmit'
import { BROADCAST_CHANNELS } from '../../constants/broadcast'
import { ServiceSlim } from '../../types/services'
import { getServiceLink } from '~/lib/navigation'
import { getSupplyDepotDocLink } from '../../constants/supply_depot_docs'
import api from '~/lib/api'
import { toTitleCase } from '../../app/utils/misc'
import { SERVICE_NAMES } from '../../constants/service_names'

function extractTag(containerImage: string): string {
  if (!containerImage) return ''
  const parts = containerImage.split(':')
  return parts.length > 1 ? parts[parts.length - 1] : 'latest'
}

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'installed', label: 'Installed' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'media', label: 'Media' },
  { id: 'security', label: 'Security' },
  { id: 'networking', label: 'Networking' },
  { id: 'utility', label: 'Utility' },
  { id: 'ai', label: 'AI' },
  { id: 'education', label: 'Education' },
  { id: 'custom', label: 'Custom' },
]

type Modal =
  | { type: 'install'; service: ServiceSlim }
  | { type: 'start'; service: ServiceSlim }
  | { type: 'stop'; service: ServiceSlim }
  | { type: 'restart'; service: ServiceSlim }
  | { type: 'reinstall'; service: ServiceSlim }
  | { type: 'delete'; service: ServiceSlim }
  | { type: 'uninstall'; service: ServiceSlim }
  | { type: 'logs'; service: ServiceSlim }
  | { type: 'stats'; service: ServiceSlim }
  | { type: 'update'; service: ServiceSlim }
  | null

export default function SupplyDepotPage(props: {
  system: { services: ServiceSlim[]; dockerAvailable?: boolean }
}) {
  // False when the Docker daemon did not answer: every status is then unknown, and nothing that
  // needs Docker (install, start, logs, reinstall...) is offered.
  const dockerAvailable = props.system.dockerAvailable !== false
  const { showError } = useErrorNotification()
  const { addNotification } = useNotifications()
  const { isOnline } = useInternetStatus()
  const { subscribe } = useTransmit()
  const installActivity = useServiceInstallationActivity()
  // Global master switch for app auto-updates (Settings → Updates). Per-app
  // toggles are inert until this is on, so the UI reflects that state.
  const { data: appAutoUpdateStatus } = useAppAutoUpdateStatus()
  const appAutoUpdateMasterEnabled = appAutoUpdateStatus?.enabled ?? false

  const [activeCategory, setActiveCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState<Modal>(null)
  const [loading, setLoading] = useState(false)
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const [customAppOpen, setCustomAppOpen] = useState(false)
  const [editApp, setEditApp] = useState<CustomAppInitial | null>(null)
  // App whose custom launch URL is being configured (null while the modal is closed).
  const [urlApp, setUrlApp] = useState<ServiceSlim | null>(null)
  const [removeImage, setRemoveImage] = useState(false)
  // Optimistic per-app auto-update toggle state, keyed by service_name. Lets the
  // toggle reflect instantly without a full page reload (props come from Inertia).
  const [autoUpdateOverrides, setAutoUpdateOverrides] = useState<Record<string, boolean>>({})

  // Preflight state — scoped to the current install modal
  const [preflight, setPreflight] = useState<{
    portConflicts: Array<{ port: number; usedBy: string }>
    resourceWarnings: string[]
  } | null>(null)
  const [preflightLoading, setPreflightLoading] = useState(false)
  const [forceInstall, setForceInstall] = useState(false)

  // Auto-reload when installation completes
  useEffect(() => {
    if (!installActivity.length) return
    if (installActivity.some((a) => a.type === 'completed' || a.type === 'update-complete')) {
      setTimeout(() => window.location.reload(), 3000)
    }
  }, [installActivity])

  // Listen for service update-check completion (manual or nightly), then reload so
  // refreshed available_update_version values surface on the cards.
  useEffect(() => {
    const unsubscribe = subscribe(BROADCAST_CHANNELS.SERVICE_UPDATES, () => {
      setCheckingUpdates(false)
      window.location.reload()
    })
    return () => {
      unsubscribe()
    }
  }, [])

  // Run preflight when install modal opens
  useEffect(() => {
    if (modal?.type !== 'install') {
      setPreflight(null)
      setForceInstall(false)
      return
    }
    setPreflightLoading(true)
    api
      .preflightCheck(modal.service.service_name)
      .then((res) => {
        if (res) setPreflight(res)
      })
      .catch(() => { }) // non-fatal; proceed without warnings
      .finally(() => setPreflightLoading(false))
  }, [modal])

  // ── Filtering ─────────────────────────────────────────────────────────────
  const filteredServices = props.system.services.filter((s) => {
    if (activeCategory === 'installed' && !s.installed) return false
    if (activeCategory !== 'all' && activeCategory !== 'installed') {
      if (s.category !== activeCategory) return false
    }
    if (search.trim()) {
      const q = search.toLowerCase()
      return (
        s.friendly_name?.toLowerCase().includes(q) ||
        s.description?.toLowerCase().includes(q) ||
        s.powered_by?.toLowerCase().includes(q) ||
        s.category?.toLowerCase().includes(q)
      )
    }
    return true
  })

  const installedServices = filteredServices.filter((s) => s.installed)
  const availableServices = filteredServices.filter((s) => !s.installed)

  // Whether the new Kolibri (Gen 2) install exists — gates the "Migrate content to Gen 2" action on
  // the legacy Kolibri card. Computed from the full (unfiltered) list so a search filter can't hide it.
  const educationGen2Installed = props.system.services.some(
    (s) => s.service_name === SERVICE_NAMES.KOLIBRI_GEN2 && s.installed
  )

  // ── Actions ───────────────────────────────────────────────────────────────
  async function handleInstall(service: ServiceSlim) {
    const hasWarnings =
      (preflight?.portConflicts.length ?? 0) > 0 || (preflight?.resourceWarnings.length ?? 0) > 0

    if (hasWarnings && !forceInstall) return

    // Keep the modal open with a spinning confirm button while the request is in
    // flight; close it once the install job is dispatched. Progress then streams
    // via the InstallActivityFeed broadcast, so we drop the loading flag here.
    setLoading(true)
    const result = await api.installService(service.service_name)
    setModal(null)
    setLoading(false)
    if (!result?.success) showError(result?.message || 'Failed to start installation.')
  }

  async function handleAffect(service: ServiceSlim, action: 'start' | 'stop' | 'restart') {
    setLoading(true)
    const result = await api.affectService(service.service_name, action)
    setModal(null)
    if (!result?.success) {
      setLoading(false)
      showError(result?.message || `Failed to ${action} service.`)
    } else {
      // Keep loading=true so the overlay covers the page until it reloads.
      setTimeout(() => window.location.reload(), 1500)
    }
  }

  async function handleForceReinstall(service: ServiceSlim) {
    setLoading(true)
    const result = await api.forceReinstallService(service.service_name)
    setModal(null)
    setLoading(false)
    if (!result?.success) showError(result?.message || 'Failed to start reinstall.')
  }

  async function handleDelete(service: ServiceSlim) {
    setLoading(true)
    const result = await api.deleteCustomApp(service.service_name, removeImage)
    setRemoveImage(false)
    setModal(null)
    if (!result?.success) {
      setLoading(false)
      showError(result?.message || 'Failed to delete app.')
    } else {
      setTimeout(() => window.location.reload(), 1000)
    }
  }

  async function handleUninstall(service: ServiceSlim) {
    setLoading(true)
    const result = await api.uninstallService(service.service_name, removeImage)
    setRemoveImage(false)
    setModal(null)
    if (!result?.success) {
      setLoading(false)
      showError(result?.message || 'Failed to uninstall app.')
    } else {
      setTimeout(() => window.location.reload(), 1000)
    }
  }

  async function handleUpdate(service: ServiceSlim) {
    setLoading(true)
    const result = await api.updateCustomAppImage(service.service_name)
    setLoading(false)
    if (!result?.success) showError(result?.message || 'Failed to update app.')
    else setTimeout(() => window.location.reload(), 1500)
  }

  // Manual trigger for the catalog-wide update check. Results stream back over the
  // SERVICE_UPDATES broadcast (handled by the effect above), which reloads the page.
  async function handleCheckUpdates() {
    if (!isOnline) {
      showError('You must have an internet connection to check for updates.')
      return
    }
    try {
      setCheckingUpdates(true)
      const response = await api.checkServiceUpdates()
      if (!response?.success) throw new Error(response?.message || 'Failed to dispatch update check')
    } catch (error: any) {
      showError(`Failed to check for updates: ${error?.message || 'Unknown error'}`)
      setCheckingUpdates(false)
    }
  }

  // Versioned update for a curated (non-custom) catalog app. Progress + reload are handled
  // by the installActivity effect (update-complete) above.
  async function handleUpdateService(service: ServiceSlim, targetVersion: string) {
    setLoading(true)
    const result = await api.updateService(service.service_name, targetVersion)
    setLoading(false)
    if (!result?.success) showError(result?.message || 'Failed to update service.')
  }

  // Toggle per-app automatic updates (opt-in). Optimistically reflects the new
  // state, reverting if the request fails. Gated by the global master switch in
  // Settings → Updates; this only sets the per-app preference.
  async function handleToggleAutoUpdate(service: ServiceSlim, enabled: boolean) {
    setAutoUpdateOverrides((prev) => ({ ...prev, [service.service_name]: enabled }))
    const result = await api.setServiceAutoUpdate(service.service_name, enabled)
    if (!result?.success) {
      setAutoUpdateOverrides((prev) => ({ ...prev, [service.service_name]: !enabled }))
      showError(result?.message || 'Failed to update auto-update preference.')
      return
    }
    const appName = service.friendly_name || service.service_name
    addNotification({
      message: `Auto-updates for ${appName} are ${enabled ? 'on' : 'off'}.`,
      type: 'success',
    })
  }

  function handleCustomAppCreated() {
    setCustomAppOpen(false)
    // Page will reload when installation completes via broadcast
  }

  async function handleEdit(service: ServiceSlim) {
    setLoading(true)
    const res = await api.getCustomApp(service.service_name)
    setLoading(false)
    if (res?.success && res.app) {
      setEditApp(res.app)
    } else {
      showError('Could not load this app for editing.')
    }
  }

  function handleEdited() {
    setEditApp(null)
    setTimeout(() => window.location.reload(), 1500)
  }

  function handleSetUrl(service: ServiceSlim) {
    setUrlApp(service)
  }

  function handleUrlSaved() {
    setUrlApp(null)
    // Reload so the new link flows through to the card, /home, and settings.
    window.location.reload()
  }

  // ── Install modal helpers ─────────────────────────────────────────────────
  const hasPreflightWarnings =
    (preflight?.portConflicts.length ?? 0) > 0 || (preflight?.resourceWarnings.length ?? 0) > 0

  return (
    <AppLayout>
      <Head title="Supply Depot" />

      {loading && !modal && <LoadingSpinner fullscreen text="Working..." />}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {!isOnline && (
          <Alert
            title="No internet connection. You may not be able to download files."
            message=""
            type="warning"
            variant="standard"
            className="!mb-4"
          />
        )}

        {!dockerAvailable && (
          <Alert
            title="Docker is not responding"
            message="Nomad cannot reach Docker on this device, so it cannot tell which apps are running, and it cannot install, start, stop or change them. Apps that are running may still open. Check that the Docker service is running, then reload this page."
            type="warning"
            variant="standard"
            className="!mb-4"
          />
        )}

        {/* The app bar already says where you are, so the page opens with a plain title. */}
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-[-0.01em] text-ink">Supply Depot</h1>
          <p className="mt-1 max-w-2xl text-base text-ink-2">
            Browse and install curated apps, or add your own custom apps by providing a Docker
            image.
          </p>
        </div>

        {/* ── Controls panel ───────────────────────────────────────────────── */}
        <div className="rounded-lg border border-line bg-surface mb-8">
          {/* Controls body */}
          <div className="p-6 space-y-4">
            {/* Activity feed (shown only while installing) */}
            {installActivity.length > 0 && (
              <InstallActivityFeed activity={installActivity} withHeader />
            )}

            {/* Search + Add Custom App */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted h-4 w-4" />
                <input
                  type="search"
                  aria-label="Search apps"
                  placeholder="Search apps..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 rounded-md bg-surface border border-line-strong text-ink text-sm focus-visible:focus-ring placeholder:text-ink-3"
                />
              </div>
              <StyledButton
                icon="IconRefreshAlert"
                variant="outline"
                onClick={handleCheckUpdates}
                loading={checkingUpdates}
                disabled={checkingUpdates || !isOnline}
              >
                Check for Updates
              </StyledButton>
              <StyledButton
                icon="IconBrandDocker"
                variant="outline"
                onClick={() => setCustomAppOpen(true)}
                disabled={!dockerAvailable}
              >
                Add Custom App
              </StyledButton>
            </div>

            {/* Category filters */}
            {/* On a touch screen each chip takes taps 44px tall (the after: layer), and the rows
                part far enough that two chips' tap areas never overlap. */}
            <div className="flex flex-wrap gap-2 pointer-coarse:gap-y-[18px]">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={activeCategory === cat.id}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`relative px-3 py-1 rounded-full text-xs font-medium transition-[color,background-color,border-color] cursor-pointer border focus-visible:focus-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-[''] ${activeCategory === cat.id
                    ? 'bg-accent-soft text-accent-ink border-accent-ink'
                    : 'bg-surface text-ink-2 border-line-strong hover:text-ink'
                    }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* App cards */}
        {filteredServices.length === 0 ? (
          <div className="text-center py-16">
            <IconPackage className="mx-auto mb-3 text-ink-3" size={24} aria-hidden="true" />
            <p className="text-text-muted">No apps match your filter.</p>
          </div>
        ) : (
          <div className="space-y-10">
            {installedServices.length > 0 && (
              <section>
                <StyledSectionHeader title={`Installed (${installedServices.length})`} />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {installedServices.map((service) => (
                    <AppCard
                      key={service.service_name}
                      service={service}
                      dockerAvailable={dockerAvailable}
                      onInstall={() => setModal({ type: 'install', service })}
                      onStart={() => setModal({ type: 'start', service })}
                      onStop={() => setModal({ type: 'stop', service })}
                      onRestart={() => setModal({ type: 'restart', service })}
                      onReinstall={() => setModal({ type: 'reinstall', service })}
                      onDelete={() => setModal({ type: 'delete', service })}
                      onUninstall={() => setModal({ type: 'uninstall', service })}
                      onLogs={() => setModal({ type: 'logs', service })}
                      onStats={() => setModal({ type: 'stats', service })}
                      onEdit={() => handleEdit(service)}
                      onSetUrl={() => handleSetUrl(service)}
                      onUpdate={() => handleUpdate(service)}
                      onUpdateVersion={() => setModal({ type: 'update', service })}
                      autoUpdateEnabled={
                        autoUpdateOverrides[service.service_name] ?? service.auto_update_enabled
                      }
                      autoUpdateMasterEnabled={appAutoUpdateMasterEnabled}
                      onToggleAutoUpdate={(enabled) => handleToggleAutoUpdate(service, enabled)}
                      migrationInstructionsHref={(service.service_name.startsWith(SERVICE_NAMES.KOLIBRI) && educationGen2Installed) ? getSupplyDepotDocLink(SERVICE_NAMES.KOLIBRI) || undefined : undefined}
                      migrationInstructionsText={(service.service_name === SERVICE_NAMES.KOLIBRI) ? 'How to migrate content to Gen 2' : "How to migrate content from Gen 1"}
                    />
                  ))}
                </div>
              </section>
            )}

            {availableServices.length > 0 && (
              <section>
                <StyledSectionHeader title={`Available (${availableServices.length})`} />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {availableServices.map((service) => (
                    <AppCard
                      key={service.service_name}
                      service={service}
                      dockerAvailable={dockerAvailable}
                      onInstall={() => setModal({ type: 'install', service })}
                      onStart={() => setModal({ type: 'start', service })}
                      onStop={() => setModal({ type: 'stop', service })}
                      onRestart={() => setModal({ type: 'restart', service })}
                      onReinstall={() => setModal({ type: 'reinstall', service })}
                      onDelete={() => setModal({ type: 'delete', service })}
                      onUninstall={() => setModal({ type: 'uninstall', service })}
                      onLogs={() => setModal({ type: 'logs', service })}
                      onStats={() => setModal({ type: 'stats', service })}
                      onEdit={() => handleEdit(service)}
                      onSetUrl={() => handleSetUrl(service)}
                      onUpdate={() => handleUpdate(service)}
                      onUpdateVersion={() => setModal({ type: 'update', service })}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* ── Modals ─────────────────────────────────────────────────────────── */}

      {/* Install modal */}
      {modal?.type === 'install' && (
        <StyledModal
          title={`Install ${modal.service.friendly_name ?? modal.service.service_name}`}
          open
          onCancel={() => {
            if (loading) return
            setModal(null)
          }}
          onConfirm={() => handleInstall(modal.service)}
          confirmText="Install"
          confirmIcon="IconDownload"
          confirmVariant="primary"
          confirmLoading={loading}
        >
          <div className="space-y-3 text-sm text-text-muted">
            <p>
              This will download and start <strong className="text-text-primary">{modal.service.friendly_name}</strong>
              {modal.service.ui_location && (
                <> on port <strong className="text-text-primary">{modal.service.ui_location}</strong></>
              )}.
            </p>
            {modal.service.powered_by && (
              <p className="text-xs">Powered by {modal.service.powered_by}</p>
            )}

            {preflightLoading && (
              <div className="flex items-center gap-2 text-xs text-text-muted py-2">
                <span className="animate-spin inline-block w-3 h-3 border border-desert-green border-t-transparent rounded-full" />
                Checking for conflicts…
              </div>
            )}

            {!preflightLoading && preflight && hasPreflightWarnings && (
              <div className="space-y-2 pt-1">
                {preflight.portConflicts.map((c) => (
                  <Alert
                    key={c.port}
                    type="warning"
                    title={`Port ${c.port} already in use`}
                    message={`Currently bound by: ${c.usedBy}. Installation may fail.`}
                  />
                ))}
                {preflight.resourceWarnings.map((w, i) => (
                  <Alert key={i} type="warning" title="Resource warning" message={w} />
                ))}
                <label className="flex items-center gap-2 cursor-pointer select-none mt-2">
                  <input
                    type="checkbox"
                    checked={forceInstall}
                    onChange={(e) => setForceInstall(e.target.checked)}
                    className="accent-accent-ink h-4 w-4 rounded"
                  />
                  <span className="text-xs text-text-muted">I understand — install anyway</span>
                </label>
              </div>
            )}
          </div>
        </StyledModal>
      )}

      {/* Start modal */}
      {modal?.type === 'start' && (
        <StyledModal
          title={`Start ${modal.service.friendly_name ?? modal.service.service_name}`}
          open
          onCancel={() => {
            if (loading) return
            setModal(null)
          }}
          onConfirm={() => handleAffect(modal.service, 'start')}
          confirmText="Start"
          confirmIcon="IconPlayerPlay"
          confirmVariant="primary"
          confirmLoading={loading}
        >
          <p className="text-sm text-text-muted">This will start the container.</p>
        </StyledModal>
      )}

      {/* Stop modal */}
      {modal?.type === 'stop' && (
        <StyledModal
          title={`Stop ${modal.service.friendly_name ?? modal.service.service_name}`}
          open
          onCancel={() => {
            if (loading) return
            setModal(null)
          }}
          onConfirm={() => handleAffect(modal.service, 'stop')}
          confirmText="Stop"
          confirmIcon="IconPlayerStop"
          confirmVariant="action"
          confirmLoading={loading}
        >
          <p className="text-sm text-text-muted">The container will be stopped. Your data is preserved.</p>
        </StyledModal>
      )}

      {/* Restart modal */}
      {modal?.type === 'restart' && (
        <StyledModal
          title={`Restart ${modal.service.friendly_name ?? modal.service.service_name}`}
          open
          onCancel={() => {
            if (loading) return
            setModal(null)
          }}
          onConfirm={() => handleAffect(modal.service, 'restart')}
          confirmText="Restart"
          confirmIcon="IconRefresh"
          confirmVariant="action"
          confirmLoading={loading}
        >
          <p className="text-sm text-text-muted">The container will be briefly stopped and restarted.</p>
        </StyledModal>
      )}

      {/* Force reinstall modal */}
      {modal?.type === 'reinstall' && (
        <StyledModal
          title={`Force Reinstall ${modal.service.friendly_name ?? modal.service.service_name}`}
          open
          onCancel={() => {
            if (loading) return
            setModal(null)
          }}
          onConfirm={() => handleForceReinstall(modal.service)}
          confirmText="Delete volumes and reinstall"
          confirmIcon="IconRefresh"
          confirmVariant="danger"
          confirmLoading={loading}
          icon={<IconAlertTriangle className="text-danger-fg" />}
        >
          {/* What DockerService.forceReinstall removes: the container and the Docker volumes named
              after the app (or labelled for it). Bind-mounted folders are not touched. */}
          <div className="space-y-2 text-sm text-ink-2">
            <p className="font-semibold text-danger-fg">
              This deletes the app's Docker volumes and cannot be undone.
            </p>
            <p>
              Nomad removes the container and the Docker volumes named after this app, then installs
              it again from its image. Anything the app kept in those volumes or inside the container
              is lost.
            </p>
            <p>
              Folders on this device that the app uses, such as its folder in Nomad's storage, stay
              on disk, and the new install uses them again.
            </p>
          </div>
        </StyledModal>
      )}

      {/* Delete custom app modal */}
      {modal?.type === 'delete' && (
        <StyledModal
          title={`Delete ${modal.service.friendly_name ?? modal.service.service_name}`}
          open
          onCancel={() => {
            if (loading) return
            setRemoveImage(false)
            setModal(null)
          }}
          onConfirm={() => handleDelete(modal.service)}
          confirmText="Delete"
          confirmIcon="IconTrash"
          confirmVariant="danger"
          confirmLoading={loading}
          icon={<IconAlertTriangle className="text-desert-red" />}
        >
          <div className="space-y-3 text-sm text-text-muted">
            <p className="font-semibold text-desert-red">This will permanently remove this custom app.</p>
            <p>The container will be stopped and removed. Host volume data will remain on disk.</p>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={removeImage}
                onChange={(e) => setRemoveImage(e.target.checked)}
                className="accent-accent-ink h-4 w-4 rounded"
              />
              <span className="text-text-muted text-xs">Also remove the Docker image to reclaim disk space</span>
            </label>
          </div>
        </StyledModal>
      )}

      {/* Uninstall curated app modal */}
      {modal?.type === 'uninstall' && (
        <StyledModal
          title={`Uninstall ${modal.service.friendly_name ?? modal.service.service_name}`}
          open
          onCancel={() => {
            if (loading) return
            setRemoveImage(false)
            setModal(null)
          }}
          onConfirm={() => handleUninstall(modal.service)}
          confirmText="Uninstall"
          confirmIcon="IconTrash"
          confirmVariant="danger"
          confirmLoading={loading}
          icon={<IconAlertTriangle className="text-desert-red" />}
        >
          <div className="space-y-3 text-sm text-text-muted">
            <p className="font-semibold text-desert-red">This will remove the app from this device.</p>
            <p>The container will be stopped and removed, and the app returns to the catalog below. App data under the storage folder stays on disk, so reinstalling brings it back as it was.</p>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={removeImage}
                onChange={(e) => setRemoveImage(e.target.checked)}
                className="accent-accent-ink h-4 w-4 rounded"
              />
              <span className="text-text-muted text-xs">Also remove the Docker image to reclaim disk space</span>
            </label>
          </div>
        </StyledModal>
      )}

      {/* Logs modal */}
      {modal?.type === 'logs' && (
        <ServiceLogsModal
          serviceName={modal.service.service_name}
          friendlyName={modal.service.friendly_name ?? modal.service.service_name}
          open
          onClose={() => setModal(null)}
        />
      )}

      {/* Stats modal */}
      {modal?.type === 'stats' && (
        <ServiceStatsModal
          serviceName={modal.service.service_name}
          friendlyName={modal.service.friendly_name ?? modal.service.service_name}
          open
          onClose={() => setModal(null)}
        />
      )}

      {/* Versioned update modal (curated apps with an available update) */}
      {modal?.type === 'update' && (
        <UpdateServiceModal
          record={modal.service}
          currentTag={extractTag(modal.service.container_image)}
          latestVersion={modal.service.available_update_version!}
          onCancel={() => {
            if (loading) return
            setModal(null)
          }}
          onUpdate={(targetVersion) => {
            const service = modal.service
            setModal(null)
            handleUpdateService(service, targetVersion)
          }}
          showError={showError}
        />
      )}

      {/* Custom app creation modal */}
      <CustomAppModal
        open={customAppOpen}
        onClose={() => setCustomAppOpen(false)}
        onCreated={handleCustomAppCreated}
        showError={showError}
      />

      {/* Custom app edit modal */}
      <CustomAppModal
        open={!!editApp}
        mode="edit"
        initial={editApp}
        onClose={() => setEditApp(null)}
        onCreated={handleEdited}
        showError={showError}
      />

      {/* Custom launch URL modal */}
      <AppUrlModal
        open={!!urlApp}
        service={urlApp}
        onClose={() => setUrlApp(null)}
        onSaved={handleUrlSaved}
        showError={showError}
      />
    </AppLayout>
  )
}

// ── App Card component ────────────────────────────────────────────────────────

interface AppCardProps {
  service: ServiceSlim
  // False when Docker did not answer: the card offers nothing that needs it.
  dockerAvailable: boolean
  onInstall: () => void
  onStart: () => void
  onStop: () => void
  onRestart: () => void
  onReinstall: () => void
  onDelete: () => void
  onUninstall: () => void
  onLogs: () => void
  onStats: () => void
  onEdit: () => void
  onSetUrl: () => void
  onUpdate: () => void
  onUpdateVersion: () => void
  // Installed-only: per-app auto-update preference + toggle handler.
  autoUpdateEnabled?: boolean
  // Global master switch (Settings → Updates). When off, per-app toggles are inert.
  autoUpdateMasterEnabled?: boolean
  onToggleAutoUpdate?: (enabled: boolean) => void
  migrationInstructionsHref?: string
  migrationInstructionsText?: string
}

// StyledButton's sm primary look, for the Open link: one link, so one Tab stop, not a button
// inside a link.
const OPEN_LINK =
  'flex w-full min-h-8 items-center justify-center rounded-md border border-transparent bg-accent px-2.5 py-1 text-xs font-medium text-on-accent cursor-pointer transition-[color,background-color,border-color] duration-150 hover:bg-accent-hover active:bg-accent-active focus-visible:focus-ring'

function AppCard({
  service,
  dockerAvailable,
  onInstall,
  onStart,
  onStop,
  onRestart,
  onReinstall,
  onDelete,
  onUninstall,
  onLogs,
  onStats,
  onEdit,
  onSetUrl,
  onUpdate,
  onUpdateVersion,
  autoUpdateEnabled,
  autoUpdateMasterEnabled,
  onToggleAutoUpdate,
  migrationInstructionsHref,
  migrationInstructionsText,
}: AppCardProps) {
  const appName = service.friendly_name ?? service.service_name
  // 'unknown' when Docker did not answer, or when the app has no container to ask about: then it
  // is neither running nor stopped, and Start, Stop and Restart are not offered.
  const statusKnown = !!service.status && service.status !== 'unknown'
  const isRunning = service.status === 'running'
  const isStopped = service.installed && statusKnown && !isRunning
  const statusUnknown = service.installed && !statusKnown
  // A custom app is filed under the Custom category unless its owner chose another, so the
  // "custom" badge would only repeat the category badge.
  const showCategory = !!service.category && !(service.is_custom && service.category === 'custom')
  const categoryLabel =
    CATEGORIES.find((cat) => cat.id === service.category)?.label ?? toTitleCase(service.category ?? '')
  // Port pill: an ui_location may carry an explicit scheme ("https:8480") — show just the port,
  // with a lock when it's served over HTTPS, rather than the raw "https:8480" string.
  const uiIsPath = !!service.ui_location && service.ui_location.startsWith('/')
  const uiIsHttps = /^https:/.test(service.ui_location || '')
  const uiPort = service.ui_location && !uiIsPath ? service.ui_location.replace(/^https?:/, '') : null
  // Per-app documentation link (in-app docs page, anchored to this app's section). Null for apps
  // without a doc section (custom apps, undocumented catalog apps) so the Docs item is hidden.
  const docLink = getSupplyDepotDocLink(service.service_name)

  // Subtitle under the app name: the powered-by name plus the installed image tag
  // (e.g. "Kiwix · 3.7.0"). Only installed apps have a meaningful running version; a
  // not-yet-installed catalog entry shows just the powered-by name. Null when neither exists.
  const version = service.installed ? extractTag(service.container_image) : ''
  const subtitle =
    !service.powered_by && !version ? null : (
      <p className="text-xs text-text-muted truncate">
        {service.powered_by}
        {service.powered_by && version ? ' · ' : ''}
        {version ? <span className="font-mono">{version}</span> : null}
      </p>
    )

  return (
    <div
      className={`relative flex flex-col rounded-lg border p-4 bg-surface transition-[border-color] ${service.installed
        ? 'border-line-strong'
        : 'border-line hover:border-line-strong'
        }`}
    >
      {/* Installed accent spine, rounded to follow the card corners. */}
      {service.installed ? (
        <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-accent-ink rounded-l-lg" />
      ) : null}

      {/* Top row: icon + status badge */}
      <div className="flex items-start justify-between mb-3">
        {/* min-w-0 lets a long app name truncate instead of pushing the status out of the card. */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-surface-2 flex items-center justify-center flex-shrink-0">
            {service.icon ? (
              <DynamicIcon icon={service.icon as DynamicIconName} className="h-6 w-6 text-accent-ink" />
            ) : (
              <IconBrandDocker className="h-6 w-6 text-ink-3" />
            )}
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-ink text-base leading-tight truncate">{appName}</p>
            {subtitle}
          </div>
        </div>

        {/* Status indicator */}
        <div className="flex-shrink-0 ml-2">
          {service.installation_status === 'installing' ? (
            <span className="flex items-center gap-1 text-xs text-desert-orange">
              <span className="animate-spin inline-block w-3 h-3 border border-desert-orange border-t-transparent rounded-full" />
              Installing
            </span>
          ) : isRunning ? (
            <span className="flex items-center gap-1 text-xs text-success-fg">
              <span className="h-2 w-2 rounded-full bg-success-fg" aria-hidden="true" />
              Running
            </span>
          ) : isStopped ? (
            <span className="flex items-center gap-1 text-xs text-ink-3">
              <span className="h-2 w-2 rounded-full bg-ink-3" aria-hidden="true" />
              Stopped
            </span>
          ) : statusUnknown ? (
            <span className="flex items-center gap-1 text-xs text-ink-3">
              <span className="h-2 w-2 rounded-full border border-ink-3" aria-hidden="true" />
              Status unknown
            </span>
          ) : null}
        </div>
      </div>

      {/* Description */}
      {service.description && (
        <p className="text-sm text-ink-2 leading-relaxed mb-3 flex-1 line-clamp-2">
          {service.description}
        </p>
      )}

      {/* Metadata row: category badge + port pill */}
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {showCategory && (
          <span className="text-xs px-2 py-0.5 rounded-full font-medium border border-line bg-surface-2 text-ink-2">
            {categoryLabel}
          </span>
        )}
        {service.is_custom ? (
          <span className="text-xs px-2 py-0.5 rounded-full font-medium border border-line bg-surface-2 text-ink-2">
            Custom
          </span>
        ) : null}
        {service.is_user_modified && !service.is_custom ? (
          <span
            className="text-xs px-2 py-0.5 rounded-full font-medium bg-desert-tan-lighter text-desert-tan-dark border border-desert-tan-light"
            title="You've customized this app, so it won't be overwritten by catalog updates."
          >
            modified
          </span>
        ) : null}
        {service.is_deprecated ? (
          <span
            className="text-xs px-2 py-0.5 rounded-full font-medium bg-desert-orange-lighter text-desert-orange-dark border border-desert-orange-light"
            title="This is a legacy version that's no longer maintained. Install the current Education Platform from the catalog, then uninstall this one."
          >
            legacy
          </span>
        ) : null}
        {uiPort && (
          <span className="inline-flex items-center gap-1 text-xs tabular-nums text-ink-3">
            {uiIsHttps ? (
              <>
                <IconLock className="h-3 w-3" aria-hidden="true" />
                <span className="sr-only">HTTPS</span>
              </>
            ) : null}
            :{uiPort}
          </span>
        )}
        {service.available_update_version && !service.is_custom && (
          <button
            type="button"
            onClick={onUpdateVersion}
            disabled={!dockerAvailable}
            title={`Update to ${service.available_update_version}`}
            className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium bg-desert-orange text-white cursor-pointer transition-[color,background-color] hover:bg-desert-orange-dark focus-visible:focus-ring disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-ink"
          >
            <IconArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
            Update available
          </button>
        )}
      </div>

      {/* Action buttons */}
      <div className="flex items-center justify-end gap-2">
        {!service.installed && service.installation_status !== 'installing' && (
          <StyledButton
            size="sm"
            variant="secondary"
            icon="IconDownload"
            onClick={onInstall}
            disabled={!dockerAvailable}
          >
            Install<span className="sr-only"> {appName}</span>
          </StyledButton>
        )}

        {service.installed ? (
          <>
            {/* Open — shown when the app has a default location or a user-set custom URL */}
            {(service.ui_location || service.custom_url) && (
              <div className="flex-1">
                <a
                  href={getServiceLink(service.ui_location || '', service.custom_url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={OPEN_LINK}
                >
                  <IconExternalLink size={14} className="mr-1.5 shrink-0" aria-hidden="true" />
                  Open<span className="sr-only"> {appName} (opens in a new tab)</span>
                </a>
              </div>
            )}

            {/* Manage menu. Headless UI's Menu gives it the menu button pattern: arrow keys move
                between items, Escape closes it and returns focus to Manage, Tab closes it, and
                choosing an item closes it with focus back on Manage, so it never stays open behind
                the dialog the item opens. */}
            <Menu>
              <MenuButton as={Fragment}>
                <StyledButton size="sm" variant="outline" icon="IconChevronDown">
                  Manage<span className="sr-only"> {appName}</span>
                </StyledButton>
              </MenuButton>
              <MenuItems
                anchor={{ to: 'top end', gap: 4 }}
                className="z-30 w-52 rounded-lg border border-line bg-surface-3 py-1 shadow-xl focus:outline-none"
              >
                {docLink && (
                  <MenuLinkItem href={docLink} icon={<IconBook className={MENU_ICON} />} label="Docs" />
                )}
                {isStopped && (
                  <MenuActionItem
                    icon={<IconPlayerPlay className={MENU_ICON} />}
                    label="Start"
                    onClick={onStart}
                  />
                )}
                {isRunning && (
                  <MenuActionItem
                    icon={<IconPlayerStop className={MENU_ICON} />}
                    label="Stop"
                    onClick={onStop}
                  />
                )}
                {statusKnown && (
                  <MenuActionItem
                    icon={<IconRefresh className={MENU_ICON} />}
                    label="Restart"
                    onClick={onRestart}
                  />
                )}
                <MenuActionItem
                  icon={<IconFileText className={MENU_ICON} />}
                  label="Logs"
                  onClick={onLogs}
                  disabled={!dockerAvailable}
                />
                <MenuActionItem
                  icon={<IconChartBar className={MENU_ICON} />}
                  label="Stats"
                  onClick={onStats}
                  disabled={!dockerAvailable}
                />
                <MenuActionItem
                  icon={<IconPencil className={MENU_ICON} />}
                  label="Edit"
                  onClick={onEdit}
                  disabled={!dockerAvailable}
                />
                <MenuActionItem
                  icon={<IconWorld className={MENU_ICON} />}
                  label="Set custom URL"
                  onClick={onSetUrl}
                />
                {migrationInstructionsHref ? (
                  <MenuLinkItem
                    href={migrationInstructionsHref}
                    icon={<IconBook className={MENU_ICON} />}
                    label={migrationInstructionsText || 'Migration instructions'}
                  />
                ) : null}
                {!service.is_custom && onToggleAutoUpdate ? (
                  autoUpdateMasterEnabled ? (
                    <MenuActionItem
                      icon={
                        <IconClockBolt
                          className={`${MENU_ICON} ${autoUpdateEnabled ? 'text-success-fg' : ''}`}
                        />
                      }
                      label={`Auto-update: ${autoUpdateEnabled ? 'On' : 'Off'}`}
                      onClick={() => onToggleAutoUpdate(!autoUpdateEnabled)}
                    />
                  ) : (
                    <MenuActionItem
                      icon={<IconClockBolt className={MENU_ICON} />}
                      label="App auto-updates off — open Settings"
                      onClick={() => router.visit('/settings/update')}
                    />
                  )
                ) : null}
                {service.available_update_version && !service.is_custom ? (
                  <MenuActionItem
                    icon={<IconArrowUp className={`${MENU_ICON} text-success-fg`} />}
                    label={`Update to ${service.available_update_version}`}
                    onClick={onUpdateVersion}
                    disabled={!dockerAvailable}
                  />
                ) : null}
                {service.is_custom ? (
                  <MenuActionItem
                    icon={<IconCloudDownload className={MENU_ICON} />}
                    label="Update (pull latest)"
                    onClick={onUpdate}
                    disabled={!dockerAvailable}
                  />
                ) : null}
                <MenuActionItem
                  icon={<IconRefresh className={MENU_ICON} />}
                  label="Force Reinstall"
                  onClick={onReinstall}
                  disabled={!dockerAvailable}
                  danger
                />
                {service.is_custom ? (
                  <MenuActionItem
                    icon={<IconTrash className={MENU_ICON} />}
                    label="Delete"
                    onClick={onDelete}
                    disabled={!dockerAvailable}
                    danger
                  />
                ) : (
                  <MenuActionItem
                    icon={<IconTrash className={MENU_ICON} />}
                    label="Uninstall"
                    onClick={onUninstall}
                    disabled={!dockerAvailable}
                    danger
                  />
                )}
              </MenuItems>
            </Menu>
          </>
        ) : null}

        {service.installation_status === 'installing' && (
          <div className="flex-1 flex items-center justify-center text-xs text-text-muted gap-1 py-1">
            <span className="animate-spin inline-block w-3 h-3 border border-desert-green border-t-transparent rounded-full" />
            In progress…
          </div>
        )}
      </div>
    </div>
  )
}

// Headless UI moves a virtual focus through the items (data-focus) while the menu itself holds
// keyboard focus, so the ring is drawn on the item that has it, inside its edge.
const MENU_ITEM =
  'flex w-full items-center gap-2 px-3 py-2 text-left text-xs cursor-pointer transition-[color,background-color] data-focus:bg-surface-2 data-focus:focus-ring data-focus:-outline-offset-2 data-disabled:cursor-not-allowed data-disabled:text-disabled-ink'

// shrink-0: a label that wraps to two lines must not squeeze its icon.
const MENU_ICON = 'h-4 w-4 shrink-0'

function MenuActionItem({
  icon,
  label,
  onClick,
  disabled = false,
  danger = false,
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
}) {
  return (
    <MenuItem disabled={disabled}>
      <button
        type="button"
        onClick={onClick}
        className={`${MENU_ITEM} ${danger ? 'text-danger-fg' : 'text-ink'}`}
      >
        {icon}
        {label}
      </button>
    </MenuItem>
  )
}

function MenuLinkItem({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <MenuItem>
      <a href={href} target="_blank" rel="noopener noreferrer" className={`${MENU_ITEM} text-ink`}>
        {icon}
        {label}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </MenuItem>
  )
}
