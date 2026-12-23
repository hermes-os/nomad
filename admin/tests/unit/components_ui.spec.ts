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
 * Shared components rendered for real, as in design_primitives.spec.ts: Vite's SSR loader
 * compiles the TSX and react-dom/server renders it. Two modules that need a running app are
 * replaced: Transmit's live-update hook and Inertia's page props.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')

const STUBS: Record<string, string> = {
  'react-adonis-transmit': 'export const useTransmit = () => ({ subscribe: () => () => {} })',
  '@inertiajs/react': [
    "export const usePage = () => ({ url: '/settings/system', props: { aiAssistantName: 'Assistant' } })",
    "export const Link = 'a'",
  ].join('\n'),
}

const stubs: Plugin = {
  name: 'components-ui-stubs',
  enforce: 'pre',
  resolveId: (id) => (id in STUBS ? `\0stub:${id}` : undefined),
  load: (id) => (id.startsWith('\0stub:') ? STUBS[id.slice('\0stub:'.length)] : undefined),
}

const MODULES = {
  ActiveDownloads: '/inertia/components/ActiveDownloads.tsx',
  ActiveModelDownloads: '/inertia/components/ActiveModelDownloads.tsx',
  ChatInterface: '/inertia/components/chat/ChatInterface.tsx',
  CollectionCombobox: '/inertia/components/chat/CollectionCombobox.tsx',
  InfoTooltip: '/inertia/components/InfoTooltip.tsx',
  ModalContext: '/inertia/context/ModalContext.ts',
  NotificationContext: '/inertia/context/NotificationContext.ts',
  ScoreReveal: '/inertia/components/benchmark/ScoreReveal.tsx',
  StyledSidebar: '/inertia/components/StyledSidebar.tsx',
  Switch: '/inertia/components/inputs/Switch.tsx',
  linkTileColors: '/constants/link_tile_colors.ts',
  tooltipPosition: '/inertia/components/tooltip_position.ts',
}

const m = {} as Record<keyof typeof MODULES, any>
let vite: ViteDevServer

const h = React.createElement
const render = (element: React.ReactElement) => ReactDOMServer.renderToStaticMarkup(element)

/** Renders `element` with the download list query already answered with `downloads`. */
function withDownloads(
  key: string[],
  downloads: unknown[] | undefined,
  element: React.ReactElement
) {
  const client = new QueryClient()
  if (downloads) client.setQueryData(key, downloads)
  try {
    return render(h(QueryClientProvider, { client }, element))
  } finally {
    client.clear()
  }
}

/** The first opening tag of `name` in the markup. */
function openingTag(html: string, name: string): string {
  const found = new RegExp(`<${name}\\b[^>]*>`).exec(html)
  if (!found) throw new Error(`no <${name}> in ${html}`)
  return found[0]
}

const classOf = (tag: string) => /class="([^"]*)"/.exec(tag)?.[1] ?? ''

/** Every opening <button> tag in TSX source; `=>` lets arrow functions sit in the tag. */
const buttonTags = (source: string) => source.match(/<button\b(?:=>|[^>])*>/g) ?? []

const download = {
  jobId: '1',
  url: 'https://example.com/wikipedia.zim',
  filepath: '/storage/zim/wikipedia.zim',
  filetype: 'zim',
  progress: 40,
  downloadedBytes: 400,
  totalBytes: 1000,
  lastProgressTime: Date.now(),
  status: 'active',
}

