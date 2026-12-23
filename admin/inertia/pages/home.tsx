import {
  IconBolt,
  IconBox,
  IconHelp,
  IconMapRoute,
  IconPill,
  IconSettings,
  IconWifiOff,
} from '@tabler/icons-react'
import { Link, router, usePage } from '@inertiajs/react'
import AppLayout from '~/layouts/AppLayout'
import { getServiceLink } from '~/lib/navigation'
import { ServiceSlim } from '../../types/services'
import DynamicIcon, { DynamicIconName } from '~/components/DynamicIcon'
import { useUpdateAvailable } from '~/hooks/useUpdateAvailable'
import { useSystemSetting } from '~/hooks/useSystemSetting'
import {
  useBenchmarkRerunBanner,
  BENCHMARK_RERUN_BANNER_QUERY_KEY,
} from '~/hooks/useBenchmarkRerunBanner'
import { useQueryClient } from '@tanstack/react-query'
import api from '~/lib/api'
import useErrorNotification from '~/hooks/useErrorNotification'
import Alert from '~/components/Alert'
import WhatsNewBanner from '~/components/WhatsNewBanner'
import { SERVICE_NAMES } from '../../constants/service_names'
import LinkTileModal from '~/components/LinkTileModal'
import { IconPlus, IconPencil, IconTrash, IconExternalLink } from '@tabler/icons-react'
import { useState } from 'react'
import { linkTileColor } from '../../constants/link_tile_colors'

const TILE_ICON = 'size-7 shrink-0'

// Maps is a Core Capability (display_order: 4)
const MAPS_ITEM = {
  label: 'Maps',
  to: '/maps',
  target: '',
  description: 'View offline maps',
  icon: <IconMapRoute className={TILE_ICON} stroke={1.75} aria-hidden="true" />,
  installed: true,
  displayOrder: 4,
  poweredBy: null,
}

// Drug Reference + "When to use what" — offline medical reference tiles.
// icon and displayOrder here are a reasonable default; both are open for the
// maintainer to re-pick to fit the dashboard's ordering conventions.
const DRUG_REFERENCE_ITEM = {
  label: 'Drug Reference',
  to: '/drug-reference',
  target: '',
  description: 'Offline FDA drug labels. Search by drug name or by symptom',
  icon: <IconPill className={TILE_ICON} stroke={1.75} aria-hidden="true" />,
  installed: true,
  displayOrder: 5,
  poweredBy: null,
}

// The ways to manage Nomad itself: a row of their own under the apps, so an installed app
// never sorts below Settings.
const MANAGE_ITEMS = [
  {
    label: 'Easy Setup',
    to: '/easy-setup',
    description: 'Pick apps, maps and content with the setup wizard',
    Icon: IconBolt,
  },
  {
    label: 'Supply Depot',
    to: '/supply-depot',
    description: 'Browse and install curated apps, or add your own Docker container',
    Icon: IconBox,
  },
  {
    label: 'Docs',
    to: '/docs/home',
    description: 'Read Nomad manuals and guides',
    Icon: IconHelp,
  },
  {
    label: 'Settings',
    to: '/settings/system',
    description: 'Content, updates, system and more',
    Icon: IconSettings,
  },
]

interface DashboardItem {
  label: string
  to: string
  target: string
  description: string
  icon: React.ReactNode
  installed: boolean
  displayOrder: number
  poweredBy: string | null
  /** Set only for user-added link tiles, which render differently and can be edited. */
  linkTile?: ServiceSlim
}

