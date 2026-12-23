import * as assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

/**
 * The theme contract: inertia/css/tokens.css defines the role tokens for both modes and keeps
 * upstream's colour names alive as aliases. These tests parse the CSS the way a browser would
 * resolve it (var() chains included) and check the WCAG matrix, the alias coverage and the
 * fork's additions that an upstream merge could silently drop.
 */

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8')
const appCss = await read('../../inertia/css/app.css')
const tokensCss = await read('../../inertia/css/tokens.css')
const layout = await read('../../resources/views/inertia_layout.edge')
const useThemeSource = await read('../../inertia/hooks/useTheme.ts')
const manifest = JSON.parse(await read('../../public/manifest.webmanifest'))
const builderTagSelector = await read('../../inertia/components/BuilderTagSelector.tsx')

type Declarations = Map<string, string>

/** Every `--name: value` in each block whose opening matches `header`. The blocks must not nest. */
function declarations(css: string, header: RegExp): Declarations {
  const found: Declarations = new Map()
  const blocks = new RegExp(`${header.source}\\s*\\{([^}]*)\\}`, 'g')
  for (const [, body] of css.matchAll(blocks)) {
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      found.set(name, value.trim())
    }
  }
  return found
}

const upstreamTheme = declarations(appCss, /@theme/)
const upstreamDark = declarations(appCss, /\[data-theme="dark"\]/)
const roles = declarations(tokensCss, /@theme(?! inline)/)
const aliases = declarations(tokensCss, /@theme inline/)
const darkRoles = declarations(tokensCss, /\[data-theme="dark"\]/)

/** Follows var() references through the given scopes, first match wins. */
function resolve(name: string, scopes: Declarations[]): string {
  const value = scopes.find((scope) => scope.has(name))?.get(name)
  assert.ok(value, `${name} must be defined`)
  const reference = value.match(/^var\((--[\w-]+)\)$/)
  const resolved = reference ? resolve(reference[1], scopes) : value
  assert.match(resolved, /^#[0-9a-f]{6}$/i, `${name} must resolve to a six-digit hex colour`)
  return resolved.toLowerCase()
}

const light = (name: string) => resolve(name, [aliases, roles])
const dark = (name: string) => resolve(name, [darkRoles, aliases, roles])
const modes = { light, dark } as const

function luminance(hex: string) {
  const channels = hex
    .slice(1)
    .match(/.{2}/g)!
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))

  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}

function contrast(foreground: string, background: string) {
  const foregroundLuminance = luminance(foreground)
  const backgroundLuminance = luminance(background)
  const lighter = Math.max(foregroundLuminance, backgroundLuminance)
  const darker = Math.min(foregroundLuminance, backgroundLuminance)
  return (lighter + 0.05) / (darker + 0.05)
}

const statuses = ['info', 'success', 'warning', 'danger']
const contract = [
  'canvas',
  'surface',
  'surface-2',
  'surface-3',
  'ink',
  'ink-2',
  'ink-3',
  'line',
  'line-strong',
  'accent',
  'accent-hover',
  'accent-soft',
  'on-accent',
  'link',
  'signal',
  'on-signal',
  'focus-ring',
  ...statuses.flatMap((status) =>
    ['bg', 'border', 'fg', 'solid', 'solid-hover'].map((part) => `${status}-${part}`)
  ),
].map((name) => `--color-${name}`)

const surfaces = ['--color-canvas', '--color-surface', '--color-surface-2', '--color-surface-3']
const fills = [
  '--color-accent',
  '--color-accent-hover',
  ...statuses.flatMap((status) => [`--color-${status}-solid`, `--color-${status}-solid-hover`]),
]

