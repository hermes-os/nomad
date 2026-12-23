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
 * Easy Setup, the tier and country pickers and the Content Manager and Explorer pages: their
 * keyboard and screen reader states, empty states and layout. Components are rendered for real
 * as in components_ui.spec.ts. Headless UI dialogs render into a portal, which static rendering
 * skips, so StyledModal is replaced by a stub that renders its title and children: a dialog
 * built on StyledModal renders, and a hand-made Headless UI dialog renders nothing.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')

const STUBS: Record<string, string> = {
  'react-adonis-transmit': 'export const useTransmit = () => ({ subscribe: () => () => {} })',
  '@inertiajs/react': [
    "export const usePage = () => ({ url: '/easy-setup', props: { aiAssistantName: 'Assistant' } })",
    "export const Link = 'a'",
  ].join('\n'),
  'styled-modal': [
    "import { createElement } from 'react'",
    'export default function StyledModal(props) {',
    "  return createElement('section', { 'data-modal': props.title, 'data-confirm': props.confirmText }, props.children)",
    '}',
  ].join('\n'),
}

const stubs: Plugin = {
  name: 'setup-a11y-stubs',
  enforce: 'pre',
  resolveId(id) {
    if (id === './StyledModal' || id === '~/components/StyledModal') return '\0stub:styled-modal'
    return id in STUBS ? `\0stub:${id}` : undefined
  },
  load: (id) => (id.startsWith('\0stub:') ? STUBS[id.slice('\0stub:'.length)] : undefined),
}

const MODULES = {
  CountryPickerModal: '/inertia/components/CountryPickerModal.tsx',
  InstallActivityFeed: '/inertia/components/InstallActivityFeed.tsx',
  KbGuardrailModal: '/inertia/components/KbGuardrailModal.tsx',
  StyledTable: '/inertia/components/StyledTable.tsx',
  TierSelectionModal: '/inertia/components/TierSelectionModal.tsx',
}

const m = {} as Record<keyof typeof MODULES, any>
let vite: ViteDevServer

const h = React.createElement

/** Renders `element` with the given queries already answered. */
function render(element: React.ReactElement, answers: Array<[unknown[], unknown]> = []) {
  const client = new QueryClient()
  for (const [key, value] of answers) client.setQueryData(key, value)
  try {
    return ReactDOMServer.renderToStaticMarkup(h(QueryClientProvider, { client }, element))
  } finally {
    client.clear()
  }
}

/** Every opening tag in the markup that carries `marker`. */
const tagsWith = (html: string, marker: string) =>
  (html.match(/<[a-z]+\b[^>]*>/g) ?? []).filter((tag) => tag.includes(marker))

/** Every opening tag of element `name` in the markup. */
const tagsOf = (html: string, name: string) =>
  html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) ?? []

const resource = (id: string, size_mb: number) => ({
  id,
  version: '1',
  title: `Book ${id}`,
  description: '',
  url: `https://example.com/${id}.zim`,
  size_mb,
})

const category = {
  name: 'Medicine',
  slug: 'medicine',
  icon: 'IconStethoscope',
  description: 'Medical references',
  language: 'en',
  installedTierSlug: undefined,
  tiers: [
    {
      name: 'Essential',
      slug: 'essential',
      description: 'The basics',
      resources: [resource('a', 100)],
    },
    {
      name: 'Standard',
      slug: 'standard',
      description: 'More books',
      includesTier: 'essential',
      resources: [resource('b', 200)],
    },
  ],
}

