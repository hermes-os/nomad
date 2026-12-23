import { test } from '@japa/runner'
import { access, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import { createServer, type Plugin, type ViteDevServer } from 'vite'

/**
 * The maps page and its controls. Vite's SSR loader compiles the TSX and react-dom/server
 * renders it, as in components_ui.spec.ts. The map itself needs a browser, so the page is
 * rendered with a stand-in for it; the parts that only render inside a live map are checked
 * in their source.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')

const STUBS: Record<string, string> = {
  '@inertiajs/react': [
    'export const Head = () => null',
    "export const Link = 'a'",
    'export const router = { visit() {} }',
    "export const usePage = () => ({ url: '/maps', props: {} })",
  ].join('\n'),
  '~/layouts/MapsLayout': 'export default function MapsLayout(props) { return props.children }',
  '~/components/maps/MapComponent': [
    "import { createElement } from 'react'",
    "export default function MapComponent() { return createElement('div', { 'data-map': 'yes' }) }",
  ].join('\n'),
}

/** The stub an import names, by its exact name or, once the `~/` alias resolved it, its path. */
const stubFor = (id: string) =>
  Object.keys(STUBS).find(
    (name) =>
      id === name || (name.startsWith('~/') && id.replace(/\.tsx?$/, '').endsWith(name.slice(1)))
  )

const stubs: Plugin = {
  name: 'mapsui-stubs',
  enforce: 'pre',
  resolveId: (id) => {
    const name = stubFor(id)
    return name ? `\0stub:${name}` : undefined
  },
  load: (id) => (id.startsWith('\0stub:') ? STUBS[id.slice('\0stub:'.length)] : undefined),
}

const MODULES = {
  MapsPage: '/inertia/pages/maps.tsx',
  ScaleUnitSelector: '/inertia/components/maps/ScaleUnitSelector.tsx',
}

const m = {} as Record<keyof typeof MODULES, any>
let vite: ViteDevServer

const h = React.createElement
const render = (element: React.ReactElement) => ReactDOMServer.renderToStaticMarkup(element)

const mapsProps = (baseAssetsExist: boolean) => ({
  maps: { baseAssetsExist, worldBasemapExists: baseAssetsExist, regionFiles: [] },
})

/** Every opening <button> tag in TSX source; `=>` lets arrow functions sit in the tag. */
const buttonTags = (source: string) => source.match(/<button\b(?:=>|[^>])*>/g) ?? []

const MAP_FILES = [
  'inertia/components/maps/MapMarkerFormPopup.tsx',
  'inertia/components/maps/MarkerPanel.tsx',
  'inertia/components/maps/ViewMapMarkerPopup.tsx',
  'inertia/components/maps/IconSelectorPopover.tsx',
  'inertia/components/maps/ScaleUnitSelector.tsx',
]

test.group('Maps UI: page, controls and colours', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-mapsui-vite'),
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

  test('the maps page has a main heading', ({ assert }) => {
    const html = render(h(m.MapsPage.default, mapsProps(true)))
    assert.include(html, '<h1 class="sr-only">Maps</h1>')
  })

  test('without the base assets the page shows the alert and no map', ({ assert }) => {
    // The map's style request fails without them, which logged an error and left an empty
    // canvas under the alert.
    const missing = render(h(m.MapsPage.default, mapsProps(false)))
    assert.include(missing, 'The base map assets have not been installed.')
    assert.notInclude(missing, 'data-map')

    const present = render(h(m.MapsPage.default, mapsProps(true)))
    assert.include(present, 'data-map="yes"')
    assert.notInclude(present, 'The base map assets have not been installed.')
  })

  test('without the base assets the toolbar offers no coordinate controls', ({ assert }) => {
    // They act on the map, which is not there; Manage Map Regions stays.
    const controls = [
      'Coordinates (latitude, longitude)',
      'Fly to coordinates',
      'Add marker at coordinates',
      'Show coordinates under the pointer',
    ]
    const missing = render(h(m.MapsPage.default, mapsProps(false)))
    for (const name of controls) assert.notInclude(missing, `aria-label="${name}"`)
    assert.include(missing, 'Manage Map Regions')

    const present = render(h(m.MapsPage.default, mapsProps(true)))
    for (const name of controls) assert.include(present, `aria-label="${name}"`)
  })

  test('Manage Map Regions is one button, not a button inside a link', ({ assert }) => {
    // A link around a button was two Tab stops for one action, and the link had only the
    // browser's thin outline for a focus ring.
    const html = render(h(m.MapsPage.default, mapsProps(true)))
    assert.notMatch(html, /<a\b(?:(?!<\/a>)[\s\S])*Manage Map Regions/)
    const button = /<button\b[^>]*>(?:(?!<\/button>)[\s\S])*Manage Map Regions/.exec(html)?.[0]
    assert.match(button ?? '', /focus-visible:focus-ring/)
  })

  test('the scale unit control uses the theme roles and says which unit is on', ({ assert }) => {
    const html = render(h(m.ScaleUnitSelector.default, { scaleUnit: 'imperial', onChange() {} }))
    assert.notMatch(html, /style=|#[0-9a-fA-F]{3,6}\b|\bwhite\b/)
    assert.include(html, 'role="group" aria-label="Scale units"')
    const buttons = html.match(/<button\b[^>]*>[^<]*<\/button>/g) ?? []
    assert.lengthOf(buttons, 3)
    const imperial = buttons.find((b) => b.includes('>Imperial<')) ?? assert.fail('no Imperial')
    assert.include(imperial, 'aria-pressed="true"')
    assert.include(imperial, 'bg-accent text-on-accent')
    for (const button of buttons.filter((b) => b !== imperial)) {
      assert.include(button, 'aria-pressed="false"')
      assert.include(button, 'bg-surface text-ink-2')
    }
    for (const button of buttons) assert.include(button, 'focus-visible:focus-ring')
    // overflow-hidden on the group clipped the focus ring.
    assert.notInclude(html, 'overflow-hidden')
  })

  test('map buttons use the accent role, not fixed hex fills', async ({ assert }) => {
    for (const file of MAP_FILES) {
      const source = await read(file)
      assert.notMatch(source, /#424420|#525530/, file)
      assert.notMatch(source, /\b(?:text|bg|border)-(?:white|gray-\d+|blue-\d+)\b/, file)
    }
    for (const file of [
      'inertia/components/maps/MapMarkerFormPopup.tsx',
      'inertia/components/maps/ViewMapMarkerPopup.tsx',
      'inertia/components/maps/IconSelectorPopover.tsx',
    ]) {
      const filled = buttonTags(await read(file)).filter((tag) => /\bpx-2(?:\.5)?\b/.test(tag))
      assert.isAbove(filled.length, 0, file)
      for (const tag of filled) {
        assert.include(tag, 'bg-accent', `${file}: ${tag}`)
        assert.include(tag, 'text-on-accent', `${file}: ${tag}`)
        assert.include(tag, 'hover:bg-accent-hover', `${file}: ${tag}`)
      }
    }
    const panel = await read('inertia/components/maps/MarkerPanel.tsx')
    assert.include(
      panel,
      'className="w-full rounded bg-accent px-2 py-1 text-xs text-on-accent transition-[color,background-color] hover:bg-accent-hover focus-visible:focus-ring"'
    )
  })

  test('the pin panel puts keyboard focus somewhere when it removes the focused control', async ({
    assert,
  }) => {
    // Opening and closing the panel, Cancel, and a finished delete each removed the control that
    // had focus, which fell to <body>; arming a delete left focus in the pin's popup.
    const source = await read('inertia/components/maps/MarkerPanel.tsx')
    const flat = source.replace(/\s+/g, ' ')
    assert.include(
      flat,
      'const openPanel = () => { moveFocus(() => searchRef.current) setOpen(true) }'
    )
    assert.include(
      flat,
      'const closePanel = () => { moveFocus(() => pinsButtonRef.current) setOpen(false) }'
    )
    assert.equal(
      flat.match(/setOpen\((?:true|false)\)/g)?.length,
      2,
      'only openPanel and closePanel'
    )
    assert.include(flat, "moveFocus(() => rowControl(id, 'delete')) setPendingDeleteId(null)")
    assert.include(flat, 'onClick={() => cancelDelete(marker.id)}')
    assert.include(
      flat,
      "moveFocus(() => rowControl(marker.id, 'cancel')) setPendingDeleteId(marker.id)"
    )
    // Focus moves once the delete has settled: to the search field when the row is gone.
    assert.match(
      flat,
      /await onDelete\(marker\.id\)[\s\S]*?rowControl\(marker\.id, 'delete'\) \?\? searchRef\.current/
    )
    assert.include(flat, 'onDelete: (id: number) => Promise<void> | void')
    // The toggle and the title bar say whether the panel is open.
    assert.match(
      flat,
      /ref=\{pinsButtonRef\} type="button" onClick=\{openPanel\} aria-expanded=\{false\}/
    )
    assert.match(flat, /role="button" tabIndex=\{0\} aria-expanded=\{true\} onClick=\{closePanel\}/)
  })

  test('the delete-pin button shows on a touch screen, and the open panel fits a phone', async ({
    assert,
  }) => {
    const source = await read('inertia/components/maps/MarkerPanel.tsx')
    const trash = buttonTags(source).find((tag) => tag.includes('aria-label="Delete pin"'))
    assert.isString(trash)
    // Hover alone revealed it, and a phone has no hover.
    assert.include(trash!, 'opacity-0')
    assert.include(trash!, 'pointer-coarse:opacity-100')

    const panel =
      /<div\s+(?:ref=\{\w+\}\s+)?className="(absolute [^"]*)"/.exec(source)?.[1] ??
      assert.fail('no panel')
    const classes = panel.split(' ')
    assert.notInclude(classes, 'w-72')
    // 18rem where it fits; on a narrow phone it stops short of the zoom buttons on the right.
    assert.include(classes, 'w-[min(18rem,calc(100%-6rem))]')
  })

  test('MapLibre controls and pins show the app focus ring', async ({ assert }) => {
    const component = await read('inertia/components/maps/MapComponent.tsx')
    const libraryCss = component.indexOf("import 'maplibre-gl/dist/maplibre-gl.css'")
    const ownCss = component.indexOf("import './map_controls.css'")
    assert.isAbove(libraryCss, -1)
    assert.isAbove(ownCss, libraryCss)

    const css = await read('inertia/components/maps/map_controls.css')
    const rule = (selector: RegExp) =>
      new RegExp(`${selector.source}[^{]*\\{([^}]*)\\}`).exec(css)?.[1] ?? assert.fail('no rule')
    const controls = rule(/\.maplibregl-map \.maplibregl-ctrl button:focus:focus-visible/)
    assert.include(controls, 'outline: 2px solid var(--color-focus-ring);')
    assert.include(controls, 'outline-offset: 2px;')
    // MapLibre's own focus mark is a blue box-shadow.
    assert.include(controls, 'box-shadow: none;')
    // A mouse click on the attribution button leaves no glow either; MapLibre resets it only
    // for its grouped buttons.
    const attribution = rule(/\.maplibregl-ctrl-attrib-button:focus:not\(:focus-visible\)/)
    assert.include(attribution, 'box-shadow: none;')
    const pins = rule(/\.maplibregl-marker\[role='button'\]:focus-visible/)
    assert.include(pins, 'outline: 2px solid var(--color-focus-ring);')
  })

  test('the unused map region files hook is gone', async ({ assert }) => {
    await assert.rejects(() => access(new URL('inertia/hooks/useMapRegionFiles.ts', appRoot)))
  })

  test('a pin stays selected when its delete is refused', async ({ assert }) => {
    // useMapMarkers.deleteMarker keeps a pin the server did not delete and answers false; the
    // map must then keep its selection, or the pin's popup closes as if it were gone.
    const source = await read('inertia/components/maps/MapComponent.tsx')
    const start = source.indexOf('const handleDeleteMarker')
    assert.isAbove(start, -1, 'handleDeleteMarker exists')
    const body = source.slice(start, source.indexOf('\n  )\n', start))
    const guard = body.search(/if \(!\(await deleteMarker\(id\)\)\) return/)
    assert.isAbove(guard, -1, 'the delete result is awaited and checked')
    for (const clear of ['setSelectedMarkerId(', 'setEditingMarkerId(']) {
      assert.isAbove(body.indexOf(clear), guard, `${clear} runs only after a delete succeeded`)
    }
  })
})