/** [foreground, backgrounds, minimum ratio, what it is for] */
const matrix: Array<[string, string[], number, string]> = [
  ['--color-ink', surfaces, 4.5, 'body text'],
  ['--color-ink-2', surfaces, 4.5, 'secondary text'],
  ['--color-ink-3', surfaces, 4.5, 'help and placeholder text'],
  ['--color-line-strong', surfaces, 3, 'input borders and switch tracks'],
  ['--color-focus-ring', surfaces, 3, 'the keyboard focus ring'],
  ['--color-signal', ['--color-canvas', '--color-surface'], 4.5, 'signal used as text'],
  ['--color-link', ['--color-canvas', '--color-surface', '--color-surface-2'], 4.5, 'prose links'],
  ['--color-accent-ink', [...surfaces, '--color-accent-soft'], 4.5, 'accent used as text'],
  [
    '--color-ink',
    ['--color-accent-soft', '--color-line', '--color-tile-sand'],
    4.5,
    'ink on tints',
  ],
  ['--color-on-accent', fills, 4.5, 'text on filled buttons and banners'],
  ['--color-on-signal', ['--color-signal'], 4.5, 'text on signal fills'],
  ['--color-code-ink', ['--color-code-surface'], 4.5, 'code blocks'],
  ['--color-tooltip-fg', ['--color-tooltip-bg'], 4.5, 'tooltips'],
  ['--color-disabled-ink', ['--color-disabled-bg'], 3, 'disabled controls'],
  ...statuses.flatMap(
    (status): Array<[string, string[], number, string]> => [
      [
        `--color-${status}-fg`,
        [`--color-${status}-bg`, '--color-canvas', '--color-surface'],
        4.5,
        `${status} text`,
      ],
      ['--color-ink', [`--color-${status}-bg`], 4.5, `ink on a ${status} panel`],
      [`--color-${status}-border`, [`--color-${status}-bg`], 1.3, `a visible ${status} panel edge`],
    ]
  ),
]

for (const [mode, color] of Object.entries(modes)) {
  test(`${mode}: every contract token resolves to a colour`, () => {
    for (const name of contract) color(name)
  })

  test(`${mode}: the role tokens clear WCAG on every surface they are used on`, () => {
    for (const [foreground, backgrounds, minimum, purpose] of matrix) {
      for (const background of backgrounds) {
        const ratio = contrast(color(foreground), color(background))
        assert.ok(
          ratio >= minimum,
          `${mode} ${purpose}: ${foreground} ${color(foreground)} on ${background} ${color(background)} is ${ratio.toFixed(2)}:1, needs ${minimum}:1`
        )
      }
    }
  })

  test(`${mode}: filled buttons and banners visibly change on hover`, () => {
    for (const status of statuses) {
      const rest = color(`--color-${status}-solid`)
      const hover = color(`--color-${status}-solid-hover`)
      assert.ok(
        contrast(rest, hover) >= 1.2,
        `${mode} ${status}: hover ${hover} is too close to ${rest}`
      )
    }
  })

  test(`${mode}: Builder Tag controls pair their inverted background with semantic text`, () => {
    const controls = builderTagSelector.match(
      /className="[^"]*bg-desert-stone-lighter[^"]*text-text-primary[^"]*"/g
    )

    assert.equal(controls?.length, 3, 'the two selects and number should use semantic text')
    assert.ok(
      contrast(color('--color-text-primary'), color('--color-desert-stone-lighter')) >= 4.5,
      'Builder Tag text and background must have at least 4.5:1 contrast'
    )
  })
}

test('the dark surfaces are the dark values, not the light ones', () => {
  for (const name of ['--color-canvas', '--color-surface', '--color-ink', '--color-accent-ink']) {
    assert.notEqual(dark(name), light(name), `${name} must change in the dark`)
  }
  assert.ok(
    luminance(dark('--color-canvas')) < luminance(dark('--color-ink')),
    'dark ink is light on a dark canvas'
  )
})

test('app.css stays upstream and pulls tokens.css in after its own theme', () => {
  const importAt = appCss.indexOf("@import './tokens.css';")
  assert.ok(importAt > 0, 'app.css must import tokens.css')
  assert.ok(
    importAt > appCss.indexOf('[data-theme="dark"] {'),
    'the import must follow the upstream dark block'
  )
  assert.ok(upstreamTheme.size >= 37, 'the upstream theme block must still be parsed')
})

