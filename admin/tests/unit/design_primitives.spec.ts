import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import { createServer, type ViteDevServer } from 'vite'

/**
 * The shared design primitives, rendered for real. Vite's SSR loader compiles the TSX (JSX and
 * the `~/` alias included) and react-dom/server renders it, so these tests read the markup a
 * browser receives. Headless UI dialogs render into a portal, which static rendering skips, so
 * StyledModal is checked through the element tree it returns instead.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')

const MODULES = {
  Alert: '/inertia/components/Alert.tsx',
  CircularGauge: '/inertia/components/systeminfo/CircularGauge.tsx',
  DynamicIcon: '/inertia/components/DynamicIcon.tsx',
  InfoCard: '/inertia/components/systeminfo/InfoCard.tsx',
  InfoTooltip: '/inertia/components/InfoTooltip.tsx',
  Input: '/inertia/components/inputs/Input.tsx',
  Select: '/inertia/components/inputs/Select.tsx',
  StyledButton: '/inertia/components/StyledButton.tsx',
  StyledModal: '/inertia/components/StyledModal.tsx',
  StyledSectionHeader: '/inertia/components/StyledSectionHeader.tsx',
  StyledTable: '/inertia/components/StyledTable.tsx',
  Switch: '/inertia/components/inputs/Switch.tsx',
}

const c = {} as Record<keyof typeof MODULES, any>
let vite: ViteDevServer

function render(type: any, props: Record<string, unknown> = {}, ...children: React.ReactNode[]) {
  return ReactDOMServer.renderToStaticMarkup(React.createElement(type, props, ...children))
}

/** The first opening tag of `name` in the markup. */
function openingTag(html: string, name: string): string {
  const found = new RegExp(`<${name}\\b[^>]*>`).exec(html)
  if (!found) throw new Error(`no <${name}> in ${html}`)
  return found[0]
}

const classOf = (tag: string) => /class="([^"]*)"/.exec(tag)?.[1] ?? ''

/** Every element in a tree returned by a component function, without rendering it. */
function* elements(node: React.ReactNode): Generator<React.ReactElement<any>> {
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child)
  } else if (React.isValidElement(node)) {
    const element: React.ReactElement<any> = node
    yield element
    yield* elements(element.props.children)
  }
}

/** The dialog panel's max-width class, found by the element that carries one. */
function modalWidth(props: Record<string, unknown>): string | undefined {
  const tree = c.StyledModal({ open: true, title: 'T', children: 'x', ...props })
  for (const element of elements(tree)) {
    const width = /sm:max-w-\S+/.exec(String(element.props.className ?? ''))
    if (width) return width[0]
  }
}