export default function Home(props: {
  system: {
    services: ServiceSlim[]
    // False when the Docker daemon did not answer.
    dockerAvailable?: boolean
  }
  // Server-computed: true when the offline FDA drug dataset is installed or
  // installing (curated Medicine tier). Gates the two medical-reference tiles
  // below so they only appear once the data exists.
  drugReferenceInstalled: boolean
}) {
  const items: DashboardItem[] = []
  const updateInfo = useUpdateAvailable();
  const rerunBanner = useBenchmarkRerunBanner()
  const queryClient = useQueryClient()
  const { showError } = useErrorNotification()
  const { aiAssistantName } = usePage<{ aiAssistantName: string }>().props

  // Link tile management. `editingTile` null with the modal open means "create".
  const [linkModalOpen, setLinkModalOpen] = useState(false)
  const [editingTile, setEditingTile] = useState<ServiceSlim | null>(null)
  // Deleting a tile is not undoable and the tiles are user-entered, so the trash
  // icon arms a confirm rather than deleting on the first click.
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [linkError, setLinkError] = useState<string | null>(null)

  const refreshServices = () => router.reload({ only: ['system'] })

  const handleDeleteTile = async (serviceName: string) => {
    const result = await api.deleteLinkTile(serviceName)
    setPendingDelete(null)
    if (!result?.success) {
      setLinkError('Failed to remove this link.')
      return
    }
    refreshServices()
  }


  const handleDismissRerunBanner = async () => {
    try {
      await api.updateSetting('benchmark.rerunBannerDismissed', true)
    } catch (error) {
      // The server refused the setting and said why; api.ts has already reported other failures.
      showError(error instanceof Error ? error.message : 'Could not hide this notice.')
      return
    }
    queryClient.invalidateQueries({ queryKey: BENCHMARK_RERUN_BANNER_QUERY_KEY })
  }

  // Check if user has visited Easy Setup. An unset flag reads back as null, which is exactly
  // the fresh install the "Start here" badge is for; only a failed or pending read hides it.
  const { data: easySetupVisited } = useSystemSetting({
    key: 'ui.hasVisitedEasySetup'
  })
  const shouldHighlightEasySetup =
    easySetupVisited !== undefined && String(easySetupVisited.value) !== 'true'

  // Add installed services (non-dependency services only). Link tiles are user-added
  // shortcuts with no container behind them, so they are collected separately below
  // and rendered with their own treatment.
  props.system.services
    .filter(
      (service) =>
        service.installed && (service.ui_location || service.custom_url) && !service.is_link_tile
    )
    .forEach((service) => {
      items.push({
        // Inject custom AI Assistant name if this is the chat service
        label: service.service_name === SERVICE_NAMES.OLLAMA && aiAssistantName ? aiAssistantName : (service.friendly_name || service.service_name),
        to:
          service.ui_location || service.custom_url
            ? getServiceLink(service.ui_location || '', service.custom_url)
            : '#',
        target: '_blank',
        description:
          service.description ||
          `Access the ${service.friendly_name || service.service_name} application`,
        icon: service.icon ? (
          <DynamicIcon icon={service.icon as DynamicIconName} className={TILE_ICON} stroke={1.75} />
        ) : (
          <IconWifiOff className={TILE_ICON} stroke={1.75} aria-hidden="true" />
        ),
        installed: service.installed,
        displayOrder: service.display_order ?? 100,
        poweredBy: service.powered_by ?? null,
      })
    })

  // User-added link tiles: shortcuts to things Nomad does not manage.
  props.system.services
    .filter((service) => service.is_link_tile && service.custom_url)
    .forEach((service) => {
      items.push({
        label: service.friendly_name || service.service_name,
        to: getServiceLink('', service.custom_url),
        target: '_blank',
        description: service.description || 'Opens in a new tab',
        icon: (
          <DynamicIcon icon={service.icon as DynamicIconName} className={TILE_ICON} stroke={1.75} />
        ),
        installed: true,
        displayOrder: service.display_order ?? 90,
        poweredBy: null,
        linkTile: service,
      })
    })

  // Add Maps as a Core Capability
  items.push(MAPS_ITEM)

  // Add the offline medical-reference tiles only once the FDA drug dataset is
  // installed (or installing) via the curated Medicine tier. Both tiles read the
  // same drug_labels table, so they gate together off one server-computed flag.
  if (props.drugReferenceInstalled) {
    items.push(DRUG_REFERENCE_ITEM)
  }

  // Sort all items by display order
  items.sort((a, b) => a.displayOrder - b.displayOrder)

  // A fresh box: no app and no reference data yet, so the next step is Easy Setup.
  const nothingInstalled =
    !props.drugReferenceInstalled &&
    !props.system.services.some((service) => service.installed && !service.is_link_tile)

  return (
    <AppLayout>
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <h1 className="sr-only">Home</h1>

        {props.system.dockerAvailable === false && (
          <Alert
            title="Docker is not responding"
            message="Nomad cannot reach Docker on this device, so it cannot tell which apps are running. Apps that are running may still open. Check that the Docker service is running, then reload this page."
            type="warning"
            variant="standard"
            className="mb-6 w-full"
          />
        )}

        {nothingInstalled && (
          <section
            aria-labelledby="home-first-run"
            className="mb-6 flex flex-col gap-4 rounded-lg border border-line bg-surface p-5 sm:flex-row sm:items-center"
          >
            <div className="min-w-0 flex-1">
              <h2 id="home-first-run" className="text-base font-semibold text-ink">
                No apps installed yet
              </h2>
              <p className="mt-1 text-sm text-ink-2">
                Run Easy Setup to choose the apps, maps and offline content this Nomad serves.
              </p>
            </div>
            <Link
              href="/easy-setup"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-md bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-hover focus-visible:focus-ring"
            >
              Start Easy Setup
            </Link>
          </section>
        )}

        <section aria-labelledby="home-apps">
          <h2 id="home-apps" className="mb-3 text-sm font-semibold text-ink-2">
            Apps
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {items.map((item) => {
              const isLinkTile = Boolean(item.linkTile)
              const opensNewTab = item.target === '_blank'
              // A link tile keeps its user-chosen tint and a dashed edge, so it never reads as
              // an app Nomad manages: users would look for Start, Stop and Update on it.
              const tileColor = linkTileColor(item.linkTile?.link_color)

              const tileContent = (
                <div
                  className={
                    isLinkTile
                      ? `flex h-full min-h-28 flex-col gap-3 rounded-lg border-2 border-dashed p-4 transition-colors sm:min-h-36 ${tileColor.border} ${tileColor.bg} hover:border-solid`
                      : 'flex h-full min-h-28 flex-col gap-3 rounded-lg border border-line border-t-[3px] border-t-accent bg-surface p-4 transition-colors hover:border-line-strong hover:border-t-accent sm:min-h-36'
                  }
                >
                  <span className={isLinkTile ? tileColor.marker : 'text-accent-ink'}>
                    {item.icon}
                  </span>
                  <span className="mt-auto block min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="line-clamp-2 min-w-0 break-words text-base font-semibold text-ink">
                        {item.label}
                      </span>
                      {opensNewTab && (
                        <>
                          <IconExternalLink
                            className="size-4 shrink-0 text-ink-3"
                            stroke={1.75}
                            aria-hidden="true"
                          />
                          <span className="sr-only">(opens in a new tab)</span>
                        </>
                      )}
                    </span>
                    {item.poweredBy && (
                      <span className="hidden truncate text-xs text-ink-3 sm:block">
                        Powered by {item.poweredBy}
                      </span>
                    )}
                    <span className="mt-0.5 hidden text-sm text-ink-2 sm:line-clamp-2">
                      {item.description}
                    </span>
                  </span>
                </div>
              )

              const linkClass = 'block h-full rounded-lg focus-visible:focus-ring'

              if (isLinkTile) {
                const tile = item.linkTile!
                const confirming = pendingDelete === tile.service_name

                return (
                  <div key={item.label} className="group relative">
                    <a
                      href={item.to}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={linkClass}
                      title="A shortcut you added. Nomad does not manage this."
                    >
                      {tileContent}
                    </a>

                    {confirming ? (
                      <div className="absolute right-2 top-2 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteTile(tile.service_name)}
                          className="inline-flex h-8 cursor-pointer items-center rounded-md bg-danger-solid px-2.5 text-xs font-medium text-on-accent hover:bg-danger-solid-hover focus-visible:focus-ring"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(null)}
                          className="inline-flex h-8 cursor-pointer items-center rounded-md border border-line-strong bg-surface px-2.5 text-xs font-medium text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      // Shown on hover, whenever the tile or a button in it has keyboard focus,
                      // and always on touch screens, which have no hover.
                      <div className="absolute right-2 top-2 flex items-center gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTile(tile)
                            setLinkModalOpen(true)
                          }}
                          title="Edit this link"
                          aria-label={`Edit the ${item.label} link`}
                          className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring"
                        >
                          <IconPencil className="size-4" stroke={1.75} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(tile.service_name)}
                          title="Remove this link"
                          aria-label={`Remove the ${item.label} link`}
                          className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md bg-surface text-ink-2 hover:bg-surface-2 hover:text-danger-fg focus-visible:focus-ring"
                        >
                          <IconTrash className="size-4" stroke={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                )
              }

              return opensNewTab ? (
                <a
                  key={item.label}
                  href={item.to}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClass}
                >
                  {tileContent}
                </a>
              ) : (
                <Link key={item.label} href={item.to} className={linkClass}>
                  {tileContent}
                </Link>
              )
            })}

            {/* Add-a-link affordance, last in the grid so it never displaces an app. */}
            <button
              type="button"
              onClick={() => {
                setEditingTile(null)
                setLinkModalOpen(true)
              }}
              className="flex min-h-28 cursor-pointer flex-col gap-3 rounded-lg border-2 border-dashed border-line-strong p-4 text-left text-ink-2 transition-[color,background-color,border-color] hover:border-accent hover:text-ink focus-visible:focus-ring sm:min-h-36"
            >
              <IconPlus className={TILE_ICON} stroke={1.75} aria-hidden="true" />
              <span className="mt-auto block">
                <span className="block text-base font-semibold">Add a Link</span>
                <span className="mt-0.5 hidden text-sm sm:block">
                  A shortcut to something else on your network
                </span>
              </span>
            </button>
          </div>
        </section>

        {linkError && (
          <Alert title={linkError} type="error" variant="solid" className="mt-4 w-full" />
        )}

        {updateInfo?.updateAvailable && (
          <Alert
            title="An update is available for Nomad"
            type="info-inverted"
            variant="solid"
            className="mt-6 w-full"
            buttonProps={{
              variant: 'primary',
              children: 'Go to Settings',
              icon: 'IconSettings',
              onClick: () => router.visit('/settings/update'),
            }}
          />
        )}
        <div className="mt-6 empty:hidden">
          <WhatsNewBanner />
        </div>
        {rerunBanner?.show && (
          <Alert
            title="Your benchmark can be re-scored with Score v2"
            message="We've upgraded the benchmark scoring system. Re-run your benchmark to get an updated Score v2 result on the community leaderboard."
            type="info-inverted"
            variant="solid"
            className="mt-6 w-full"
            dismissible
            onDismiss={handleDismissRerunBanner}
            buttonProps={{
              variant: 'primary',
              children: 'Re-run benchmark',
              icon: 'IconRefresh',
              onClick: () => router.visit('/settings/benchmark'),
            }}
          />
        )}

        <section aria-labelledby="home-manage" className="mt-8">
          <h2 id="home-manage" className="mb-3 text-sm font-semibold text-ink-2">
            Manage
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {MANAGE_ITEMS.map(({ label, to, description, Icon }) => (
              <Link
                key={label}
                href={to}
                className="relative flex min-h-14 items-start gap-3 rounded-lg border border-line bg-surface-2 p-4 transition-[color,background-color,border-color] hover:border-line-strong focus-visible:focus-ring sm:min-h-20"
              >
                <Icon
                  className="mt-0.5 size-5 shrink-0 text-accent-ink"
                  stroke={1.75}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block text-base font-semibold text-ink">{label}</span>
                  <span className="mt-0.5 hidden text-sm text-ink-2 sm:line-clamp-2">
                    {description}
                  </span>
                </span>
                {label === 'Easy Setup' && shouldHighlightEasySetup && (
                  <span className="absolute -top-2 right-3 rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-on-accent">
                    Start here
                  </span>
                )}
              </Link>
            ))}
          </div>
        </section>
      </div>

      <LinkTileModal
        open={linkModalOpen}
        tile={editingTile}
        onClose={() => setLinkModalOpen(false)}
        onSaved={() => {
          setLinkModalOpen(false)
          refreshServices()
        }}
        showError={(msg) => setLinkError(msg)}
      />
    </AppLayout>
  )
}
