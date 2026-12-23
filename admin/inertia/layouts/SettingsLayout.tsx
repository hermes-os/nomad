import {
  IconAdjustments,
  IconArrowBigUpLines,
  IconChartBar,
  IconCode,
  IconDashboard,
  IconFolder,
  IconGavel,
  IconHeart,
  IconInfoCircle,
  IconMapRoute,
  IconMovie,
  IconSettings,
  IconWand,
  IconZoom
} from '@tabler/icons-react'
import { usePage } from '@inertiajs/react'
import { getServiceLink } from '~/lib/navigation'
import useServiceInstalledStatus from '~/hooks/useServiceInstalledStatus'
import useCreatorPacks from '~/hooks/useCreatorPacks'
import { useSystemSetting } from '~/hooks/useSystemSetting'
import { SERVICE_NAMES } from '../../constants/service_names'
import AppShell from './AppShell'

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { aiAssistantName } = usePage<{ aiAssistantName: string }>().props
  const { isInstalled: aiAssistantInstalled } = useServiceInstalledStatus(SERVICE_NAMES.OLLAMA)
  // Only show the Creator Packs entry on builds that can actually install packs
  // (release-injected key present) — a fork built from source has no key.
  const { configured: creatorPacksConfigured } = useCreatorPacks()
  // Dozzle is a management-compose container rather than a `services` row, so the
  // per-app custom_url override has nothing to attach to. Fall back to the override
  // set in Advanced settings so the link works behind a reverse proxy / local DNS.
  const { data: serviceLogsUrlSetting } = useSystemSetting({ key: 'ui.serviceLogsUrl' })

  // Grouped by task. Supply Depot is not listed: it has its own link in the app bar, and listing
  // it here sent people out of Settings from what looked like a settings page.
  const navigation = [
    { group: 'Content', name: 'Content Explorer', href: '/settings/zim/remote-explorer', icon: IconZoom, current: false },
    { group: 'Content', name: 'Content Manager', href: '/settings/zim', icon: IconFolder, current: false },
    { group: 'Content', name: 'Maps Manager', href: '/settings/maps', icon: IconMapRoute, current: false },
    ...(creatorPacksConfigured ? [{ group: 'Content', name: 'Creator Packs', href: '/settings/creator-packs', icon: IconMovie, current: false }] : []),
    ...(aiAssistantInstalled ? [{ group: 'AI', name: aiAssistantName, href: '/settings/models', icon: IconWand, current: false }] : []),
    { group: 'System', name: 'System', href: '/settings/system', icon: IconSettings, current: false },
    { group: 'System', name: 'Updates', href: '/settings/update', icon: IconArrowBigUpLines, current: false },
    { group: 'System', name: 'Benchmark', href: '/settings/benchmark', icon: IconChartBar, current: false },
    { group: 'System', name: 'Advanced', href: '/settings/advanced', icon: IconAdjustments, current: false },
    {
      group: 'Tools',
      name: 'Service Logs & Metrics',
      href: getServiceLink('9999', serviceLogsUrlSetting?.value),
      icon: IconDashboard,
      current: false,
      target: '_blank',
    },
    // /reference is a standalone HTML page, not an Inertia one: an Inertia visit to it opens the
    // response in an error overlay, so it opens in its own tab like Service Logs.
    { group: 'Tools', name: 'API Reference', href: '/reference', icon: IconCode, current: false, target: '_blank' },
    { group: 'About', name: 'About Nomad', href: '/about', icon: IconInfoCircle, current: false },
    { group: 'About', name: 'Support the Project', href: '/settings/support', icon: IconHeart, current: false },
    { group: 'About', name: 'Legal Notices', href: '/settings/legal', icon: IconGavel, current: false },
  ]

  // Settings pages render their own <main>, so the shell adds no landmark around them.
  return (
    <AppShell nav={{ title: 'Settings', items: navigation }} landmark={false}>
      {children}
    </AppShell>
  )
}
