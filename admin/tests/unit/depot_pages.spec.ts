import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import { createServer, type Plugin, type ViteDevServer } from 'vite'

/**
 * Supply Depot and Home rendered for real, with the hooks, the modals and the layout stubbed.
 * Headless UI's Menu renders its items only while open, so the stub renders every item, with
 * the disabled state Headless UI would give it: the test reads which items a card offers. The
 * keyboard behaviour is Headless UI's own.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')

const NONE = 'export default function Stub() { return null }'

/** Replacement modules, by the file they replace or the package they stand for. */
const STUBS: Record<string, string> = {
  '/inertia/lib/api.ts': 'export default new Proxy({}, { get: () => async () => undefined })',
  '/inertia/lib/navigation.ts':
    'export const getServiceLink = (location, custom) => custom || `http://nomad.lan:${location}`',
  '/inertia/layouts/AppLayout.tsx':
    'export default function AppLayout({ children }) { return children }',
  '/inertia/hooks/useErrorNotification.ts':
    'export default function useErrorNotification() { return { showError() {} } }',
  '/inertia/context/NotificationContext.ts':
    'export function useNotifications() { return { addNotification() {} } }',
  '/inertia/hooks/useInternetStatus.ts':
    'export default function useInternetStatus() { return { isOnline: true } }',
  '/inertia/hooks/useAppAutoUpdateStatus.ts':
    'export function useAppAutoUpdateStatus() { return { data: { enabled: true } } }',
  '/inertia/hooks/useServiceInstallationActivity.ts':
    'export default function useServiceInstallationActivity() { return [] }',
  '/inertia/hooks/useUpdateAvailable.ts': 'export function useUpdateAvailable() { return null }',
  '/inertia/hooks/useSystemSetting.ts':
    'export function useSystemSetting() { return { data: undefined } }',
  '/inertia/hooks/useBenchmarkRerunBanner.ts':
    "export function useBenchmarkRerunBanner() { return null }\nexport const BENCHMARK_RERUN_BANNER_QUERY_KEY = ['x']",
  '/inertia/components/CustomAppModal.tsx': NONE,
  '/inertia/components/AppUrlModal.tsx': NONE,
  '/inertia/components/ServiceLogsModal.tsx': NONE,
  '/inertia/components/ServiceStatsModal.tsx': NONE,
  '/inertia/components/UpdateServiceModal.tsx': NONE,
  '/inertia/components/InstallActivityFeed.tsx': NONE,
  '/inertia/components/StyledModal.tsx': NONE,
  '/inertia/components/WhatsNewBanner.tsx': NONE,
  '/inertia/components/LinkTileModal.tsx': NONE,
  'react-adonis-transmit': 'export function useTransmit() { return { subscribe: () => () => {} } }',
  '@tanstack/react-query': 'export function useQueryClient() { return {} }',
  '@inertiajs/react': [
    "import { createElement } from 'react'",
    'export const Head = () => null',
    'export const router = {}',
    "export const usePage = () => ({ props: { aiAssistantName: 'Assistant' } })",
    "export const Link = ({ href, children, ...props }) => createElement('a', { href, ...props }, children)",
  ].join('\n'),
  '@headlessui/react': [
    "import { createElement, Fragment, cloneElement } from 'react'",
    'export const Menu = ({ children }) => createElement(Fragment, null, children)',
    'export const MenuButton = ({ children }) => children',
    "export const MenuItems = ({ children }) => createElement('div', { role: 'menu' }, children)",
    "export const MenuItem = ({ disabled, children }) => cloneElement(children, { 'data-disabled': disabled ? '' : undefined, role: 'menuitem' })",
  ].join('\n'),
}

const stubs: Plugin = {
  name: 'depot-pages-stubs',
  enforce: 'pre',
  async resolveId(id, importer, options) {
    if (id.startsWith('\0')) return
    if (id in STUBS) return `\0stub:${id}`
    const resolved = await this.resolve(id, importer, { ...options, skipSelf: true })
    const file = resolved?.id.split('?')[0] ?? ''
    const stub = Object.keys(STUBS).find((path) => path.startsWith('/') && file.endsWith(path))
    return stub ? `\0stub:${stub}` : undefined
  },
  load: (id) => (id.startsWith('\0stub:') ? STUBS[id.slice('\0stub:'.length)] : undefined),
}

