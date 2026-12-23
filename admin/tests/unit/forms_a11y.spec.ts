import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import { createServer, type Plugin, type ViteDevServer } from 'vite'

/**
 * The app forms (custom app, custom URL, link tile) and the creator pack card, rendered for real
 * as in design_primitives.spec.ts: Vite's SSR loader compiles the TSX and react-dom/server
 * renders it.
 *
 * Static rendering runs no effects and takes no input, so a form would only ever show its empty
 * first state. The `seededState` plugin rewrites each `const [name, setName] = useState(...)` in
 * these four components so a test can start a named state at a value of its choosing (an invalid
 * URL, a volume row, a blocked entry). StyledModal renders its children in place, because the
 * Headless UI dialog renders into a portal that static rendering skips, and the API client is
 * stubbed.
 */

const appRoot = new URL('../../', import.meta.url)

const MODULES = {
  CustomAppModal: '/inertia/components/CustomAppModal.tsx',
  AppUrlModal: '/inertia/components/AppUrlModal.tsx',
  LinkTileModal: '/inertia/components/LinkTileModal.tsx',
  CreatorPackCard: '/inertia/components/CreatorPackCard.tsx',
}

const STUBS: Record<string, string> = {
  modal: [
    "import { createElement } from 'react'",
    "export default ({ children }) => createElement('div', { 'data-modal': '' }, children)",
  ].join('\n'),
  api: [
    'const none = () => Promise.resolve(undefined)',
    'export default new Proxy({}, { get: () => none })',
  ].join('\n'),
}

const stubs: Plugin = {
  name: 'forms-stubs',
  enforce: 'pre',
  resolveId(id) {
    if (id === './StyledModal') return '\0forms-stub:modal'
    if (/(?:^~|\/inertia)\/lib\/api(?:\.ts)?$/.test(id)) return '\0forms-stub:api'
  },
  load: (id) =>
    id.startsWith('\0forms-stub:') ? STUBS[id.slice('\0forms-stub:'.length)] : undefined,
}

type Seeds = Record<string, unknown>
const g = globalThis as typeof globalThis & {
  __formsSeeds?: Seeds
  __formsState?: (name: string, useState: Function) => (init: unknown) => unknown
}
g.__formsState = (name, useState) => (init) => {
  const seeds = g.__formsSeeds ?? {}
  return useState(name in seeds ? seeds[name] : init)
}

const seededState: Plugin = {
  name: 'forms-seeded-state',
  enforce: 'post',
  transform(code, id) {
    if (!Object.values(MODULES).some((path) => id.endsWith(path))) return
    const pattern = /const \[(\w+), (\w+)\] = useState\(/g
    if (!pattern.test(code)) throw new Error(`no useState to seed in ${id}`)
    return code.replace(pattern, "const [$1, $2] = globalThis.__formsState('$1', useState)(")
  },
}

const c = {} as Record<keyof typeof MODULES, any>
const modules = {} as Record<keyof typeof MODULES, Record<string, any>>
let vite: ViteDevServer

function render(type: any, props: Record<string, unknown>, seeds: Seeds = {}) {
  g.__formsSeeds = seeds
  try {
    return ReactDOMServer.renderToStaticMarkup(React.createElement(type, props))
  } finally {
    g.__formsSeeds = undefined
  }
}

const noop = () => {}
const modalProps = { open: true, onClose: noop, showError: noop }

/** Opening tags of `name` in the markup. */
const tags = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) ?? []
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
const tagWithId = (html: string, id: string) =>
  new RegExp(`<\\w+\\b[^>]*\\sid="${id}"[^>]*>([^<]*)`).exec(html)

/** The name a screen reader gives an input: its aria-label, else the text of its <label for>. */
function inputName(html: string, input: string): string | undefined {
  const label = attr(input, 'aria-label')
  if (label) return label
  const id = attr(input, 'id')
  if (!id) return undefined
  return new RegExp(`<label\\b[^>]*\\sfor="${id}"[^>]*>(.*?)</label>`).exec(html)?.[1]
}

// Role-token contrast, read from tokens.css: the first value of a role is the light theme's,
// the one under [data-theme="dark"] the dark theme's (roles the dark block leaves out keep
// the light value).
let tokens = ''
let validators = ''
function tokenHex(role: string, theme: 'light' | 'dark'): string {
  const dark = tokens.indexOf('[data-theme="dark"] {')
  const find = (from: number, to: number) =>
    new RegExp(`--color-${role}:\\s*(#[0-9a-f]{6}|var\\(--color-([\\w-]+)\\))`).exec(
      tokens.slice(from, to)
    )
  const found = (theme === 'dark' && find(dark, tokens.indexOf('}', dark))) || find(0, dark)
  if (!found) throw new Error(`no --color-${role} in tokens.css`)
  return found[2] ? tokenHex(found[2], theme) : found[1]
}
function luminance(hex: string) {
  const [r, gr, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * gr + 0.0722 * b
}
function contrast(fg: string, bg: string, theme: 'light' | 'dark') {
  const [a, b] = [luminance(tokenHex(fg, theme)), luminance(tokenHex(bg, theme))]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

// Tailwind's own palette (red-500, lime-400, ...) and plain white or black: none of these follow
// the theme. Upstream's desert-* names are aliases of the roles, but new code uses the roles.
const RAW_PALETTE =
  /\b(?:text|bg|border|ring|accent|fill|stroke)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}|white|black|desert-[\w-]+)\b/