test('every upstream colour name is an alias of a role token in both modes', () => {
  for (const name of upstreamTheme.keys()) {
    const alias = aliases.get(name)
    assert.ok(alias, `${name} from app.css must be aliased in the @theme inline block`)
    assert.match(alias, /^var\(--color-[\w-]+\)$/, `${name} must alias a role token, not a literal`)
    assert.equal(darkRoles.get(name), alias, `${name} must carry the same alias in the dark block`)
    light(name)
    dark(name)
  }
  for (const name of upstreamDark.keys()) {
    assert.ok(
      darkRoles.has(name),
      `${name} is set by upstream's dark block and must be re-declared so that block stays inert`
    )
  }
})

test('dark accent text clears WCAG AA without changing the accent background', () => {
  // text-desert-green reads the accent text colour through Tailwind's --text-color-* namespace,
  // so it stays an ordinary layered utility.
  assert.equal(
    aliases.get('--text-color-desert-green'),
    'var(--color-accent-ink)',
    'text-desert-green must read the accent text token'
  )
  assert.equal(light('--color-accent-ink'), light('--color-accent'), 'unchanged in the light theme')
  for (const surface of surfaces) {
    assert.ok(
      contrast(dark('--color-accent-ink'), dark(surface)) >= 4.5,
      `accent text on ${surface} must have at least 4.5:1 contrast`
    )
  }
  assert.equal(
    darkRoles.get('--color-desert-green-foreground'),
    'var(--color-accent-ink)',
    'the name upstream sets for accent text keeps meaning accent text'
  )
  assert.ok(
    contrast('#ffffff', dark('--color-desert-green')) >= 4.5,
    'the unchanged accent background must retain readable white text'
  )
})