let vite: ViteDevServer
let SupplyDepot: React.FC<any>
let Home: React.FC<any>

function service(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    service_name: 'nomad_kiwix_server',
    friendly_name: 'Kiwix',
    description: 'Offline Wikipedia',
    icon: null,
    installed: true,
    installation_status: 'idle',
    status: 'running',
    ui_location: '8090',
    custom_url: null,
    powered_by: 'Kiwix',
    display_order: 1,
    container_image: 'ghcr.io/kiwix/kiwix-serve:3.7.0',
    available_update_version: null,
    auto_update_enabled: false,
    is_custom: false,
    is_user_modified: false,
    is_deprecated: false,
    is_link_tile: false,
    link_color: null,
    category: 'education',
    ...overrides,
  }
}

const render = (component: React.FC<any>, props: unknown) =>
  ReactDOMServer.renderToStaticMarkup(React.createElement(component, props as any))

/** The text of each menu item a card offers, with "(disabled)" after one that is disabled. */
function menuItems(html: string): string[] {
  return [
    ...html.matchAll(/<(?:button|a)\b([^>]*role="menuitem"[^>]*)>([\s\S]*?)<\/(?:button|a)>/g),
  ].map(([, attributes, inner]) => {
    const text = inner
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    return attributes.includes('data-disabled=""') ? `${text} (disabled)` : text
  })
}

/** The buttons whose text is `label`, or starts with it and a space. */
const buttons = (html: string, label: string) =>
  [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].filter(([, , inner]) => {
    const text = inner.replace(/<[^>]+>/g, '').trim()
    return text === label || text.startsWith(`${label} `)
  })