test.group('Setup: Easy Setup, pickers and content pages', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-setup-a11y-vite'),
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

  test('the tiers are one named radio group that reports the selected tier', async ({ assert }) => {
    const html = render(
      h(m.TierSelectionModal.default, {
        isOpen: true,
        onClose() {},
        category,
        selectedTierSlug: 'standard',
        onSelectTier() {},
      })
    )
    // Built on StyledModal, with the category as its title and Submit as its confirm button.
    assert.include(html, 'data-modal="Medicine"')
    assert.include(html, 'data-confirm="Submit"')
    const [radiogroup, ...more] = tagsWith(html, 'role="radiogroup"')
    assert.lengthOf(more, 0)
    assert.include(radiogroup, 'aria-label="Medicine tiers"')
    assert.lengthOf(tagsWith(html, 'role="radio"'), 2)

    // The modal copies the selection in an effect, which static rendering skips, so the
    // checked state is read from the group itself.
    const options = render(
      h(m.TierSelectionModal.TierOptions, { category, selectedSlug: 'standard', onChange() {} })
    )
    const radios = tagsWith(options, 'role="radio"')
    assert.lengthOf(radios, 2)
    assert.include(radios[0], 'aria-checked="false"')
    assert.include(radios[1], 'aria-checked="true"')
    for (const radio of radios) {
      assert.match(radio, /^<div\b/)
      assert.include(radio, 'focus-visible:focus-ring')
      assert.notMatch(radio, /\btransition-(?:colors|all)\b/)
    }
    // Each card sits in a Field whose Label and Descriptions name it; Headless UI links them in
    // an effect, after a static render, so the source is checked for them.
    const source = await read('inertia/components/TierSelectionModal.tsx')
    assert.match(source, /<Field key=\{tier\.slug\}>\s*<Radio\b/)
    assert.match(source, /<Label as="span"[^>]*>\s*\{tier\.name\}\s*<\/Label>/)
    assert.match(source, /<Description as="p"[^>]*>\s*\{tier\.description\}/)
    // The resource count is a Description too, so it reaches the radio's description in browsers
    // that flatten a radio's children.
    const counts =
      options.match(
        /<p\b[^>]*>[^<]*resources? included<\/p>|<p\b[^>]*>[^<]*additional resources?<span>/g
      ) ?? []
    assert.lengthOf(counts, 2)
    for (const count of counts) assert.match(count, /^<p\b[^>]*\bid="headlessui-description-/)
    // Only the selected tier is in the tab order; the arrow keys move between them.
    assert.include(radios[1], 'tabindex="0"')
    assert.include(radios[0], 'tabindex="-1"')
  })

  test('the indexing warning is a StyledModal with Cancel and Proceed', ({ assert }) => {
    const html = render(
      h(m.KbGuardrailModal.default, {
        isOpen: true,
        verdict: {
          trips: true,
          reasons: [{ kind: 'over_free_disk', estimateBytes: 5e9, freeBytes: 2e10 }],
        },
        onConfirm() {},
        onCancel() {},
      })
    )
    assert.include(html, 'data-modal="Confirm large AI indexing operation"')
    assert.include(html, 'data-confirm="Proceed anyway"')
    assert.include(html, 'remaining free disk space')
  })

  test('the country picker reports checked rows, pressed picks and a live count', ({ assert }) => {
    const html = render(h(m.CountryPickerModal.default, { onCancel() {} }), [
      [
        ['maps-countries'],
        [
          { code: 'FR', name: 'France', continent: 'Europe' },
          { code: 'DE', name: 'Germany', continent: 'Europe' },
        ],
      ],
      [['maps-country-groups'], [{ id: 'eu', name: 'Europe', countries: ['FR', 'DE'] }]],
    ])
    const rows = tagsWith(html, 'role="checkbox"')
    assert.lengthOf(rows, 2)
    for (const row of rows) {
      assert.include(row, 'aria-checked="false"')
      assert.include(row, 'focus-visible:outline-focus-ring')
      assert.notMatch(row, /\btransition-(?:colors|all)\b/)
    }
    const [pick] = tagsWith(html, 'aria-pressed=')
    assert.include(pick, 'aria-pressed="false"')
    // The count is a status region even before anything is selected, so the first change is
    // announced.
    assert.match(html, /<p role="status"[^>]*>No countries selected<\/p>/)
    const [slider] = tagsWith(html, 'type="range"')
    assert.include(slider, 'accent-accent-ink')
    assert.notInclude(slider, 'accent-desert')
  })

  test('a quick pick is pressed, part pressed or not pressed by how many of its countries are selected', ({
    assert,
  }) => {
    const { pickPressed } = m.CountryPickerModal
    const selected = new Set(['FR', 'DE'])
    assert.isFalse(pickPressed(['ES', 'IT'], selected))
    assert.equal(pickPressed(['FR', 'ES'], selected), 'mixed')
    assert.isTrue(pickPressed(['FR', 'DE'], selected))
    assert.isTrue(pickPressed(['DE'], selected))
    // A pick with no countries is not pressed, even though "every" country is selected.
    assert.isFalse(pickPressed([], selected))
    assert.isFalse(pickPressed(['FR'], new Set()))
  })

  test('an empty install activity feed renders nothing', ({ assert }) => {
    const Feed = m.InstallActivityFeed.default
    assert.equal(render(h(Feed, { activity: [] })), '')
    assert.equal(render(h(Feed, { activity: [], withHeader: true })), '')
    const busy = render(
      h(Feed, {
        activity: [
          { service_name: 'kiwix', type: 'completed', timestamp: 't1', message: 'Installed' },
        ],
      })
    )
    assert.include(busy, 'Installed')
    assert.notMatch(busy, /text-(?:indigo|red)-\d/)
  })

  test('StyledTable exposes the sort state and takes a node for its empty line', ({ assert }) => {
    const html = render(
      h(m.StyledTable.default, {
        data: [],
        columns: [
          { accessor: 'title', sort: 'ascending' },
          { accessor: 'summary' },
          { accessor: 'size', sort: 'none' },
        ],
        noDataText: h('a', { href: '/next' }, 'Go'),
      })
    )
    const headers = tagsOf(html, 'th')
    assert.include(headers[0], 'aria-sort="ascending"')
    assert.notInclude(headers[1], 'aria-sort')
    assert.include(headers[2], 'aria-sort="none"')
    assert.include(html, '<a href="/next">Go</a>')
  })

  test('the Content Manager reports its sort, sizes its sort buttons and says what to do next', async ({
    assert,
  }) => {
    const page = await read('inertia/pages/settings/zim/index.tsx')
    assert.include(page, "sort: sortState('name'),")
    assert.include(page, "sort: sortState('size'),")
    // `=>` lets the arrow function in onClick sit in the tag.
    const sortButton =
      /function renderSortHeader[\s\S]*?<button\b((?:=>|[^>])*)>/.exec(page)?.[1] ?? ''
    assert.include(sortButton, 'pointer-coarse:min-h-11')
    assert.include(sortButton, 'pointer-coarse:min-w-11')
    assert.include(sortButton, 'focus-visible:focus-ring')
    const empty = /noDataText=\{([\s\S]*?)\n\s{12}\}/.exec(page)?.[1] ?? ''
    assert.include(empty, 'href="/settings/zim/remote-explorer"')
    assert.include(empty, 'Content Explorer')
  })

  test('Content Explorer: the list shrinks to its rows and the section headers stack', async ({
    assert,
  }) => {
    const page = await read('inertia/pages/settings/zim/remote-explorer.tsx')
    assert.notMatch(page, /(?<!max-)\bh-\[600px\]/)
    assert.include(page, 'overflow-y-auto max-h-[600px]')
    const manage =
      /<StyledButton\b((?:(?!<\/StyledButton>)[\s\S])*)>\s*\{hasCustomLibraries \? 'Manage Custom Libraries'/.exec(
        page
      )?.[1] ?? ''
    assert.include(manage, 'variant="secondary"')
    for (const title of ['Curated Content', 'Browse the Kiwix Library']) {
      // StyledSectionHeader's actions slot puts the button under the title on phones.
      assert.match(
        page,
        new RegExp(`<StyledSectionHeader\\s+title="${title}"[^>]*?\\sactions=\\{`),
        title
      )
    }
    // The books the list leaves out are named once, above it.
    assert.include(page, 'Books already on this device or downloading are not listed here.')
  })

  test('Easy Setup: the checkbox uses the accent token and the policy group has a name', async ({
    assert,
  }) => {
    const page = await read('inertia/pages/easy-setup/index.tsx')
    assert.notMatch(page, /\baccent-desert-/)
    assert.include(page, 'accent-accent-ink')
    const policyGroup = /<div\b[^>]*role="group"[^>]*>/.exec(page)?.[0] ?? ''
    const label = /aria-labelledby="([^"]+)"/.exec(policyGroup)?.[1]
    assert.isString(label)
    assert.include(page, `id="${label}"`)
    // The policy buttons draw their ring outside, and nothing clips it.
    assert.notInclude(policyGroup, 'overflow-hidden')
  })

  test('the Easy Setup completion page has an h1 and a line in place of an empty feed', async ({
    assert,
  }) => {
    const page = await read('inertia/pages/easy-setup/complete.tsx')
    assert.match(page, /<h1 className="sr-only">[^<]+<\/h1>/)
    assert.match(page, /installActivity\.length > 0 \? \(\s*<InstallActivityFeed/)
    assert.include(page, 'No new install steps since this page loaded.')
  })
})