test('no un-layered rule repaints text-desert-green, so hover:text-white on a green fill wins', () => {
  // Un-layered rules beat every Tailwind utility whatever their specificity. Upstream's four dark
  // .text-desert-green rules did, so a green-outlined button that fills on hover kept pale accent
  // text on the dark accent fill (about 3.4:1) instead of white.
  for (const [file, css] of [
    ['app.css', appCss],
    ['tokens.css', tokensCss],
  ]) {
    assert.doesNotMatch(
      css,
      // A selector line (not a comment) naming the class or a variant of it, up to its brace.
      /^[^\n/*]*\.(?:[\w-]+\\:)*text-desert-green(?![\w-])[^{};\n]*\{/m,
      `${file} must not style text-desert-green outside the utilities`
    )
  }
})

test('status colours used as text take the fg token in the dark', () => {
  for (const [family, token] of [
    ['orange', 'warning'],
    ['red', 'danger'],
    ['olive', 'success'],
  ]) {
    assert.match(
      tokensCss,
      new RegExp(
        `\\[data-theme="dark"\\] [^{]*\\.text-desert-${family}\\b[^{]*\\{\\s*color: var\\(--color-${token}-fg\\)`
      ),
      `text-desert-${family} must read --color-${token}-fg in the dark`
    )

    // The -dark hover step is the same fg colour, so a later rule moves hover to ink.
    const hover = tokensCss.search(
      new RegExp(
        `\\[data-theme="dark"\\] \\.hover\\\\:text-desert-${family}-dark:hover[^{]*\\{\\s*color: var\\(--color-ink\\)`
      )
    )
    assert.ok(hover > 0, `hover:text-desert-${family}-dark must move to ink in the dark`)
    assert.ok(
      hover > tokensCss.indexOf(`.text-desert-${family}`),
      `the hover rule for ${family} must follow its text rule, which has the same specificity`
    )
  }
})

test('interim shims keep upstream hover fills, link underlines and callouts in their roles', () => {
  const shims = tokensCss.slice(tokensCss.indexOf('@layer utilities {'))
  assert.match(
    shims,
    /\.hover\\:bg-desert-orange-dark:hover,\s*\.active\\:bg-desert-orange-dark:active\s*\{\s*background-color: var\(--color-warning-solid-hover\)/
  )
  assert.match(
    shims,
    /\.decoration-desert-orange-lighter\\\/50\s*\{\s*text-decoration-color: color-mix\(in oklab, var\(--color-link\) 50%/
  )
  for (const [family, token] of [
    ['orange', 'warning'],
    ['red', 'danger'],
    ['olive', 'success'],
  ]) {
    assert.match(
      shims,
      new RegExp(
        `\\.bg-desert-${family}-lighter\\\\\\/15\\s*\\{\\s*background-color: var\\(--color-${token}-bg\\)`
      )
    )
  }
})

test('dark: utilities follow the theme attribute, not the OS colour scheme', () => {
  assert.match(tokensCss, /@custom-variant dark\s*\{[^}]*\[data-theme="dark"\]/)
  assert.doesNotMatch(tokensCss, /@custom-variant dark[^{]*prefers-color-scheme/)
})

test('the base layer carries print, reduced motion, phone input size, focus ring and numerals', () => {
  assert.match(tokensCss, /@media print\s*\{[\s\S]*?color-scheme: light/)
  assert.match(tokensCss, /@media print[\s\S]*display: none !important/)
  assert.match(tokensCss, /@media \(prefers-reduced-motion: reduce\)/)
  assert.match(tokensCss, /@media \(max-width: 639px\)[\s\S]*?font-size: 16px/)
  assert.match(tokensCss, /@utility focus-ring/)
  assert.match(tokensCss, /body\s*\{[^}]*font-variant-numeric: tabular-nums/)
  assert.match(
    tokensCss,
    /body\s*\{[^}]*font-size: var\(--text-base\);\s*line-height: var\(--text-base--line-height\)/
  )
  assert.equal(roles.get('--text-base'), '0.9375rem', 'body copy is 15px')
  assert.match(tokensCss, /:root\s*\{[^}]*color-scheme: light/)
  assert.match(tokensCss, /@media screen\s*\{\s*\[data-theme="dark"\]\s*\{\s*color-scheme: dark/)
})

test('the theme follows the OS colour scheme until the user chooses', async () => {
  const hooks = new URL('../../inertia/hooks/useTheme.ts', import.meta.url).href
  const { resolveTheme } = await import(hooks)

  assert.equal(resolveTheme(null, true), 'dark')
  assert.equal(resolveTheme(null, false), 'light')
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(resolveTheme('sepia', true), 'dark', 'an unknown stored value falls back to the OS')

  assert.match(layout, /prefers-color-scheme: dark/, 'the pre-paint script must consult the OS too')
  assert.match(layout, /<html lang="en">/)
  assert.doesNotMatch(
    useThemeSource,
    /updateSetting/,
    'the theme is a per-device preference; nothing reads a server copy'
  )
})

test('the head, the manifest and the hook agree on the canvas colours', () => {
  const canvas = { light: light('--color-canvas'), dark: dark('--color-canvas') }
  for (const [mode, hex] of Object.entries(canvas)) {
    assert.match(
      layout,
      new RegExp(`theme-color" media="\\(prefers-color-scheme: ${mode}\\)" content="${hex}"`)
    )
    assert.ok(
      useThemeSource.includes(`${mode}: '${hex}'`),
      `useTheme must set the ${mode} theme-color to ${hex}`
    )
  }
  assert.equal(manifest.background_color, canvas.light)
  assert.equal(manifest.theme_color, light('--color-accent'))
  assert.match(layout, /<link rel="manifest" href="\/manifest.webmanifest">/)
  assert.match(layout, /<link rel="icon" href="\/favicon.svg" type="image\/svg\+xml">/)
  assert.match(layout, /<meta name="color-scheme" content="light dark">/)
})
