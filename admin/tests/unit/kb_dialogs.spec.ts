import { test } from '@japa/runner'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import { createServer, type Plugin, type ViteDevServer } from 'vite'

/**
 * The chat's Knowledge Base and Nomad.md windows, and the collection picker, rendered for real
 * as in components_ui.spec.ts. Headless UI renders a dialog into a portal, which static
 * rendering skips, so its Dialog parts are replaced by elements that show where each sits and
 * hand the test the dialog's onClose. The uploader (Uppy) and the Markdown editor (CodeMirror)
 * are replaced too; the editor stand-in hands the test its props, so a test can type into it.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')

type Spec = {
  dialogs: Array<{ onClose: (value: boolean) => void }>
  editors: Array<{ initialValue: string; onChange: (value: string) => void }>
}
const shared = globalThis as typeof globalThis & { __kbDialogsSpec: Spec }
shared.__kbDialogsSpec = { dialogs: [], editors: [] }

const STUBS: Record<string, string> = {
  '@headlessui/react': [
    "import { createElement as h } from 'react'",
    'const children = (props) => (typeof props.children === "function" ? props.children({}) : props.children)',
    'export function Dialog(props) {',
    '  globalThis.__kbDialogsSpec.dialogs.push(props)',
    "  return h('div', { 'data-dialog': '', role: 'dialog', 'aria-modal': 'true' }, children(props))",
    '}',
    "export const DialogPanel = (props) => h('div', { 'data-panel': '', className: props.className }, children(props))",
    "export const DialogTitle = (props) => h(props.as ?? 'h2', { 'data-title': '' }, children(props))",
    'export const DialogBackdrop = () => null',
    'export const Portal = (props) => children(props)',
  ].join('\n'),
  '/inertia/components/file-uploader/index.tsx':
    "import { forwardRef } from 'react'\nexport default forwardRef(function FileUploader() { return null })",
  '/inertia/components/MarkdownEditor.tsx': [
    'export default function MarkdownEditor(props) {',
    '  globalThis.__kbDialogsSpec.editors.push(props)',
    '  return null',
    '}',
  ].join('\n'),
}

// Local files are matched after resolution; the package by name, kept out of Vite's externals.
const stubs: Plugin = {
  name: 'kb-dialogs-stubs',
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

const MODULES = {
  CollectionCombobox: '/inertia/components/chat/CollectionCombobox.tsx',
  KnowledgeBase: '/inertia/components/chat/KnowledgeBaseModal.tsx',
  ModalContext: '/inertia/context/ModalContext.ts',
  NomadMd: '/inertia/components/chat/NomadMdModal.tsx',
  NotificationContext: '/inertia/context/NotificationContext.ts',
}
const m = {} as Record<keyof typeof MODULES, any>
let vite: ViteDevServer
const h = React.createElement

/**
 * Static markup of `component` with the app's contexts, and the dialogs and editors it rendered.
 * `queries` are answers already in the query cache, as once a request has come back.
 */
