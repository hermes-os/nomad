import { test } from '@japa/runner'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import { createServer, type Plugin, type ViteDevServer } from 'vite'

/**
 * Toasts, progress bars and the Settings pages they share (System, Updates, Legal Notices),
 * rendered for real: Vite's SSR loader compiles the TSX and react-dom/server renders it. Modules
 * that need a running app are replaced with stubs.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')

const STUBS: Record<string, string> = {
  'react-adonis-transmit': 'export const useTransmit = () => ({ subscribe: () => () => {} })',
  '@inertiajs/react': [
    "export const usePage = () => ({ url: '/settings/system', props: {} })",
    "export const Link = 'a'",
    'export const Head = () => null',
  ].join('\n'),
}

/** Stubbed by path, after the `~/` alias resolves. */
const PATH_STUBS: [RegExp, string][] = [
  [
    /\/inertia\/hooks\/useOllamaModelDownloads(\.ts)?$/,
    'export default () => ({ downloads: globalThis.__modelDownloads ?? [], removeDownload() {} })',
  ],
  [/\/inertia\/layouts\/SettingsLayout(\.tsx)?$/, 'export default ({ children }) => children'],
]

const stubs: Plugin = {
  name: 'shared-feedback-stubs',
  enforce: 'pre',
  async resolveId(id, importer) {
    if (id in STUBS) return `\0stub:${id}`
    const relative = id.startsWith('.')
      ? await this.resolve(id, importer, { skipSelf: true })
      : null
    const resolved = id.startsWith('.') ? relative?.id : id
    const index = PATH_STUBS.findIndex(([pattern]) => resolved && pattern.test(resolved))
    return index === -1 ? undefined : `\0pathstub:${index}`
  },
  load(id) {
    if (id.startsWith('\0stub:')) return STUBS[id.slice('\0stub:'.length)]
    if (id.startsWith('\0pathstub:')) return PATH_STUBS[Number(id.slice('\0pathstub:'.length))][1]
    return undefined
  },
}

const MODULES = {
  ActiveDownloads: '/inertia/components/ActiveDownloads.tsx',
  ActiveModelDownloads: '/inertia/components/ActiveModelDownloads.tsx',
  ActiveEmbedJobs: '/inertia/components/ActiveEmbedJobs.tsx',
  HorizontalBarChart: '/inertia/components/HorizontalBarChart.tsx',
  ProgressBar: '/inertia/components/ProgressBar.tsx',
  ContentUpdatesSection: '/inertia/components/updates/ContentUpdatesSection.tsx',
  ModalContext: '/inertia/context/ModalContext.ts',
  NotificationContext: '/inertia/context/NotificationContext.ts',
  NotificationProvider: '/inertia/providers/NotificationProvider.tsx',
  LegalPage: '/inertia/pages/settings/legal.tsx',
  SystemPage: '/inertia/pages/settings/system.tsx',
}

const m = {} as Record<keyof typeof MODULES, any>
let vite: ViteDevServer

const h = React.createElement
const render = (element: React.ReactElement) => ReactDOMServer.renderToStaticMarkup(element)

/** Renders `element` with the given queries already answered. */
function withQueries(data: [string[], unknown][], element: React.ReactElement) {
  const client = new QueryClient()
  for (const [key, value] of data) client.setQueryData(key, value)
  try {
    return render(h(QueryClientProvider, { client }, element))
  } finally {
    client.clear()
  }
}

/** Every opening tag with the given role. */
const withRole = (html: string, role: string) =>
  html.match(new RegExp(`<[a-z]+\\b[^>]*\\brole="${role}"[^>]*>`, 'g')) ?? []

const attr = (tag: string | undefined, name: string) =>
  tag === undefined ? undefined : new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

/** A clock the test moves by hand. */
function fakeClock() {
  let now = 0
  let next = 1
  const pending = new Map<number, { at: number; fn: () => void }>()
  return {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      pending.set(next, { at: now + ms, fn })
      return next++
    },
    clearTimeout: (handle: number) => pending.delete(handle),
    advance(ms: number) {
      now += ms
      for (const [handle, timer] of [...pending]) {
        if (timer.at <= now) {
          pending.delete(handle)
          timer.fn()
        }
      }
    },
  }
}