test.group('Design primitives', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-design-primitives-vite'),
      logLevel: 'error',
      appType: 'custom',
      resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
      esbuild: { jsx: 'automatic' },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    for (const [name, path] of Object.entries(MODULES)) {
      const module = await vite.ssrLoadModule(path)
      c[name as keyof typeof MODULES] = module.default
    }
    return () => vite.close()
  })

  test('DynamicIcon renders the size it is given, 20px by default, hidden from AT', ({
    assert,
  }) => {
    const small = render(c.DynamicIcon, { icon: 'IconX', size: 14 })
    assert.include(small, 'width="14"')
    assert.include(small, 'height="14"')
    assert.notMatch(small, /\b[hw]-5\b/)

    const plain = render(c.DynamicIcon, { icon: 'IconX' })
    assert.include(plain, 'width="20"')
    assert.include(plain, 'aria-hidden="true"')
  })

  test('StyledButton icons follow the button size: 14, 16 and 20px', ({ assert }) => {
    for (const [size, px] of [
      ['sm', 14],
      ['md', 16],
      ['lg', 20],
    ] as const) {
      const svg = openingTag(render(c.StyledButton, { icon: 'IconRefresh', size }, 'Check'), 'svg')
      assert.include(svg, `width="${px}"`, size)
    }
  })

  test('a loading StyledButton stays focusable and keeps its name', ({ assert }) => {
    const html = render(c.StyledButton, { loading: true }, 'Save')
    const button = openingTag(html, 'button')
    assert.notMatch(button, /\sdisabled[=\s>]/)
    assert.include(button, 'aria-busy="true"')
    assert.include(button, 'aria-disabled="true"')
    assert.include(html, '<span class="sr-only">Save</span>')
    assert.include(openingTag(html, 'svg'), 'aria-hidden="true"')

    assert.match(
      openingTag(render(c.StyledButton, { disabled: true }, 'Save'), 'button'),
      /\sdisabled=""/
    )

    // Callers often pass the same pending flag to both; loading wins, so focus still stays.
    const both = openingTag(
      render(c.StyledButton, { loading: true, disabled: true }, 'Save'),
      'button'
    )
    assert.notMatch(both, /\sdisabled[=\s>]/)
    assert.include(both, 'aria-disabled="true"')
    assert.include(both, 'aria-busy="true"')
  })

  test('StyledButton: keyboard-only focus ring in the token, aliases share their look', ({
    assert,
  }) => {
    const primary = classOf(openingTag(render(c.StyledButton, {}, 'Go'), 'button'))
    assert.include(primary, 'focus-visible:focus-ring')
    assert.notInclude(primary, 'focus:ring')
    assert.notInclude(primary, 'desert-green-light')
    assert.notInclude(primary, 'hover:shadow')
    // transition-colors would fade the focus outline in from currentColor (white on primary).
    assert.notInclude(primary, 'transition-colors')
    assert.include(primary, 'transition-[color,background-color,border-color]')

    const look = (variant: string) =>
      classOf(openingTag(render(c.StyledButton, { variant }, 'Go'), 'button'))
    assert.equal(look('action'), look('primary'))
    assert.equal(look('success'), look('primary'))
    assert.equal(look('outline'), look('secondary'))
  })

  test('Alert uses the status tokens and no Tailwind 3 opacity classes', ({ assert }) => {
    for (const type of ['warning', 'error', 'success', 'info', 'info-inverted']) {
      for (const variant of ['standard', 'bordered', 'solid']) {
        const html = render(c.Alert, { type, variant, title: 'T', message: 'M', dismissible: true })
        assert.notMatch(html, /-opacity-\d/, `${type} ${variant}`)
      }
    }

    const warning = render(c.Alert, { type: 'warning', title: 'Port in use', message: 'Bound' })
    assert.include(classOf(openingTag(warning, 'div')), 'bg-warning-bg')
    // The title is a paragraph: an alert heads no section of the page.
    assert.include(classOf(openingTag(warning, 'p')), 'text-warning-fg')
  })

  test('Alert icons are 24px, the dismiss icon 16px, and the role follows the type', ({
    assert,
  }) => {
    const html = render(c.Alert, { type: 'warning', title: 'T', dismissible: true })
    const icons = [...html.matchAll(/<svg\b[^>]*>/g)].map(([svg]) => svg)
    assert.deepEqual(
      icons.map((svg) => /width="(\d+)"/.exec(svg)?.[1]),
      ['24', '16']
    )
    for (const svg of icons) assert.notMatch(classOf(svg), /\b(size-\d|[hw]-\d)/)

    assert.include(render(c.Alert, { type: 'error', title: 'T' }), 'role="alert"')
    assert.include(render(c.Alert, { type: 'info', title: 'T' }), 'role="status"')
  })

  test('StyledModal closes on Escape and backdrop through onCancel by default', ({ assert }) => {
    let cancelled = 0
    c.StyledModal({
      open: true,
      title: 'Delete?',
      onCancel: () => cancelled++,
      children: 'x',
    }).props.onClose()
    assert.equal(cancelled, 1)

    let closed = 0
    c.StyledModal({
      open: true,
      title: 'T',
      onClose: () => closed++,
      onCancel: () => cancelled++,
      children: 'x',
    }).props.onClose()
    assert.equal(closed, 1)
    assert.equal(cancelled, 1)

    for (const busy of ['confirmLoading', 'cancelLoading']) {
      c.StyledModal({
        open: true,
        title: 'T',
        onCancel: () => cancelled++,
        [busy]: true,
        children: 'x',
      }).props.onClose()
    }
    assert.equal(cancelled, 1, 'Escape waits while a confirm or cancel runs')
  })

  test('a busy StyledModal stops Escape before Headless UI blurs the focused button', ({
    assert,
  }) => {
    // Headless UI blurs document.activeElement and then calls onClose, so returning early from
    // onClose leaves focus on <body>. It skips a keydown whose default is already prevented.
    const prevented = (props: Record<string, unknown>, key = 'Escape') => {
      let result = false
      c.StyledModal({
        open: true,
        title: 'T',
        onCancel() {},
        children: 'x',
        ...props,
      }).props.onKeyDown({
        key,
        preventDefault: () => (result = true),
      })
      return result
    }
    assert.isTrue(prevented({ confirmLoading: true }))
    assert.isTrue(prevented({ cancelLoading: true }))
    assert.isFalse(prevented({}), 'an idle dialog closes on Escape')
    assert.isFalse(prevented({ confirmLoading: true }, 'Enter'))
  })

  test('StyledModal sizes: md by default, large is xl', ({ assert }) => {
    assert.equal(modalWidth({}), 'sm:max-w-[35rem]')
    assert.equal(modalWidth({ size: 'sm' }), 'sm:max-w-[25rem]')
    assert.equal(modalWidth({ size: 'lg' }), 'sm:max-w-[50rem]')
    assert.equal(modalWidth({ size: 'xl' }), 'sm:max-w-[68.75rem]')
    assert.equal(modalWidth({ large: true }), 'sm:max-w-[68.75rem]')
  })

  test('StyledModal leaves its title and content left-aligned', ({ assert }) => {
    const tree = c.StyledModal({ open: true, title: 'T', icon: 'i', onCancel() {}, children: 'x' })
    for (const element of elements(tree)) {
      assert.notInclude(String(element.props.className ?? ''), 'text-center')
    }
  })

  test('StyledModal draws its header icon at 24px whatever size the caller asked for', ({
    assert,
  }) => {
    const icon = React.createElement('svg', { className: 'h-12 w-12' })
    const tree = c.StyledModal({ open: true, title: 'T', icon, children: 'x' })
    const slot = [...elements(tree)].find((element) => element.props.children === icon)
    assert.include(String(slot?.props.className), '[&>svg]:size-6')
  })

  test('StyledSectionHeader: an ink heading without the bar, and an actions slot', ({ assert }) => {
    assert.match(
      render(c.StyledSectionHeader, { title: 'Storage' }),
      /^<h2 class="[^"]*\btext-ink\b[^"]*">Storage<\/h2>$/
    )

    const refresh = React.createElement('button', { type: 'button' }, 'Refresh')
    assert.match(
      render(c.StyledSectionHeader, { title: 'Curated', actions: refresh }),
      /^<div class="[^"]*"><h2 [^>]*>Curated<\/h2><div [^>]*><button type="button">Refresh<\/button><\/div><\/div>$/
    )
  })

  test('System and Benchmark use StyledSectionHeader, and System cards do not lift', async ({
    assert,
  }) => {
    for (const page of [
      'inertia/pages/settings/system.tsx',
      'inertia/pages/settings/benchmark.tsx',
    ]) {
      assert.notInclude(await read(page), 'w-1 h-6 bg-desert-green', page)
    }
    const system = await read('inertia/pages/settings/system.tsx')
    assert.notMatch(system, /hover:shadow/)
    assert.lengthOf(system.match(/scale="usage"/g) ?? [], 3, 'CPU, memory and swap read as usage')
    assert.include(system, 'MEMORY_BAR_FILL[usageLevel(', 'the memory bar follows the gauge')
  })

  test('InfoTooltip text describes its trigger and stays in the DOM while hidden', ({ assert }) => {
    const html = render(c.InfoTooltip, { text: 'Higher is better.' })
    const describedBy = /aria-describedby="([^"]+)"/.exec(openingTag(html, 'button'))?.[1]
    assert.exists(describedBy)
    const tooltip = new RegExp(`<div id="([^"]+)" role="tooltip"[^>]*>Higher is better\\.`).exec(
      html
    )
    assert.equal(tooltip?.[1], describedBy)
    assert.match(html, /<div hidden=""/)
    // Padding, not margin, between icon and bubble, so the pointer can cross the gap; the bubble
    // positions its own arrow.
    const bubbleBox = classOf(/<div hidden=""[^>]*>/.exec(html)![0])
    assert.include(bubbleBox, 'pb-2')
    assert.notMatch(bubbleBox, /\bm[tb]-2\b/)
    assert.match(classOf(/<div id="[^"]+" role="tooltip"[^>]*>/.exec(html)![0]), /^relative\b/)
    assert.include(
      render(c.InfoTooltip, { text: 't', label: 'About scores' }),
      'aria-label="About scores"'
    )
    // Without a label, the start of the text tells several triggers apart.
    assert.include(html, 'aria-label="More information: Higher is better"')
    assert.include(
      render(c.InfoTooltip, {
        text: 'How fast the AI generates text when it answers you. Higher is better.',
      }),
      'aria-label="More information: How fast the AI generates text when it"'
    )
  })

  test('Input passes required through and names a field without a visible label', ({ assert }) => {
    const required = render(c.Input, { name: 'image', label: 'Docker Image', required: true })
    const input = openingTag(required, 'input')
    assert.match(input, /\srequired=""/)
    assert.include(input, 'aria-required="true"')
    assert.include(required, '<span aria-hidden="true">*</span>')

    const unlabeled = render(c.Input, {
      name: 'email',
      label: '',
      placeholder: 'Your email address',
    })
    assert.notInclude(unlabeled, '<label')
    assert.include(openingTag(unlabeled, 'input'), 'aria-label="Your email address"')

    assert.include(
      openingTag(render(c.Input, { name: 'url', label: 'URL', error: true }), 'input'),
      'aria-invalid="true"'
    )
  })

  test('Input and Select: 3:1 borders, focus in the token, required announced', ({ assert }) => {
    const input = classOf(openingTag(render(c.Input, { name: 'n', label: 'Name' }), 'input'))
    const select = render(c.Select, {
      name: 'category',
      label: 'Category',
      value: 'a',
      onChange() {},
      options: [{ value: 'a', label: 'A' }],
      required: true,
    })
    for (const control of [input, classOf(openingTag(select, 'button'))]) {
      assert.include(control, 'border-line-strong')
      assert.include(control, 'focus:outline-focus-ring')
      assert.notInclude(control, 'outline-primary')
    }
    assert.include(select, '<span class="sr-only"> (required)</span>')
  })

  test('Switch: a 44px hit area, hollow off and filled on tracks, unique ids', ({ assert }) => {
    const props = { onChange() {}, label: 'Early access' }
    const off = render(c.Switch, { ...props, checked: false })
    const on = render(c.Switch, { ...props, checked: true })
    assert.include(classOf(openingTag(off, 'button')), 'p-2.5')
    assert.include(classOf(openingTag(off, 'button')), '-m-2.5')
    assert.include(off, 'border-line-strong bg-transparent')
    assert.include(on, 'border-accent-ink bg-accent-ink')
    assert.include(on, 'aria-checked="true"')

    const pair = render(
      'div',
      {},
      React.createElement(c.Switch, { checked: false, onChange() {} }),
      React.createElement(c.Switch, { checked: true, onChange() {} })
    )
    const ids = [...pair.matchAll(/<button id="([^"]+)"/g)].map(([, id]) => id)
    assert.lengthOf(ids, 2)
    assert.notEqual(ids[0], ids[1])
    assert.notInclude(ids, 'switch-undefined')

    const named = render(c.Switch, { checked: true, onChange() {}, ariaLabel: 'Use for answers' })
    assert.include(openingTag(named, 'button'), 'aria-label="Use for answers"')
  })

  test('CircularGauge: usage scale where high is bad, a visible track, no ticks or glow', ({
    assert,
  }) => {
    const rings = (props: Record<string, unknown>) =>
      [
        ...render(c.CircularGauge, { label: 'CPU', animated: false, ...props }).matchAll(
          /<circle[^>]*class="([^"]*)"/g
        ),
      ].map(([, cls]) => cls)
    const [track, high] = rings({ value: 95, scale: 'usage' })
    assert.equal(track, 'text-line-strong')
    assert.include(high, 'text-danger-fg')
    assert.include(rings({ value: 80, scale: 'usage' })[1], 'text-warning-fg')
    assert.include(rings({ value: 10, scale: 'usage' })[1], 'text-success-fg')
    // Benchmark scores, where high is good: three bands that look different in both themes.
    assert.include(rings({ value: 95 })[1], 'text-success-fg')
    assert.include(rings({ value: 60 })[1], 'text-success-fg')
    assert.include(rings({ value: 30 })[1], 'text-warning-fg')
    assert.include(rings({ value: 10 })[1], 'text-danger-fg')

    // The track is half the ring's width, so the ring stands out against it.
    const widths = [
      ...render(c.CircularGauge, { value: 50, label: 'CPU' }).matchAll(/stroke-width="(\d+)"/g),
    ].map(([, width]) => Number(width))
    assert.deepEqual(widths, [5, 10])

    const html = render(c.CircularGauge, { value: 50, label: 'CPU', subtext: '4 cores' })
    for (const costume of ['<line', 'drop-shadow', 'font-mono', 'opacity-']) {
      assert.notInclude(html, costume)
    }
  })

  test('InfoCard is a flat card: no hatch, corner block, caps or hover lift', ({ assert }) => {
    const html = render(c.InfoCard, { title: 'Processor', data: [{ label: 'Cores', value: 4 }] })
    for (const costume of [
      'repeating-linear-gradient',
      'rotate-45',
      'uppercase',
      'tracking-wide',
      'hover:shadow',
    ]) {
      assert.notInclude(html, costume)
    }
    assert.match(html, /<h3 class="[^"]*">Processor<\/h3>/)
  })

  test('StyledTable: the row expander is a 44px button with a visible focus ring', ({ assert }) => {
    const html = render(c.StyledTable, {
      data: [{ id: 1, name: 'a' }],
      columns: [{ accessor: 'name' }],
      expandable: { expandedRowRender: () => 'details' },
    })
    const button = openingTag(html, 'button')
    assert.include(button, 'type="button"')
    assert.include(button, 'aria-expanded="false"')
    assert.include(classOf(button), 'size-11')
    assert.include(classOf(button), 'focus-visible:focus-ring')
    assert.notInclude(classOf(button), 'outline-none')
  })

  test('icon-only buttons in the custom app and download views have names', async ({ assert }) => {
    // A <button> whose only child is a Tabler icon; `=>` lets arrow functions sit in the tag.
    const iconOnly = /<button\b((?:=>|[^>])*)>\s*<Icon\w+\b(?:=>|[^>])*\/>\s*<\/button>/g
    for (const file of [
      'inertia/components/CustomAppModal.tsx',
      'inertia/components/ActiveDownloads.tsx',
      'inertia/components/ActiveModelDownloads.tsx',
    ]) {
      const source = await read(file)
      const buttons = [...source.matchAll(iconOnly)]
      assert.isAbove(buttons.length, 0, file)
      for (const [, attributes] of buttons) assert.match(attributes, /aria-label=/, file)
    }
  })
})