const pack = {
  id: 'pack-one',
  name: 'Field Repairs',
  status: 'available',
  size_mb: 512,
  video_count: 12,
  available_update_version: null,
}

test.group('Forms: labels, errors and tokens', (group) => {
  group.setup(async () => {
    tokens = await readFile(new URL('inertia/css/tokens.css', appRoot), 'utf8')
    validators = await readFile(new URL('app/validators/system.ts', appRoot), 'utf8')
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-forms-a11y-vite'),
      logLevel: 'error',
      appType: 'custom',
      plugins: [stubs, seededState],
      resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
      esbuild: { jsx: 'automatic' },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    for (const [name, path] of Object.entries(MODULES)) {
      const module = await vite.ssrLoadModule(path)
      c[name as keyof typeof MODULES] = module.default
      modules[name as keyof typeof MODULES] = module
    }
    return () => vite.close()
  })

  const customApp = (seeds: Seeds = {}) =>
    render(c.CustomAppModal, { ...modalProps, onCreated: noop }, seeds)

  test('the custom app form groups each section in a fieldset named by its legend', ({
    assert,
  }) => {
    const html = customApp()
    const legends = [...html.matchAll(/<fieldset\b[^>]*>\s*<legend\b[^>]*>([^<]*)<\/legend>/g)]
    assert.deepEqual(
      legends.map((found) => found[1]),
      ['Port mappings', 'Volume mounts', 'Environment variables', 'Resource limits (optional)']
    )
    // No caption left over as a <label> that labels nothing.
    for (const label of tags(html, 'label')) {
      assert.isDefined(attr(label, 'for'), `orphan caption: ${label}`)
    }
  })

  test('every custom app field has a name, and a row field says which row it is in', ({
    assert,
  }) => {
    const html = customApp({
      ports: [
        { container: '80', host: '8600' },
        { container: '443', host: '8610' },
      ],
      volumes: [
        { host_path: '/srv/a', container_path: '/data' },
        { host_path: '/srv/b', container_path: '/config' },
      ],
      envVars: [{ value: 'A=1' }, { value: 'B=2' }],
    })
    const names = tags(html, 'input').map((input) => inputName(html, input))
    for (const name of names) assert.isString(name)
    assert.lengthOf(new Set(names), names.length, `names repeat: ${names.join(' | ')}`)
    assert.includeMembers(names, [
      'Port mapping 1, container port',
      'Port mapping 2, host port',
      'Volume mount 1, host path',
      'Volume mount 2, container path',
      'Environment variable 2',
    ])
  })

  test('the resource limit fields have visible labels, not only placeholders', ({ assert }) => {
    const html = customApp()
    assert.match(html, /<label\b[^>]*\sfor="memoryMb"[^>]*>Memory \(MB\)/)
    assert.match(html, /<label\b[^>]*\sfor="cpus"[^>]*>CPUs/)
    const [cpus] = tags(html, 'input').filter((input) => attr(input, 'id') === 'cpus')
    assert.equal(attr(cpus, 'step'), 'any')
    const help = attr(cpus, 'aria-describedby')!
    assert.match(tagWithId(html, help)?.[1] ?? '', /Leave blank to use the defaults/)
  })

  test('the resource limit fields take the range the server accepts', ({ assert }) => {
    const html = customApp()
    const field = (id: string) => tags(html, 'input').find((input) => attr(input, 'id') === id)!
    const memory = /memory_mb: vine\.number\(\)\.min\(([\d.]+)\)/.exec(validators)
    const cpus = /cpus: vine\.number\(\)\.min\(([\d.]+)\)\.max\(([\d.]+)\)/.exec(validators)
    assert.isNotNull(memory, 'memory_mb rule in the validator')
    assert.isNotNull(cpus, 'cpus rule in the validator')
    assert.equal(attr(field('memoryMb'), 'min'), memory![1])
    assert.equal(attr(field('cpus'), 'min'), cpus![1])
    assert.equal(attr(field('cpus'), 'max'), cpus![2])
  })

  test("the live preflight checks a new app's name, and an edit sends none", ({ assert }) => {
    const { preflightRequest } = modules.CustomAppModal
    const blank = { container: '', host: '' }
    const form = { isEdit: false, friendlyName: '', image: '', ports: [blank], volumes: [] }
    assert.isNull(preflightRequest(form))
    // A name alone is worth checking: it can be taken, or left over as a container.
    assert.deepEqual(preflightRequest({ ...form, friendlyName: '  Paperless  ' }), {
      friendly_name: 'Paperless',
      image: undefined,
      ports: undefined,
      volumes: undefined,
      exclude_service: undefined,
    })
    const edit = preflightRequest({
      ...form,
      isEdit: true,
      excludeService: 'nomad_custom_paperless',
      friendlyName: 'Paperless',
      image: 'paperless:2',
      ports: [{ container: '8000', host: '8600' }],
    })
    assert.isUndefined(edit.friendly_name)
    assert.equal(edit.exclude_service, 'nomad_custom_paperless')
    assert.deepEqual(edit.ports, [8600])
    assert.isNull(preflightRequest({ ...form, isEdit: true, friendlyName: 'Paperless' }))
  })

  test('a Display Name over the create limit is not sent to the preflight, and cannot be typed', ({
    assert,
  }) => {
    // The preflight validator caps the name as the create does, so a longer one made every
    // check answer 422, shown only as a generic error after each pause in typing.
    const { preflightRequest, FRIENDLY_NAME_MAX_LENGTH } = modules.CustomAppModal
    assert.equal(FRIENDLY_NAME_MAX_LENGTH, 100)
    const form = {
      isEdit: false,
      friendlyName: 'a'.repeat(101),
      image: 'nginx',
      ports: [],
      volumes: [],
    }
    assert.isUndefined(preflightRequest(form).friendly_name)
    assert.equal(
      preflightRequest({ ...form, friendlyName: 'a'.repeat(100) }).friendly_name,
      'a'.repeat(100)
    )
    const field = tags(customApp({}), 'input').find(
      (input) => attr(input, 'name') === 'friendlyName'
    )
    assert.equal(attr(field ?? '', 'maxLength'), '100')
  })

  test('the install-anyway checkbox uses the accent role, 3:1 on the dialog in both themes', ({
    assert,
  }) => {
    const html = customApp({ portConflicts: [{ port: 8600, usedBy: 'nomad_kiwix' }] })
    const [checkbox] = tags(html, 'input').filter((input) => attr(input, 'type') === 'checkbox')
    const classes = attr(checkbox, 'class') ?? ''
    assert.notMatch(classes, RAW_PALETTE)
    const role = /\baccent-([\w-]+)/.exec(classes)?.[1] ?? assert.fail(`no accent: ${classes}`)
    for (const theme of ['light', 'dark'] as const) {
      assert.isAtLeast(contrast(role, 'surface-3', theme), 3, `${role} in ${theme}`)
    }
  })

  test('a long blocked entry breaks inside the dialog instead of overflowing it', ({ assert }) => {
    const name = `nomad_custom_${'a_very_long_application_name_'.repeat(3)}`
    const entry = `A container named ${name} is left over from an earlier app.`
    const html = customApp({ blocked: [entry] })
    const at = html.indexOf(name)
    assert.isAbove(at, -1)
    // The nearest wrapper that sets overflow-wrap must be the alert list's own.
    const before = html.slice(0, at)
    const list = before.lastIndexOf('<div class="space-y-2')
    assert.isAbove(list, -1)
    assert.include(tags(before.slice(list), 'div')[0], '[overflow-wrap:anywhere]')
  })

  const service = {
    service_name: 'nomad_jellyfin',
    friendly_name: 'Jellyfin',
    ui_location: 'http://192.168.1.10:8096',
    custom_url: null,
  }

  for (const [form, renderForm, field, error] of [
    [
      'AppUrlModal',
      (seeds: Seeds) => render(c.AppUrlModal, { ...modalProps, service, onSaved: noop }, seeds),
      'customUrl',
      'value',
    ],
    [
      'LinkTileModal',
      (seeds: Seeds) =>
        render(c.LinkTileModal, { ...modalProps, tile: null, onSaved: noop }, seeds),
      'linkUrl',
      'url',
    ],
  ] as const) {
    test(`${form}: an invalid URL marks the field and ties the danger-fg error to it`, ({
      assert,
    }) => {
      const fieldOf = (html: string) => tags(html, 'input').find((i) => attr(i, 'id') === field)!

      const invalid = renderForm({ [error]: 'http://[nas' })
      const input = fieldOf(invalid)
      assert.equal(attr(input, 'aria-invalid'), 'true')
      const describedBy = attr(input, 'aria-describedby') ?? assert.fail('no aria-describedby')
      const message = tagWithId(invalid, describedBy) ?? assert.fail(`no #${describedBy}`)
      assert.match(message[1], /Enter a valid/)
      assert.include(message[0], 'text-danger-fg')
      assert.notMatch(message[0], RAW_PALETTE)

      // Valid, the field is described by what replaced the error, and every id it names exists.
      const valid = renderForm({ [error]: 'https://nas.lan' })
      const ids = attr(fieldOf(valid), 'aria-describedby')?.split(' ') ?? []
      assert.isAbove(ids.length, 0)
      for (const id of ids) assert.isNotNull(tagWithId(valid, id), `#${id}`)
      assert.isUndefined(attr(fieldOf(valid), 'aria-invalid'))
    })
  }

  test('the creator pack card uses role tokens in every state', ({ assert }) => {
    const states = [
      render(c.CreatorPackCard, { pack, onClick: noop }),
      render(c.CreatorPackCard, { pack, selected: true, onClick: noop }),
      render(c.CreatorPackCard, { pack: { ...pack, status: 'downloading' } }),
      render(c.CreatorPackCard, { pack: { ...pack, status: 'installed' }, onUninstall: noop }),
      render(c.CreatorPackCard, {
        pack: { ...pack, status: 'installed', available_update_version: '2' },
        onClick: noop,
        onUninstall: noop,
      }),
      render(c.CreatorPackCard, { pack }, { bannerFailed: true }),
    ]
    for (const html of states) {
      for (const tag of html.match(/class="[^"]*"/g) ?? []) assert.notMatch(tag, RAW_PALETTE)
      assert.notInclude(html, 'transition-colors')
    }
    // The pairs the card draws, all at 4.5:1 (the highlight edge is accent-ink too, so over 3:1).
    for (const theme of ['light', 'dark'] as const) {
      assert.isAtLeast(contrast('accent-ink', 'surface', theme), 4.5, `status in ${theme}`)
      assert.isAtLeast(contrast('warning-fg', 'warning-bg', theme), 4.5, `update in ${theme}`)
      assert.isAtLeast(contrast('on-accent', 'accent', theme), 4.5, `header in ${theme}`)
      assert.isAtLeast(contrast('danger-fg', 'danger-bg', theme), 4.5, `uninstall in ${theme}`)
    }
    // Each pair above is the one the card draws.
    assert.include(states[0], 'text-ink-3')
    assert.include(states[1], 'border-accent-ink')
    assert.include(states[1], 'text-accent-ink')
    assert.include(states[3], 'hover:text-danger-fg hover:bg-danger-bg')
    assert.include(states[4], 'bg-warning-bg text-warning-fg')
    assert.include(states[5], 'bg-accent text-on-accent')
  })

  test('an installed creator pack keeps full contrast and each card action is a named button', ({
    assert,
  }) => {
    const installed = render(c.CreatorPackCard, {
      pack: { ...pack, status: 'installed' },
      onUninstall: noop,
    })
    assert.notMatch(installed, /\bopacity-\d+/)
    // Only the uninstall control: an installed pack has nothing to install.
    const buttons = tags(installed, 'button')
    assert.lengthOf(buttons, 1)
    assert.equal(attr(buttons[0]!, 'aria-label'), 'Uninstall Field Repairs')

    const text = (html: string) =>
      [...html.matchAll(/<button\b[^>]*>(.*?)<\/button>/g)].map((found) =>
        found[1].replace(/<[^>]+>/g, '').trim()
      )
    assert.deepEqual(text(render(c.CreatorPackCard, { pack, onClick: noop })), [
      'Install Field Repairs',
    ])
    // In the wizard the status is a toggle: one name, with aria-pressed for the state.
    for (const [selected, packState] of [
      [false, pack],
      [true, pack],
      [true, { ...pack, status: 'downloading' }],
    ] as const) {
      const [toggle] = tags(
        render(c.CreatorPackCard, { pack: packState, selected, onClick: noop }),
        'button'
      )
      assert.equal(attr(toggle!, 'aria-label'), 'Install Field Repairs')
      assert.equal(attr(toggle!, 'aria-pressed'), String(selected))
    }
    const wizardUpdate = render(c.CreatorPackCard, {
      pack: { ...pack, status: 'installed', available_update_version: '2' },
      selected: true,
      onClick: noop,
    })
    assert.equal(attr(tags(wizardUpdate, 'button')[0]!, 'aria-label'), 'Update Field Repairs')
    // Outside the wizard a downloading pack has nothing to install: no button says it does.
    const downloading = render(c.CreatorPackCard, {
      pack: { ...pack, status: 'downloading' },
      onClick: noop,
    })
    assert.lengthOf(tags(downloading, 'button'), 0)
    assert.include(downloading, 'Downloading')
    assert.deepEqual(
      text(
        render(c.CreatorPackCard, {
          pack: { ...pack, status: 'installed', available_update_version: '2' },
          onClick: noop,
        })
      ),
      ['Update available Field Repairs']
    )
  })
})