const download = {
  jobId: '1',
  url: 'https://example.com/wikipedia.zim',
  filepath: '/storage/zim/wikipedia.zim',
  filetype: 'zim',
  progress: 40,
  downloadedBytes: 400 * 1024 * 1024,
  totalBytes: 1024 * 1024 * 1024,
  lastProgressTime: Date.now(),
  status: 'active',
}

test.group('Shared: toasts, progress bars and the System, Updates and Legal pages', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-shared-feedback-vite'),
      logLevel: 'error',
      appType: 'custom',
      plugins: [stubs],
      resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
      esbuild: { jsx: 'automatic' },
      ssr: { noExternal: Object.keys(STUBS) },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    for (const [name, path] of Object.entries(MODULES)) {
      m[name as keyof typeof MODULES] = await vite.ssrLoadModule(path)
    }
    return () => vite.close()
  })

  test('an error toast stays 10 s, others 5 s, and a duration the caller names is kept', ({
    assert,
  }) => {
    const { toastDuration } = m.NotificationProvider
    assert.equal(toastDuration({ type: 'error', message: 'x' }), 10_000)
    assert.equal(toastDuration({ type: 'success', message: 'x' }), 5000)
    assert.equal(toastDuration({ type: 'info', message: 'x' }), 5000)
    assert.equal(toastDuration({ type: 'error', message: 'x', duration: 3000 }), 3000)
    assert.equal(toastDuration({ type: 'info', message: 'x', duration: 0 }), 0)
  })

  test('a toast countdown stops while paused and goes on with the time it had left', ({
    assert,
  }) => {
    const clock = fakeClock()
    let expired = 0
    const timer = m.NotificationProvider.pausableTimer(5000, () => expired++, clock)
    clock.advance(10_000)
    assert.equal(expired, 0, 'it starts paused')
    timer.resume()
    clock.advance(3000)
    timer.pause()
    assert.equal(timer.timeLeft(), 2000)
    clock.advance(60_000)
    assert.equal(expired, 0, 'a paused countdown does not expire')
    timer.resume()
    clock.advance(1999)
    assert.equal(expired, 0)
    clock.advance(1)
    assert.equal(expired, 1)
    timer.resume()
    clock.advance(10_000)
    assert.equal(expired, 1, 'it expires once')
  })

  test('dismissing the focused toast hands focus on from the keyboard and lets it go on a click', ({
    assert,
  }) => {
    const { focusAfterDismiss, isKeyboardClick } = m.NotificationProvider
    const ids = ['a', 'b', 'c']
    assert.equal(focusAfterDismiss(ids, 'a', true), 'b', 'the next toast')
    assert.equal(focusAfterDismiss(ids, 'c', true), 'b', 'the previous toast, from the last')
    assert.equal(focusAfterDismiss(['a'], 'a', true), 'return', 'back where focus came from')
    assert.equal(focusAfterDismiss(ids, 'gone', true), 'return')
    // A click or a tap focuses the button by itself; handed on, focus would stay in the stack
    // and keep the other toasts from ever expiring.
    assert.isNull(focusAfterDismiss(ids, 'a', false))
    assert.isNull(focusAfterDismiss(['a'], 'a', false))
    assert.isTrue(isKeyboardClick({ detail: 0 }), 'Enter, Space or a screen reader')
    assert.isFalse(isKeyboardClick({ detail: 1 }), 'a mouse click or a tap')
  })

  test('the stack pauses its toasts on hover and focus', async ({ assert }) => {
    const source = await read('inertia/providers/NotificationProvider.tsx')
    assert.include(source, 'paused={hovered || focusInside}')
  })

  test('each toast has a named dismiss button, and an error is an alert', ({ assert }) => {
    const { ToastItem } = m.NotificationProvider
    const toast = (type: string) =>
      render(
        h(ToastItem, {
          toast: { id: 'a', type, message: 'Saved', duration: 5000 },
          paused: false,
          onDismiss() {},
        })
      )
    const info = toast('success')
    const button = /<button\b[^>]*>/.exec(info)?.[0] ?? ''
    assert.equal(attr(button, 'aria-label'), 'Dismiss notification')
    assert.equal(attr(button, 'type'), 'button')
    assert.include(button, 'focus-visible:focus-ring')
    assert.notInclude(info, 'role="alert"')
    assert.include(toast('error'), 'role="alert"')

    // The stack is a polite live region whether or not it holds a toast.
    const html = render(h(m.NotificationProvider.default, null, h('main', null, 'page')))
    assert.match(html, /<div [^>]*aria-live="polite"/)
  })

  test('a progress bar has its role, value, range and name, clamped to 0-100', ({ assert }) => {
    const ProgressBar = m.ProgressBar.default
    const tag = (props: Record<string, unknown>) =>
      withRole(render(h(ProgressBar, { label: 'Download of a.zim', ...props })), 'progressbar')[0]
    const bar = tag({ value: 41.6, detail: '416 MB of 1 GB' })
    assert.equal(attr(bar, 'aria-valuenow'), '42')
    assert.equal(attr(bar, 'aria-valuemin'), '0')
    assert.equal(attr(bar, 'aria-valuemax'), '100')
    assert.equal(attr(bar, 'aria-label'), 'Download of a.zim')
    assert.equal(attr(bar, 'aria-valuetext'), '42%, 416 MB of 1 GB')
    assert.equal(attr(tag({ value: 140 }), 'aria-valuenow'), '100')
    assert.equal(attr(tag({ value: Number.NaN }), 'aria-valuenow'), '0')
    assert.isUndefined(attr(tag({ value: 5 }), 'aria-valuetext'))
  })

  test('content, model and embedding progress bars are progress bars with a value', ({
    assert,
  }) => {
    const content = withQueries([[['download-jobs'], [download]]], h(m.ActiveDownloads.default, {}))
    const [contentBar] = withRole(content, 'progressbar')
    assert.equal(attr(contentBar, 'aria-valuenow'), '40')
    assert.equal(attr(contentBar, 'aria-label'), 'Download of wikipedia.zim')
    assert.equal(attr(contentBar, 'aria-valuetext'), '40%, 400 MB of 1 GB')
    ;(globalThis as any).__modelDownloads = [
      { model: 'llama3:8b', percent: 12.5, jobId: '7', downloadedBytes: 0, totalBytes: 0 },
    ]
    try {
      const modals = {
        openModal() {},
        closeModal() {},
        closeAllModals() {},
        _getCurrentModals: () => ({}),
      }
      const models = render(
        h(
          m.ModalContext.ModalContext.Provider,
          { value: modals },
          h(m.ActiveModelDownloads.default, {})
        )
      )
      const [modelBar] = withRole(models, 'progressbar')
      assert.equal(attr(modelBar, 'aria-valuenow'), '13')
      assert.equal(attr(modelBar, 'aria-label'), 'Download of llama3:8b')
    } finally {
      delete (globalThis as any).__modelDownloads
    }

    const embeds = withQueries(
      [[['embed-jobs'], [{ jobId: 'e1', fileName: 'manual.pdf', progress: 70, status: 'active' }]]],
      h(m.ActiveEmbedJobs.default, {})
    )
    const [embedBar] = withRole(embeds, 'progressbar')
    assert.equal(attr(embedBar, 'aria-valuenow'), '70')
    assert.equal(attr(embedBar, 'aria-label'), 'Processing manual.pdf')
  })

  test('storage bars are meters, named for their disk', ({ assert }) => {
    const html = render(
      h(m.HorizontalBarChart.default, {
        items: [{ label: '/dev/sda', value: 80, used: '80 GB', total: '100 GB' }],
      })
    )
    assert.lengthOf(withRole(html, 'progressbar'), 0)
    const [meter] = withRole(html, 'meter')
    assert.equal(attr(meter, 'aria-label'), '/dev/sda')
    assert.equal(attr(meter, 'aria-valuenow'), '80')
    assert.equal(attr(meter, 'aria-valuetext'), '80%, 80 GB of 100 GB')
  })

  test('the Early Access switch keeps focus while it saves', async ({ assert }) => {
    const source = await read('inertia/pages/settings/update.tsx')
    const tags = source.match(/<Switch\b(?:=>|[^>])*>/g) ?? []
    assert.isAbove(tags.length, 0)
    for (const tag of tags) {
      assert.notMatch(/\sdisabled=\{([^}]*)\}/.exec(tag)?.[1] ?? '', /isPending/, tag)
    }
    assert.isTrue(tags.some((tag) => /\sbusy=\{updateSettingMutation\.isPending\}/.test(tag)))
  })

  test('small buttons on the Updates page have a 44px hit area on touch screens', async ({
    assert,
  }) => {
    const dir = new URL('inertia/components/updates/', appRoot)
    const sections = await readdir(dir)
    const files = [
      'inertia/pages/settings/update.tsx',
      ...sections
        .filter((name) => name.endsWith('.tsx'))
        .map((name) => `inertia/components/updates/${name}`),
    ]
    let small = 0
    for (const file of files) {
      const source = await read(file)
      for (const tag of source.match(/<StyledButton\b(?:=>|[^>])*>/g) ?? []) {
        if (!/\ssize="sm"/.test(tag)) continue
        small++
        assert.include(tag, 'pointer-coarse:min-h-11', `${file}: ${tag}`)
      }
    }
    // View Update Logs, two Save Schedule buttons, Update All and each row's Update.
    assert.equal(small, 5)
  })

  test('Check for Content Updates sits in the section header, which wraps on phones', ({
    assert,
  }) => {
    const notifications = {
      notifications: [],
      addNotification() {},
      removeNotification() {},
      removeAllNotifications() {},
    }
    const html = withQueries(
      [],
      h(
        m.NotificationContext.NotificationContext.Provider,
        { value: notifications },
        h(m.ContentUpdatesSection.default)
      )
    )
    const header =
      /<div class="([^"]*)"><h2 [^>]*>Manual Content Updates<\/h2><div [^>]*>(.*?)<\/div><\/div>/.exec(
        html
      )
    assert.exists(header, html)
    assert.include(header![1], 'flex-col')
    assert.include(header![1], 'sm:flex-row')
    assert.include(header![2], 'Check for Content Updates')
  })

  test('the System page shows the core count once, and one memory percentage', ({ assert }) => {
    const info = {
      cpu: { cores: 12, physicalCores: 6, manufacturer: 'Acme', brand: 'Z1' },
      currentLoad: { currentLoad: 10 },
      mem: { total: 1000, available: 565, used: 900, swaptotal: 0, swapused: 0 },
      os: {},
      uptime: { uptime: 3600 },
      disk: [],
      fsSize: [],
    }
    const html = withQueries([], h(m.SystemPage.default, { system: { info } }))
    // The Processor card's Logical Cores row; nothing else repeats the count.
    assert.include(html, 'Logical Cores')
    assert.notInclude(html, 'CPU Cores')
    assert.notMatch(html, /12 cores/)
    assert.lengthOf(html.match(/>12</g) ?? [], 1, html)
    // 43.5% used: the gauge rounds it to 44%, and so does the Memory Allocation line.
    assert.include(html, '44% utilized')
    assert.notInclude(html, '43.5')
  })

  test('Legal Notices credit the map data and each bundled map library by its own licence', async ({
    assert,
  }) => {
    const html = render(h(m.LegalPage.default))
    assert.include(html, 'OpenStreetMap contributors')
    assert.include(html, 'Open Database License (ODbL)')
    assert.include(html, 'https://www.openstreetmap.org/copyright')
    for (const [name, pkg] of [
      ['MapLibre GL JS', 'maplibre-gl'],
      ['react-map-gl', 'react-map-gl'],
      ['PMTiles', 'pmtiles'],
      ['Protomaps Basemaps', '@protomaps/basemaps'],
    ]) {
      const json = JSON.parse(await read(`node_modules/${pkg}/package.json`))
      const item = new RegExp(`<strong>${name}</strong> - [^<]*\\(([^)]*) License\\)`).exec(html)
      assert.exists(item, name)
      assert.equal(item![1], json.license, name)
    }
  })
})