function mount(
  component: React.FC<any>,
  props: Record<string, unknown>,
  queries: Array<[unknown[], unknown]> = []
) {
  const client = new QueryClient()
  for (const [key, data] of queries) client.setQueryData(key, data)
  shared.__kbDialogsSpec.dialogs = []
  shared.__kbDialogsSpec.editors = []
  const notifications = {
    notifications: [],
    addNotification() {},
    removeNotification() {},
    removeAllNotifications() {},
  }
  const modals = {
    openModal() {},
    closeModal() {},
    closeAllModals() {},
    _getCurrentModals: () => ({}),
  }
  try {
    const html = ReactDOMServer.renderToStaticMarkup(
      h(
        m.NotificationContext.NotificationContext.Provider,
        { value: notifications },
        h(
          m.ModalContext.ModalContext.Provider,
          { value: modals },
          h(QueryClientProvider, { client }, h(component, props))
        )
      )
    )
    return {
      html,
      dialogs: shared.__kbDialogsSpec.dialogs,
      editors: shared.__kbDialogsSpec.editors,
    }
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

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test.group('Knowledge Base: dialogs, the collection picker and colours', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-kb-dialogs-vite'),
      logLevel: 'error',
      appType: 'custom',
      plugins: [stubs],
      resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
      esbuild: { jsx: 'automatic' },
      ssr: { noExternal: ['@headlessui/react'] },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    for (const [name, path] of Object.entries(MODULES)) {
      m[name as keyof typeof MODULES] = await vite.ssrLoadModule(path)
    }
    return () => vite.close()
  })

  test('the Knowledge Base and Nomad.md windows are modal dialogs that close through onClose', ({
    assert,
  }) => {
    for (const [name, component, title] of [
      ['Knowledge Base', m.KnowledgeBase.default, 'Knowledge Base'],
      ['Nomad.md', m.NomadMd.default, 'Nomad.md'],
    ] as const) {
      let closed = 0
      const { html, dialogs } = mount(component, { onClose: () => closed++ })
      // The dialog is the outermost element, so nothing of the window sits outside it.
      assert.match(html, /^<div data-dialog="" role="dialog" aria-modal="true">/, name)
      assert.lengthOf(dialogs, 1, name)
      assert.include(html, `<h2 data-title="">${title}</h2>`, name)
      // The close button is inside the panel, beside the title.
      const panel = html.slice(html.indexOf('<div data-panel'))
      assert.include(panel, 'aria-label="Close"', name)
      // Escape and a click outside reach the caller's onClose.
      dialogs[0].onClose(false)
      assert.equal(closed, 1, name)
    }
  })

  test('Escape keeps the Nomad.md window open while it has unsaved edits', ({ assert }) => {
    let closed = 0
    const { dialogs, editors } = mount(m.NomadMd.default, { onClose: () => closed++ }, [
      [['nomad-md'], { content: '# Mine\n' }],
    ])
    assert.lengthOf(editors, 1)
    assert.equal(editors[0].initialValue, '# Mine\n')
    const escape = () => dialogs.at(-1)!.onClose(false)
    // With nothing edited, Escape closes it.
    escape()
    assert.equal(closed, 1)
    // After an edit it does not, so the edit is not thrown away.
    editors[0].onChange('# Mine\nEDITED\n')
    escape()
    assert.equal(closed, 1)
    // Typed back to what it held, there is nothing to lose again.
    editors[0].onChange('# Mine\n')
    escape()
    assert.equal(closed, 2)
  })

  test('an empty Nomad.md opens on the template', ({ assert }) => {
    const { editors } = mount(m.NomadMd.default, { onClose() {} }, [
      [['nomad-md'], { content: '  \n' }],
    ])
    assert.lengthOf(editors, 1)
    assert.match(editors[0].initialValue, /^# Nomad\.md\n/)
  })

  test('the upload row wraps on a phone', ({ assert }) => {
    const { html } = mount(m.KnowledgeBase.default, { onClose() {} })
    const label = html.indexOf('Collection:')
    assert.isAbove(label, 0)
    const row = html.slice(html.lastIndexOf('<div', label), label)
    assert.include(row, 'flex-wrap', row)
    const field = /class="relative ([^"]*)"/.exec(html.slice(label))?.[1] ?? ''
    // The field never grows past a narrow row.
    assert.include(field.split(' '), 'max-w-full')
  })

  test('the collection field is an ARIA combobox', ({ assert }) => {
    const field = openingTag(
      ReactDOMServer.renderToStaticMarkup(
        h(m.CollectionCombobox.default, {
          value: 'medical',
          onChange() {},
          options: ['medical'],
          ariaLabel: 'Collection: notes.md',
        })
      ),
      'input'
    )
    assert.include(field, 'role="combobox"')
    assert.include(field, 'aria-autocomplete="list"')
    assert.include(field, 'aria-expanded="false"')
    assert.match(field, /aria-controls="[^"]+"/)
    assert.include(field, 'aria-label="Collection: notes.md"')
    assert.notInclude(field, 'aria-activedescendant')
  })

  test('a list that opens above its field sits on the field, whatever its height', ({ assert }) => {
    // Placed by its top as if it were always 224px tall, a two-row list floated about 150px
    // above its field, over the buttons there.
    const { listPosition } = m.CollectionCombobox
    const field = { left: 20, top: 677, bottom: 709, width: 160 }
    const above = listPosition(field, 844)
    assert.deepEqual(above, { left: 20, bottom: 844 - 677 + 4, width: 160, maxHeight: 224 })
    assert.notProperty(above, 'top')
    // Near the top, a flipped list is no taller than the room above its field.
    assert.equal(listPosition({ left: 0, top: 200, bottom: 232, width: 100 }, 300).maxHeight, 192)
    // With room below, it opens below, by its top edge.
    assert.deepEqual(listPosition({ left: 0, top: 100, bottom: 132, width: 100 }, 844), {
      left: 0,
      top: 136,
      width: 100,
      maxHeight: 224,
    })
  })

  test('the collection list offers Uncategorized, the matches and a new name', ({ assert }) => {
    const { collectionOptions } = m.CollectionCombobox
    const options = ['medical', 'first aid', 'Recipes']
    const labels = (query: string, typed: boolean, uncategorized = true) =>
      collectionOptions(options, query, typed, uncategorized).map(
        (row: { label: string }) => row.label
      )
    // Opened on the current value, the list is not filtered down to it.
    assert.deepEqual(labels('medical', false), ['Uncategorized', 'medical', 'first aid', 'Recipes'])
    // Typing filters without case and offers the typed name, lowercased, when nothing matches it.
    assert.deepEqual(labels('ED', true), ['Uncategorized', 'medical', '+ Create "ed"'])
    assert.deepEqual(labels('recipes', true), ['Uncategorized', 'Recipes'])
    assert.deepEqual(labels(' Tools ', true, false), ['+ Create "tools"'])
    const create = collectionOptions(options, ' Tools ', true, false)[0]
    assert.deepEqual(create, { kind: 'create', value: 'tools', label: '+ Create "tools"' })
  })

  test('Enter with no row active commits what was typed', ({ assert }) => {
    const { typedValue } = m.CollectionCombobox
    const options = ['medical', 'Recipes']
    assert.equal(typedValue(options, 'RECIPES', true), 'Recipes')
    assert.equal(typedValue(options, ' Water ', true), 'water')
    assert.equal(typedValue(options, 'med', true), 'med')
    assert.equal(typedValue(options, '  ', true), '')
    assert.isNull(typedValue(options, '', false))
  })

  test('the arrow keys move through the rows and wrap at both ends', ({ assert }) => {
    const { moveActive } = m.CollectionCombobox
    assert.equal(moveActive(-1, 'ArrowDown', 3), 0)
    assert.equal(moveActive(0, 'ArrowDown', 3), 1)
    assert.equal(moveActive(2, 'ArrowDown', 3), 0)
    assert.equal(moveActive(-1, 'ArrowUp', 3), 2)
    assert.equal(moveActive(0, 'ArrowUp', 3), 2)
    assert.equal(moveActive(2, 'ArrowUp', 3), 1)
    assert.equal(moveActive(-1, 'ArrowDown', 0), -1)
  })

  test('the collection field decides what each key does', ({ assert }) => {
    const { keyAction } = m.CollectionCombobox
    const state = (over: Record<string, unknown> = {}) => ({
      isOpen: false,
      hasActiveRow: false,
      query: 'medical',
      value: 'medical',
      ...over,
    })
    // The arrow keys open a closed list and move through an open one.
    assert.equal(keyAction('ArrowDown', state()), 'open')
    assert.equal(keyAction('ArrowUp', state()), 'open')
    assert.equal(keyAction('ArrowDown', state({ isOpen: true })), 'move')
    // Enter commits the active row, or with none what was typed.
    assert.equal(keyAction('Enter', state({ isOpen: true, hasActiveRow: true })), 'commit-active')
    assert.equal(keyAction('Enter', state({ isOpen: true, query: 'water' })), 'commit-typed')
    // Escape closes an open list or undoes typing, and only then reaches the dialog.
    assert.equal(keyAction('Escape', state({ isOpen: true })), 'close')
    assert.equal(keyAction('Escape', state({ query: 'med' })), 'close')
    assert.equal(keyAction('Escape', state()), 'pass')
    assert.equal(keyAction('a', state({ isOpen: true })), 'pass')
    assert.equal(keyAction('Tab', state({ isOpen: true })), 'pass')
  })

  test('leaving the upload field keeps a typed name, and a table row puts its value back', async ({
    assert,
  }) => {
    const { blurValue } = m.CollectionCombobox
    const options = ['medical', 'Recipes']
    // The upload row commits what was typed, under Enter's rule.
    assert.equal(blurValue(options, ' Water ', true, true, true), 'water')
    assert.equal(blurValue(options, 'recipes', true, true, true), 'Recipes')
    assert.equal(blurValue(options, '', true, true, true), '')
    // Nothing typed, nothing to commit; and a table row's field always puts its value back.
    assert.isNull(blurValue(options, 'medical', false, true, true))
    assert.isNull(blurValue(options, 'water', true, true, false))
    assert.isNull(blurValue(options, '', true, false, true))
    // The upload row turns it on, the table rows do not.
    const kb = await read('inertia/components/chat/KnowledgeBaseModal.tsx')
    const fields = kb.split('<CollectionCombobox').slice(1)
    assert.lengthOf(fields, 2)
    const props = fields.map((field) => field.slice(0, field.indexOf('/>')))
    assert.include(props[0], 'value={uploadCollection}')
    assert.match(props[0], /\bcommitOnBlur\b/)
    assert.notMatch(props[1], /\bcommitOnBlur\b/)
  })

  test('the Knowledge Base windows use the role tokens, not raw palette colours', async ({
    assert,
  }) => {
    const palette =
      /\b(?:text|bg|border|ring|outline|from|to)-(?:red|green|amber|yellow|blue|gray|slate|zinc|white|black)(?:-\d{2,3})?\b(?!\/)/g
    for (const file of [
      'inertia/components/chat/KnowledgeBaseModal.tsx',
      'inertia/components/chat/KbPolicyPromptBanner.tsx',
      'inertia/components/chat/CollectionCombobox.tsx',
      'inertia/components/chat/CollectionsManager.tsx',
    ]) {
      const source = await read(file)
      assert.deepEqual(source.match(palette) ?? [], [], file)
      // The roles re-tone with the theme, so no dark: pair is needed.
      assert.notMatch(source, /\bdark:/, file)
      // Nor the upstream aliases that stand in for the ink roles.
      assert.notMatch(source, /\btext-desert-stone/, file)
    }
    const kb = await read('inertia/components/chat/KnowledgeBaseModal.tsx')
    for (const status of ['success', 'danger', 'warning']) {
      assert.include(kb, `text-${status}-fg bg-${status}-bg border-${status}-border`, status)
    }
  })

  test('the status pills read at 4.5:1 in both themes', async ({ assert }) => {
    const tokens = await read('inertia/css/tokens.css')
    const light = tokens.slice(0, tokens.indexOf('[data-theme="dark"] {'))
    const dark = tokens.slice(tokens.indexOf('[data-theme="dark"] {'))
    const value = (block: string, name: string) =>
      new RegExp(`--color-${name}: (#[0-9a-f]{6});`).exec(block)?.[1] ??
      assert.fail(`no --color-${name}`)
    for (const [theme, block] of [
      ['light', light],
      ['dark', dark],
    ]) {
      for (const status of ['success', 'danger', 'warning']) {
        const ratio = contrast(value(block, `${status}-fg`), value(block, `${status}-bg`))
        assert.isAtLeast(ratio, 4.5, `${theme} ${status}`)
      }
    }
  })

  test("the Markdown editor's dark comments and coral text read at 4.5:1", async ({ assert }) => {
    const editor = await read('inertia/components/MarkdownEditor.tsx')
    const colors =
      /const DARK_TEXT_COLORS = \{ comment: '(#[0-9a-f]{6})', coral: '(#[0-9a-f]{6})' \}/.exec(
        editor
      )
    assert.isNotNull(colors, 'no DARK_TEXT_COLORS')
    // One Dark's editor background and its active-line background.
    for (const color of [colors![1], colors![2]]) {
      for (const background of ['#282c34', '#2c313a']) {
        assert.isAtLeast(contrast(color, background), 4.5, `${color} on ${background}`)
      }
    }
    // Listed before One Dark, so its colours win.
    assert.match(
      editor,
      /const darkTheme = \[[^\]]*syntaxHighlighting\(darkHighlightOverrides\),\s*oneDark,\s*\]/
    )
    assert.match(
      editor,
      /tag: \[tags\.meta, tags\.comment, tags\.link\],\s*color: DARK_TEXT_COLORS\.comment/
    )
    assert.match(editor, /tags\.heading\],\s*color: DARK_TEXT_COLORS\.coral/)
  })
})