test.group('Components: empty sections, names and focus', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-components-ui-vite'),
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

  test('a download list for one file type renders nothing until a download starts', ({
    assert,
  }) => {
    const ActiveDownloads = m.ActiveDownloads.default
    for (const downloads of [[], undefined]) {
      const html = withDownloads(
        ['download-jobs', 'map'],
        downloads,
        h(ActiveDownloads, { filetype: 'map', withHeader: true })
      )
      assert.equal(html, '')
    }
    const busy = withDownloads(
      ['download-jobs', 'zim'],
      [download],
      h(ActiveDownloads, { filetype: 'zim', withHeader: true })
    )
    assert.include(busy, 'Active Downloads')
    assert.include(busy, 'wikipedia.zim')
    // A caller can still ask for the empty line.
    assert.include(
      withDownloads(
        ['download-jobs', 'map'],
        [],
        h(ActiveDownloads, { filetype: 'map', showEmpty: true })
      ),
      'No active downloads'
    )
  })

  test('the unfiltered download list keeps its empty line, which Easy Setup shows', ({
    assert,
  }) => {
    const ActiveDownloads = m.ActiveDownloads.default
    const html = withDownloads(['download-jobs'], [], h(ActiveDownloads, { withHeader: true }))
    assert.include(html, 'Active Downloads')
    assert.include(html, 'No active downloads')
    // The content updates section opts out.
    assert.equal(
      withDownloads(
        ['download-jobs'],
        [],
        h(ActiveDownloads, { withHeader: true, showEmpty: false })
      ),
      ''
    )
  })

  test('model downloads render nothing while none run, unless asked', ({ assert }) => {
    const modals = {
      openModal() {},
      closeModal() {},
      closeAllModals() {},
      _getCurrentModals: () => ({}),
    }
    const inModals = (props: Record<string, unknown>) =>
      render(
        h(
          m.ModalContext.ModalContext.Provider,
          { value: modals },
          h(m.ActiveModelDownloads.default, props)
        )
      )
    assert.equal(inModals({ withHeader: true }), '')
    assert.include(inModals({ withHeader: true, showEmpty: true }), 'No active model downloads')
  })

  test('a download card is flat and draws its state with role tokens', ({ assert }) => {
    const html = withDownloads(['download-jobs'], [download], h(m.ActiveDownloads.default, {}))
    assert.notMatch(
      html,
      /hover:shadow|shadow-sm|bg-opacity|text-opacity|animate-pulse|drop-shadow/
    )
    assert.include(html, 'border-line')
    assert.include(html, 'bg-success-solid')
    const failed = withDownloads(
      ['download-jobs'],
      [{ ...download, status: 'failed', failedReason: 'HTTP 404' }],
      h(m.ActiveDownloads.default, {})
    )
    assert.include(failed, 'border-danger-border')
    assert.notMatch(failed, /\b(?:text|bg|border)-red-\d/)
    assert.include(failed, 'Download failed: HTTP 404')
  })

  test('Send has a name and keeps focus while a reply runs, without a second send', async ({
    assert,
  }) => {
    const notifications = {
      notifications: [],
      addNotification() {},
      removeNotification() {},
      removeAllNotifications() {},
    }
    const chat = (isLoading: boolean) =>
      render(
        h(
          m.NotificationContext.NotificationContext.Provider,
          { value: notifications },
          h(m.ChatInterface.default, {
            messages: [],
            onSendMessage() {},
            visionCapability: 'unsupported',
            isLoading,
          })
        )
      )
    const sendButton = (html: string) =>
      /<button type="submit"[^>]*>/.exec(html)?.[0] ?? assert.fail('no submit button')

    const busy = chat(true)
    const send = sendButton(busy)
    assert.include(send, 'aria-label="Send message"')
    // A disabled button would drop keyboard focus to <body>; handleSubmit refuses the send.
    assert.notMatch(send, /\sdisabled[=\s>]/)
    assert.include(send, 'aria-disabled="true"')
    assert.include(send, 'aria-busy="true"')
    const textarea = openingTag(busy, 'textarea')
    assert.notMatch(textarea, /\sdisabled[=\s>]/)
    assert.match(textarea, /\sreadOnly=""|\sreadonly=""/)

    // Idle with an empty box: still announced as unavailable, but not busy.
    const idle = sendButton(chat(false))
    assert.include(idle, 'aria-disabled="true"')
    assert.notInclude(idle, 'aria-busy')
    assert.include(chat(false), 'directly in Nomad')
    assert.notInclude(chat(false), 'Command Center')

    // The button stays enabled for focus, so the handler is what refuses a second send.
    // Server rendering cannot fire events, so this reads the handler itself: the form and
    // the Enter key both submit through it, and it sends only when no reply is running.
    const source = await read('inertia/components/chat/ChatInterface.tsx')
    const handler = /const handleSubmit = \(e: React\.FormEvent\) => \{\n([\s\S]*?)\n {2}\}\n/.exec(
      source
    )?.[1]
    if (!handler) return assert.fail('no handleSubmit in ChatInterface')
    const guard = /^ {4}if \((.*)\) \{\n {6}onSendMessage\(/m.exec(handler)?.[1]
    if (!guard) return assert.fail('onSendMessage is not behind a guard in handleSubmit')
    assert.match(guard, /&& !isLoading$/)
    assert.include(source, '<form onSubmit={handleSubmit}')
    assert.match(source, /e\.key === 'Enter'[^}]*handleSubmit\(e\)/)
  })

  test('InfoTooltip: the bubble is as wide as its text, up to 20rem and the window', ({
    assert,
  }) => {
    for (const align of ['center', 'left', 'right']) {
      const html = render(h(m.InfoTooltip.default, { text: 'Higher is better.', align }))
      const bubble = classOf(/<div id="[^"]+" role="tooltip"[^>]*>/.exec(html)![0])
      assert.match(bubble, /^relative\b/)
      assert.include(bubble.split(' '), 'w-max', align)
      assert.include(bubble.split(' '), 'max-w-[min(20rem,calc(100vw_-_1rem))]', align)
      // A fixed or bare max width shrank the centered bubble to its longest word.
      assert.notMatch(bubble, /\bw-64\b|\bmax-w-xs\b/, align)
    }
  })

  test('shiftIntoView keeps a bubble 8px inside the window', ({ assert }) => {
    const { shiftIntoView } = m.tooltipPosition
    assert.equal(shiftIntoView(100, 300, 390), 0)
    assert.equal(shiftIntoView(8, 382, 390), 0)
    // Off the left edge: moved right.
    assert.equal(shiftIntoView(-140, 180, 390), 148)
    // Off the right edge: moved left.
    assert.equal(shiftIntoView(200, 520, 390), -138)
    // Wider than the window: the start of the text stays on screen.
    assert.equal(shiftIntoView(-50, 500, 390), 58)
    assert.equal(shiftIntoView(20, 500, 390), -12)
  })

  test('the sand link tile has its own token instead of the page canvas color', async ({
    assert,
  }) => {
    const sand = m.linkTileColors.LINK_TILE_COLORS.find((o: { id: string }) => o.id === 'sand')
    assert.equal(sand.swatch, 'bg-tile-sand')
    assert.match(sand.border, /^border-tile-sand\b/)
    assert.match(sand.bg, /^bg-tile-sand\b/)
    const tokens = await read('inertia/css/tokens.css')
    assert.match(tokens, /--color-tile-sand:/)
  })

  test('map popup and marker panel controls show keyboard focus', async ({ assert }) => {
    for (const file of [
      'inertia/components/maps/ViewMapMarkerPopup.tsx',
      'inertia/components/maps/MapMarkerFormPopup.tsx',
      'inertia/components/maps/MarkerPanel.tsx',
      'inertia/components/maps/IconSelectorPopover.tsx',
    ]) {
      const source = await read(file)
      const buttons = buttonTags(source)
      assert.isAbove(buttons.length, 0, file)
      for (const tag of buttons) assert.include(tag, 'focus-visible:focus-ring', `${file}: ${tag}`)
      // An inline outline or outline-none would hide the ring.
      assert.notMatch(source, /\boutline-none\b|\boutline:\s/, file)
    }
  })

  test('dialogs ask StyledModal for a width and leave alignment to it', async ({ assert }) => {
    const sizes: Record<string, string> = {
      'inertia/components/ServiceLogsModal.tsx': 'xl',
      'inertia/components/CountryPickerModal.tsx': 'lg',
      'inertia/components/DownloadURLModal.tsx': 'md',
      'inertia/components/CustomAppModal.tsx': 'lg',
    }
    for (const [file, size] of Object.entries(sizes)) {
      const source = await read(file)
      assert.include(source, `size="${size}"`, file)
      assert.notMatch(source, /^\s+large\b/m, file)
    }
    for (const file of [
      'inertia/components/DebugInfoModal.tsx',
      'inertia/components/ServiceLogsModal.tsx',
      'inertia/components/DownloadURLModal.tsx',
      'inertia/components/chat/CollectionsManager.tsx',
    ]) {
      assert.notInclude(await read(file), 'text-left', file)
    }
    // Header icons take StyledModal's 24px rather than their own size.
    for (const file of [
      'inertia/components/DebugInfoModal.tsx',
      'inertia/components/UpdateServiceModal.tsx',
    ]) {
      assert.notMatch(
        await read(file),
        /icon=\{\s*<Icon\w+ className="[^"]*\b(?:size-\d+|[hw]-12)\b/,
        file
      )
    }
    // The country picker's Download button waits for an estimate and shows its own progress.
    const picker = await read('inertia/components/CountryPickerModal.tsx')
    assert.include(picker, 'confirmLoading={downloading}')
    assert.include(picker, 'confirmDisabled={loading || !preflight}')
    // A change of countries or zoom drops the previous estimate before the 1.5 s debounce, so
    // Start Download cannot send the old selection's size with the new one.
    assert.match(
      picker,
      /setPreflight\(null\)\s+setErrorMessage\(null\)\s+const abort = new AbortController\(\)/
    )
  })

  test('the ingest policy radios stay focusable while a change saves', async ({ assert }) => {
    // A natively disabled radio drops focus, and keyboard users lose their place in the group.
    const radios = buttonTags(await read('inertia/components/chat/KnowledgeBaseModal.tsx')).filter(
      (tag) => tag.includes('role="radio"')
    )
    assert.isAbove(radios.length, 0)
    for (const tag of radios) {
      assert.include(tag, 'aria-disabled=', tag)
      assert.notMatch(tag, /\sdisabled=/, tag)
    }
  })

  test('a switch that is saving keeps keyboard focus instead of turning disabled', ({ assert }) => {
    const switchTag = (props: Record<string, unknown>) =>
      openingTag(
        render(
          h(m.Switch.default, { checked: false, onChange() {}, ariaLabel: 'Active', ...props })
        ),
        'button'
      )
    // A natively disabled button drops keyboard focus to <body> the moment the save starts.
    const busy = switchTag({ busy: true })
    assert.include(busy, 'role="switch"')
    assert.include(busy, 'aria-disabled="true"')
    assert.include(busy, 'aria-busy="true"')
    assert.notMatch(busy, /\sdisabled[=\s>]/)
    assert.include(classOf(busy).split(' '), 'cursor-wait')
    // A switch that is unavailable is still disabled.
    const unavailable = switchTag({ disabled: true })
    assert.match(unavailable, /\sdisabled=""/)
    assert.notInclude(unavailable, 'aria-busy')
    assert.notMatch(switchTag({}), /\sdisabled[=\s>]|aria-disabled|aria-busy/)
  })

  test('components hand a save in progress to Switch as busy, not as disabled', async ({
    assert,
  }) => {
    const dir = new URL('inertia/components/', appRoot)
    const entries = await readdir(dir, { recursive: true })
    let busy = 0
    for (const file of entries.filter((name) => name.endsWith('.tsx'))) {
      const source = await readFile(new URL(file, dir), 'utf8')
      for (const tag of source.match(/<Switch\b(?:=>|[^>])*>/g) ?? []) {
        const disabled = /\sdisabled=\{([^}]*)\}/.exec(tag)?.[1] ?? ''
        assert.notMatch(disabled, /isPending|isSaving/, `${file}: ${tag}`)
        if (/\sbusy=\{/.test(tag)) busy++
      }
    }
    // The three automatic update switches, and the file and collection switches of the KB.
    assert.equal(busy, 5)
  })

  test('the collection field stays focusable while its change saves', ({ assert }) => {
    const field = openingTag(
      render(
        h(m.CollectionCombobox.default, {
          value: 'medical',
          onChange() {},
          options: ['medical'],
          disabled: true,
        })
      ),
      'input'
    )
    assert.match(field, /\sreadOnly=""|\sreadonly=""/)
    assert.notMatch(field, /\sdisabled[=\s>]/)
    assert.includeMembers(classOf(field).split(' '), [
      'read-only:bg-disabled-bg',
      'read-only:text-disabled-ink',
    ])
    assert.notMatch(classOf(field), /\bdisabled:/)
  })

  test('switches in the chat views have names', async ({ assert }) => {
    for (const file of [
      'inertia/components/chat/index.tsx',
      'inertia/components/chat/KnowledgeBaseModal.tsx',
    ]) {
      const source = await read(file)
      const switches = source.match(/<Switch\b(?:=>|[^>])*>/g) ?? []
      assert.isAbove(switches.length, 0, file)
      for (const tag of switches) assert.match(tag, /\b(?:ariaLabel|label)=/, `${file}: ${tag}`)
    }
  })

  test('the selected link color shows keyboard focus outside its selection ring', async ({
    assert,
  }) => {
    const source = await read('inertia/components/LinkTileModal.tsx')
    const swatch = /className=\{`(h-7 w-7 [^`]*)`\}/.exec(source)?.[1] ?? assert.fail('no swatch')
    // The selection ring is ring-2 at ring-offset-2, so it covers 2 to 4px out, where the
    // focus ring's own 2px offset would draw it in nearly the same dark color.
    assert.include(swatch, 'ring-offset-2')
    assert.include(swatch, 'focus-visible:focus-ring')
    assert.include(swatch, 'focus-visible:outline-offset-4')
    // The dialog body clips 4px past its content, and the scaled first swatch's focus ring
    // reaches 8px, so the row is inset; gap-3 keeps a focus ring off the next selection ring.
    const row =
      /<div className="([^"]*)">\s*\{LINK_TILE_COLORS\.map/.exec(source)?.[1] ??
      assert.fail('no row')
    assert.include(row.split(' '), 'gap-3')
    assert.match(row, /\bpl-/)
  })

  test('the hidden color input in the pin form is not a stop in the tab order', async ({
    assert,
  }) => {
    const source = await read('inertia/components/maps/MapMarkerFormPopup.tsx')
    const hidden = (source.match(/<input\b(?:=>|[^>])*>/g) ?? []).filter((tag) =>
      /\bsr-only\b/.test(tag)
    )
    assert.lengthOf(hidden, 1)
    assert.include(hidden[0], 'tabIndex={-1}')
    assert.include(hidden[0], 'aria-hidden="true"')
    // The visible "Choose custom marker color" button carries the name.
    assert.notInclude(hidden[0], 'aria-label')
  })

  test('the saved locations panel fits inside the map area', async ({ assert }) => {
    const source = await read('inertia/components/maps/MarkerPanel.tsx')
    // A toolbar, and sometimes an alert, sit above the map now, so window-based sizes overflow.
    assert.notMatch(source, /100vh|top-\[72px\]/)
    const panel =
      /<div\s+(?:ref=\{\w+\}\s+)?className="(absolute [^"]*)"/.exec(source)?.[1] ??
      assert.fail('no panel')
    assert.includeMembers(panel.split(' '), ['flex', 'flex-col', 'max-h-[calc(100%-1.25rem)]'])
    const list = /<div className="([^"]*overflow-y-auto[^"]*)"/.exec(source)?.[1] ?? ''
    assert.include(list.split(' '), 'min-h-0')
    assert.notMatch(list, /\bmax-h-/)
  })

  test('selected country chips keep their focus ring inside their scroll box', async ({
    assert,
  }) => {
    const source = await read('inertia/components/CountryPickerModal.tsx')
    const before = source.slice(0, source.indexOf('{selectedCountries.map('))
    const box = [...before.matchAll(/<div className="([^"]*)">/g)].pop()?.[1] ?? ''
    // 4px of padding holds a 2px ring at a 2px offset; the negative margin takes it back.
    assert.includeMembers(box.split(' '), ['overflow-y-auto', 'p-1', '-m-1'])
  })

  test('nothing that draws the focus ring fades it in', async ({ assert }) => {
    const dir = new URL('inertia/components/', appRoot)
    const entries = await readdir(dir, { recursive: true })
    const files = entries.filter((name) => name.endsWith('.tsx'))
    assert.isAbove(files.length, 10)
    for (const file of files) {
      const source = await readFile(new URL(file, dir), 'utf8')
      source.split('\n').forEach((line, index) => {
        // transition-colors and transition-all include outline-color, so the ring would fade in
        // from currentColor; transition-[color,background-color] and the like do not.
        if (line.includes('focus-ring')) {
          assert.notMatch(line, /\btransition-(?:colors|all)\b/, `${file}:${index + 1}`)
        }
      })
    }
  })

  test('the score reveal uses the Partial badge and card tokens of the benchmark page', ({
    assert,
  }) => {
    const result = {
      benchmark_type: 'system',
      nomad_score: 61.4,
      cpu_score: 0.72,
      memory_score: 0.55,
      disk_read_score: 0.81,
      disk_write_score: 0.34,
      ai_tokens_per_second: null,
    }
    const reveal = (props: Record<string, unknown>) =>
      render(h(m.ScoreReveal.default, { result, onDone() {}, ...props }))
    const partial = reveal({})
    const badge =
      /<span class="([^"]*)">Partial<\/span>/.exec(partial)?.[1] ?? assert.fail('no badge')
    assert.notMatch(badge, /\buppercase\b|\btracking-/)
    assert.includeMembers(badge.split(' '), [
      'font-medium',
      'border-line',
      'bg-surface-2',
      'text-ink-2',
    ])
    assert.match(
      partial,
      /^<div class="space-y-6"><div class="bg-surface rounded-lg border border-line /
    )
    const full = reveal({ result: { ...result, benchmark_type: 'full', nomad_score: 55 } })
    assert.include(full, 'text-warning-fg')
    for (const html of [partial, full]) {
      assert.notMatch(html, /desert-white|desert-stone-light|\b(?:text|bg)-(?:green|yellow|red)-\d/)
    }
  })

  test('sidebar runs of one group that are not neighbours keep their own heading and key', ({
    assert,
  }) => {
    const items = [
      { name: 'System', href: '/settings/system', current: false, group: 'Device' },
      { name: 'Maps', href: '/settings/maps', current: false, group: 'Content' },
      { name: 'Update', href: '/settings/update', current: false, group: 'Device' },
    ]
    const html = render(h(m.StyledSidebar.default, { title: 'Settings', items }))
    const headings = [...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map((found) => found[1])
    assert.deepEqual(headings, ['Device', 'Content', 'Device'])
    // Static rendering ignores keys; React's client reconciler reuses the wrong run on a clash.
    const nav = m.StyledSidebar.default({ title: 'Settings', items })
    const keys = nav.props.children[1].map((run: React.ReactElement) => run.key)
    assert.equal(new Set(keys).size, 3, JSON.stringify(keys))
  })
})

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** The opening tag of the form field in `source` whose attributes contain `marker`. */
function fieldTag(source: string, marker: string): string {
  const tags = source.match(/<(?:input|select|textarea)\b(?:=>|[^>])*>/g) ?? []
  return tags.find((tag) => tag.includes(marker)) ?? `no field with ${marker}`
}

test.group('Components: field edges, focus and motion in the chat, map and dialogs', () => {
  test('no component asks for a smooth scroll past the reduced-motion setting', async ({
    assert,
  }) => {
    const dir = new URL('inertia/components/', appRoot)
    const entries = await readdir(dir, { recursive: true })
    const files = entries.filter((name) => /\.tsx?$/.test(name))
    for (const file of files) {
      const source = await readFile(new URL(file, dir), 'utf8')
      assert.notMatch(source, /behavior:\s*['"]smooth['"]/, file)
    }
    const chat = await read('inertia/components/chat/ChatInterface.tsx')
    assert.include(chat, 'scrollIntoView({ behavior: scrollBehavior() })')
  })

  test('text fields and selects keep a 3:1 edge and show focus in the token', async ({
    assert,
  }) => {
    const fields: Array<[string, string]> = [
      ['inertia/components/maps/MarkerPanel.tsx', 'aria-label="Search pins"'],
      ['inertia/components/maps/MarkerPanel.tsx', 'aria-label="Sort pins by"'],
      ['inertia/components/CountryPickerModal.tsx', 'type="text"'],
      ['inertia/components/chat/index.tsx', 'id="collection-select"'],
      ['inertia/components/chat/index.tsx', 'id="model-select"'],
      ['inertia/components/chat/ChatInterface.tsx', '<textarea'],
      ['inertia/components/chat/KnowledgeBaseModal.tsx', '<select'],
      ['inertia/components/chat/CollectionCombobox.tsx', 'type="text"'],
    ]
    for (const [file, marker] of fields) {
      const tag = fieldTag(await read(file), marker)
      assert.include(tag, 'border-line-strong', `${file} ${marker}`)
      assert.include(tag, 'focus:outline-focus-ring', `${file} ${marker}`)
    }
    const popup = await read('inertia/components/maps/MapMarkerFormPopup.tsx')
    const inputClass = /const inputClass =\s*'([^']*)'/.exec(popup)?.[1] ?? ''
    // In light mode; app.css sets the dark popup's text and placeholder colours.
    assert.includeMembers(inputClass.split(' '), ['border-line-strong', 'placeholder:text-ink-3'])
    // app.css edges the dark pin form's fields in the accent fill and greys their placeholder
    // to 3.9:1; tokens.css overrides both.
    const tokens = await read('inertia/css/tokens.css')
    assert.match(
      tokens,
      /:root\[data-theme="dark"\] \.maplibregl-popup-content :is\(input, textarea\) \{\s*border-color: var\(--color-line-strong\);/
    )
    assert.match(
      tokens,
      /:root\[data-theme="dark"\] \.maplibregl-popup-content :is\(input, textarea\)::placeholder \{\s*color: var\(--color-ink-3\);/
    )
  })

  test('small grey text reads at 4.5:1', async ({ assert }) => {
    const popup = await read('inertia/components/maps/MapMarkerFormPopup.tsx')
    assert.include(popup, '<div className="mt-1 text-[11px] text-ink-3">')
    const column = await read('inertia/components/drug-reference/InteractionColumn.tsx')
    // desert-stone-light is the line-strong edge colour, too faint for text.
    assert.notInclude(column, 'text-desert-stone-light')
    assert.include(column, 'text-ink-3 hover:text-ink')
    const picker = await read('inertia/components/CountryPickerModal.tsx')
    assert.include(picker, "isSelected ? 'text-ink-2' : 'text-text-muted'")
  })

  test('the Markdown editor has a name, a focus ring and a readable dark gutter', async ({
    assert,
  }) => {
    const editor = await read('inertia/components/MarkdownEditor.tsx')
    assert.include(editor, "ariaLabel = 'Markdown editor'")
    assert.include(editor, "EditorView.contentAttributes.of({ 'aria-label': ariaLabel })")
    assert.include(editor, "'&.cm-focused': { outline: '2px solid var(--color-focus-ring)'")
    const gutter = /'\.cm-gutters': \{ color: '(#[0-9a-f]{6})' \}/.exec(editor)?.[1]
    assert.isString(gutter)
    // One Dark's editor background and its active-line background.
    for (const background of ['#282c34', '#2c313a']) {
      assert.isAtLeast(contrast(gutter!, background), 4.5, background)
    }
    const modal = await read('inertia/components/chat/NomadMdModal.tsx')
    assert.include(modal, 'ariaLabel="Nomad.md instructions"')
  })

  test('long text boxes take keyboard focus so the keyboard can scroll them', async ({
    assert,
  }) => {
    for (const file of [
      'inertia/components/ServiceLogsModal.tsx',
      'inertia/components/chat/KnowledgeBaseModal.tsx',
    ]) {
      const pre = /<pre\b[^>]*>/.exec(await read(file))?.[0] ?? `no <pre> in ${file}`
      assert.include(pre, 'tabIndex={0}', file)
      assert.include(pre, 'role="region"', file)
      assert.include(pre, 'aria-label={', file)
      assert.include(pre, 'focus-visible:focus-ring', file)
    }
  })

  test('the focus ring shows on accent headers and in the uploaders', async ({ assert }) => {
    const tier = await read('inertia/components/TierSelectionModal.tsx')
    // The tier picker now sits in StyledModal, which owns its header. Should an accent
    // header come back, the ring on it has to switch to the on-accent colour.
    if (tier.includes('bg-desert-green')) {
      assert.include(tier, 'bg-desert-green px-6 py-4 [--color-focus-ring:var(--color-on-accent)]')
    } else {
      assert.include(tier, '<StyledModal')
    }
    assert.notInclude(tier, 'outline-white')
    for (const tag of buttonTags(tier)) assert.include(tag, 'focus-visible:focus-ring', tag)
    const kb = await read('inertia/components/chat/KnowledgeBaseModal.tsx')
    for (const tag of buttonTags(kb)) assert.include(tag, 'focus-visible:focus-ring', tag)

    const css = await read('inertia/components/file-uploader/index.css')
    assert.match(
      css,
      /\.uppy-Dashboard-browse:focus-visible \{\s*outline: 2px solid var\(--color-focus-ring\);/
    )
    // Both Uppy dashboards load the override and follow the app theme, so the ring sits on a
    // panel of the same theme.
    for (const file of [
      'inertia/components/file-uploader/index.tsx',
      'inertia/components/ZimUploader/index.tsx',
    ]) {
      const source = await read(file)
      assert.match(source, /import '(?:\.|\.\.\/file-uploader)\/index\.css'/, file)
      assert.include(source, 'theme={theme}', file)
    }
  })

  test('components follow the header theme toggle through the shared provider', async ({
    assert,
  }) => {
    // A useTheme() of a component's own keeps its own state and misses the header toggle.
    const dir = new URL('inertia/components/', appRoot)
    const entries = await readdir(dir, { recursive: true })
    for (const file of entries.filter((name) => /\.tsx?$/.test(name))) {
      const source = await readFile(new URL(file, dir), 'utf8')
      assert.notMatch(source, /from '~\/hooks\/useTheme'/, file)
    }
    for (const file of [
      'inertia/components/MarkdownEditor.tsx',
      'inertia/components/file-uploader/index.tsx',
      'inertia/components/ZimUploader/index.tsx',
    ]) {
      assert.include(await read(file), 'const { theme } = useThemeContext()', file)
    }
  })

  test('the pin form draws its selection ring in ink, clear of the focus ring', async ({
    assert,
  }) => {
    const source = await read('inertia/components/maps/MapMarkerFormPopup.tsx')
    // The swatch's own colour vanished on the dark popup for green, and matched the light focus
    // ring; ink reads on both popups.
    const rings = [...source.matchAll(/boxShadow:[^']*?'0 0 0 2px ([^']*)'/g)].map(
      (found) => found[1]
    )
    assert.deepEqual(rings, ['var(--color-ink)', 'var(--color-ink)', 'var(--color-ink)'])
    assert.notMatch(source, /0 0 0 2px \$\{|0 0 0 2px #/)
    const swatches = buttonTags(source).filter((tag) => tag.includes('rounded-full p-0.5'))
    assert.lengthOf(swatches, 3)
    // The selection ring covers 0 to 2px out, so the focus ring moves to 4 to 6px out.
    for (const tag of swatches) assert.include(tag, 'focus-visible:outline-offset-4', tag)
    // 6px apart, so a focus ring stops at the next button; gap-2 overflowed the 240px popup.
    const row = /<div className="(mt-1\.5 flex [^"]*)">/.exec(source)?.[1] ?? assert.fail('no row')
    assert.include(row.split(' '), 'gap-1.5')
  })

  test('a new chat counts as busy until its session exists', async ({ assert }) => {
    // Send stayed ready while the first message waited for its session, so a second message
    // started a second session without the first one in its history.
    const source = await read('inertia/components/chat/index.tsx')
    assert.match(
      source,
      /setIsStartingSession\(true\)\s+try \{\s+newSession = await api\.createChatSession\(/
    )
    assert.match(
      source,
      /\} catch \{\s+newSession = undefined\s+\}\s+setIsStartingSession\(false\)/
    )
    assert.include(
      source,
      'isLoading={isStreamingResponse || chatMutation.isPending || isStartingSession}'
    )
  })

  test('the chat header wraps its controls on phones instead of squeezing them', async ({
    assert,
  }) => {
    const source = await read('inertia/components/chat/index.tsx')
    const start = source.indexOf('{/* 75px tall on one row')
    const header = source.slice(start, source.indexOf('aria-label="Close chat"', start))
    assert.isAbove(start, 0)
    assert.include(header, 'flex flex-1 flex-wrap items-center justify-between')
    assert.include(header, '<div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-w-0">')
    // min-w-0 and a max width let the model select shrink to 18px at 390px.
    const model = fieldTag(source, 'id="model-select"')
    assert.include(model.split(/\s+|"/), 'min-w-28')
    assert.notMatch(model, /\bmin-w-0\b|\bmax-w-44\b/)
    const close = buttonTags(source).find((tag) => tag.includes('aria-label="Close chat"')) ?? ''
    assert.include(close, 'shrink-0')
  })
})