test.group('Supply Depot and Home when Docker cannot be reached', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-depot-pages-vite'),
      logLevel: 'error',
      appType: 'custom',
      plugins: [stubs],
      resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
      esbuild: { jsx: 'automatic' },
      ssr: {
        noExternal: [
          '@inertiajs/react',
          '@headlessui/react',
          'react-adonis-transmit',
          '@tanstack/react-query',
        ],
      },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    const depot = await vite.ssrLoadModule('/inertia/pages/supply-depot.tsx')
    const home = await vite.ssrLoadModule('/inertia/pages/home.tsx')
    SupplyDepot = depot.default
    Home = home.default
    return () => vite.close()
  })

  test('an app whose status is unknown is not shown as stopped, and offers no Start', async ({
    assert,
  }) => {
    const html = render(SupplyDepot, {
      system: { services: [service({ status: 'unknown' })], dockerAvailable: false },
    })
    assert.include(html, 'Docker is not responding')
    assert.include(html, 'Status unknown')
    assert.notInclude(html, 'Stopped')
    assert.deepEqual(menuItems(html), [
      'Logs (disabled)',
      'Stats (disabled)',
      'Edit (disabled)',
      'Set custom URL',
      'Auto-update: Off',
      'Force Reinstall (disabled)',
      'Uninstall (disabled)',
    ])
  })

  test('with Docker answering, a stopped app offers Start and Restart', async ({ assert }) => {
    const html = render(SupplyDepot, {
      system: { services: [service({ status: 'exited' })], dockerAvailable: true },
    })
    assert.notInclude(html, 'Docker is not responding')
    assert.include(html, 'Stopped')
    assert.deepEqual(menuItems(html), [
      'Start',
      'Restart',
      'Logs',
      'Stats',
      'Edit',
      'Set custom URL',
      'Auto-update: Off',
      'Force Reinstall',
      'Uninstall',
    ])
  })

  test('nothing to install is offered while Docker cannot be reached', async ({ assert }) => {
    const available = service({ installed: false, status: 'unknown', service_name: 'nomad_x' })
    const down = render(SupplyDepot, { system: { services: [available], dockerAvailable: false } })
    const up = render(SupplyDepot, { system: { services: [available], dockerAvailable: true } })
    for (const [html, disabled] of [
      [down, true],
      [up, false],
    ] as const) {
      const [install] = buttons(html, 'Install')
      const [custom] = buttons(html, 'Add Custom App')
      assert.equal(/\sdisabled=""/.test(install[1]), disabled)
      assert.equal(/\sdisabled=""/.test(custom[1]), disabled)
    }
  })

  test('Install, Open and Manage name the app, and Open is one link', async ({ assert }) => {
    const html = render(SupplyDepot, {
      system: {
        services: [
          service(),
          service({ installed: false, service_name: 'nomad_y', friendly_name: 'Jellyfin' }),
        ],
        dockerAvailable: true,
      },
    })
    const text = (fragment: string) =>
      fragment
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    assert.equal(text(buttons(html, 'Install')[0][0]), 'Install Jellyfin')
    assert.equal(text(buttons(html, 'Manage')[0][0]), 'Manage Kiwix')
    const open = /<a\b[^>]*target="_blank"[^>]*>(?:(?!<\/a>)[\s\S])*Open[\s\S]*?<\/a>/.exec(html)
    assert.exists(open)
    assert.equal(text(open![0]), 'Open Kiwix (opens in a new tab)')
    assert.notInclude(open![0], '<button', 'no button inside the link')
  })

  test('a custom app in the Custom category shows one Custom badge', async ({ assert }) => {
    const custom = (category: string) =>
      render(SupplyDepot, {
        system: {
          services: [service({ is_custom: true, category, service_name: 'nomad_custom_notes' })],
          dockerAvailable: true,
        },
      })
    const badges = (html: string) =>
      [
        ...html.matchAll(/<span class="text-xs px-2 py-0\.5 rounded-full[^"]*">([^<]*)<\/span>/g),
      ].map(([, label]) => label)
    assert.deepEqual(badges(custom('custom')), ['Custom'])
    assert.deepEqual(badges(custom('media')), ['Media', 'Custom'])
  })

  test('Home warns when Docker cannot be reached', async ({ assert }) => {
    const props = (dockerAvailable: boolean) => ({
      system: { services: [service({ status: 'unknown' })], dockerAvailable },
      drugReferenceInstalled: false,
    })
    assert.include(render(Home, props(false)), 'Docker is not responding')
    assert.notInclude(render(Home, props(true)), 'Docker is not responding')
  })
})

test.group('Supply Depot markup', () => {
  test('Force Reinstall says what it deletes and what it keeps', async ({ assert }) => {
    const page = await read('inertia/pages/supply-depot.tsx')
    assert.notInclude(page, 'This will delete all app data')
    assert.notInclude(page, 'Wipe & Reinstall')
    assert.include(page, 'confirmText="Delete volumes and reinstall"')
    assert.match(page, /the Docker volumes named\s+after this app/)
    // A custom app may bind folders outside the storage folder; those stay too.
    assert.match(page, /Folders on this device that the app uses, such as its folder in Nomad's/)
    assert.match(page, /storage, stay\s+on disk, and the new install uses them again/)
  })

  test('the running dot, the checkboxes and the menu icons use the role tokens', async ({
    assert,
  }) => {
    const page = await read('inertia/pages/supply-depot.tsx')
    // The brand accent read as a status; and success-solid is 2.5:1 on the dark surface.
    assert.include(
      page,
      '<span className="h-2 w-2 rounded-full bg-success-fg" aria-hidden="true" />'
    )
    assert.notMatch(page, /accent-desert-/)
    assert.equal(page.match(/className="accent-accent-ink h-4 w-4 rounded"/g)?.length, 3)
    assert.include(page, "const MENU_ICON = 'h-4 w-4 shrink-0'")
  })

  test('a category chip takes taps 44px tall on a touch screen only', async ({ assert }) => {
    const page = await read('inertia/pages/supply-depot.tsx')
    assert.include(page, 'pointer-coarse:after:h-11')
    assert.include(page, 'pointer-coarse:gap-y-[18px]')
    // The desktop look is unchanged: the chip itself keeps its size.
    assert.include(page, 'relative px-3 py-1 rounded-full text-xs font-medium')
  })
})
