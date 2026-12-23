/**
 * Dashboard link tiles: URL normalisation and the icon allowlist.
 *
 * The URL rules matter beyond tidiness. `normalizeCustomUrl` restricting the
 * result to http(s) is the only thing stopping a `javascript:` or `data:` URL
 * being stored and later rendered into an href, so the rejection cases below are
 * a security boundary rather than input hygiene.
 *
 * Pure functions only, no MySQL, Redis, Qdrant or Ollama needed:
 *   npm run test:unit
 */
import * as assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { normalizeCustomUrl } from '../../app/validators/system.js'
import {
  DEFAULT_LINK_TILE_ICON,
  LINK_TILE_ICONS,
  isLinkTileIcon,
} from '../../constants/link_tile_icons.js'
import {
  DEFAULT_LINK_TILE_COLOR,
  LINK_TILE_COLORS,
  LINK_TILE_COLOR_IDS,
  linkTileColor,
} from '../../constants/link_tile_colors.js'

test('a bare host:port gains http, which is what most LAN devices need', () => {
  assert.equal(normalizeCustomUrl('192.168.1.50:8080'), 'http://192.168.1.50:8080/')
  assert.equal(normalizeCustomUrl('nas.local'), 'http://nas.local/')
})

test('an explicit https scheme is preserved rather than downgraded', () => {
  assert.equal(normalizeCustomUrl('https://nas.local'), 'https://nas.local/')
  assert.equal(normalizeCustomUrl('https://nas.local:9443'), 'https://nas.local:9443/')
})

test('a path survives normalisation', () => {
  assert.equal(normalizeCustomUrl('192.168.1.50:8080/admin'), 'http://192.168.1.50:8080/admin')
  assert.equal(
    normalizeCustomUrl('https://nas.local/ui/dashboard'),
    'https://nas.local/ui/dashboard'
  )
})

test('a query string and port are both kept', () => {
  assert.equal(
    normalizeCustomUrl('http://10.0.0.5:3000/app?tab=media'),
    'http://10.0.0.5:3000/app?tab=media'
  )
})

test('surrounding whitespace is trimmed', () => {
  assert.equal(normalizeCustomUrl('   192.168.1.50:8080   '), 'http://192.168.1.50:8080/')
})

test('empty input is null, not an error', () => {
  // The caller treats null as "no URL given" and refuses to save, rather than
  // storing a tile that goes nowhere.
  assert.equal(normalizeCustomUrl(''), null)
  assert.equal(normalizeCustomUrl('   '), null)
  assert.equal(normalizeCustomUrl(null), null)
  assert.equal(normalizeCustomUrl(undefined), null)
})

test('script-bearing schemes are rejected, which is the XSS boundary', () => {
  // These are the ones that matter: a stored javascript:/data: value would later
  // be rendered into an href. They are refused because prefixing http:// leaves a
  // non-numeric "port", which makes new URL() throw.
  assert.equal(normalizeCustomUrl('javascript:alert(1)'), null)
  assert.equal(normalizeCustomUrl('JAVASCRIPT:alert(1)'), null)
  assert.equal(normalizeCustomUrl('  javascript:alert(1)'), null)
  assert.equal(normalizeCustomUrl('data:text/html,<script>alert(1)</script>'), null)
  assert.equal(normalizeCustomUrl('vbscript:msgbox'), null)
})

test('file: and ftp: are mangled into harmless http URLs rather than rejected', () => {
  // Documenting existing shared behaviour rather than endorsing it. Neither
  // scheme survives: both end up as an http URL pointing at a host named "file"
  // or "ftp", which goes nowhere and cannot execute anything. It is a usability
  // wart, not a security hole, and normalizeCustomUrl is shared with the custom
  // app URL feature, so it is not changed here.
  assert.equal(normalizeCustomUrl('file:///etc/passwd'), 'http://file///etc/passwd')
  assert.equal(normalizeCustomUrl('ftp://example.com'), 'http://ftp//example.com')
})

test('a scheme in mixed case is still recognised as http(s)', () => {
  // The scheme test is case-insensitive, so this must not be double-prefixed
  // into "http://HTTPS://nas.local".
  assert.equal(normalizeCustomUrl('HTTPS://nas.local'), 'https://nas.local/')
})

test('the icon set is exactly 36, so the picker fills a 6x6 grid', () => {
  assert.equal(LINK_TILE_ICONS.length, 36)
  assert.equal(new Set(LINK_TILE_ICONS).size, 36, 'no duplicates')
})

test('isLinkTileIcon accepts only names in the set', () => {
  assert.equal(isLinkTileIcon('IconServer'), true)
  assert.equal(isLinkTileIcon(DEFAULT_LINK_TILE_ICON), true)
  // Real Tabler icons that are deliberately not offered must still be refused,
  // otherwise the server would store a name the picker cannot round-trip.
  assert.equal(isLinkTileIcon('IconTrash'), false)
  assert.equal(isLinkTileIcon('IconNotARealIcon'), false)
  assert.equal(isLinkTileIcon(''), false)
  assert.equal(isLinkTileIcon(null), false)
  assert.equal(isLinkTileIcon(42), false)
})

test('the default icon is part of the offered set', () => {
  assert.ok((LINK_TILE_ICONS as readonly string[]).includes(DEFAULT_LINK_TILE_ICON))
})

test('link tile colors resolve from the brand palette', () => {
  // Unknown, null and empty all fall back rather than rendering an untinted card.
  assert.equal(linkTileColor('orange').id, 'orange')
  assert.equal(linkTileColor(null).id, DEFAULT_LINK_TILE_COLOR)
  assert.equal(linkTileColor('chartreuse').id, DEFAULT_LINK_TILE_COLOR)
})

test('every link tile color ships complete, literal Tailwind classes', () => {
  // Tailwind scans for literal class strings, so an interpolated name would be
  // dropped from the build and the tile would render untinted.
  for (const option of LINK_TILE_COLORS) {
    // desert-* palette colors, or a tile-* token where the palette color is the page canvas.
    assert.match(option.border, /^border-(?:desert|tile)-/, option.id)
    assert.match(option.bg, /^bg-(?:desert|tile)-/, option.id)
    assert.match(option.marker, /^text-(?:desert|tile)-/, option.id)
    // The swatch is the same color solid; a tint that works on a card is
    // indistinguishable at 28px.
    assert.match(option.swatch, /^bg-(?:desert|tile)-/, option.id)
    assert.ok(!option.swatch.includes('/'), `${option.id} swatch must be solid`)
    assert.ok(
      !`${option.border}${option.bg}${option.marker}${option.swatch}`.includes('${'),
      option.id
    )
  }
})

test('the default color is one of the offered options', () => {
  assert.ok(LINK_TILE_COLOR_IDS.includes(DEFAULT_LINK_TILE_COLOR))
})

/** The light (@theme) and dark ([data-theme="dark"]) hex values tokens.css gives a colour token. */
async function tokenColors(name: string) {
  const css = await readFile(new URL('../../inertia/css/tokens.css', import.meta.url), 'utf8')
  const value = (block: string) => {
    const found = new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, 'i').exec(block)
    assert.ok(found, `${name} must be a hex colour in ${block.slice(0, 30)}`)
    return found[1].toLowerCase()
  }
  const lightBlock = css.slice(css.indexOf('@theme {'), css.indexOf('@theme inline {'))
  const darkStart = css.indexOf('[data-theme="dark"] {', css.indexOf('@media screen'))
  const darkBlock = css.slice(darkStart, css.indexOf('}', darkStart))
  return { light: value(lightBlock), dark: value(darkBlock) }
}

function luminance(hex: string) {
  const [r, g, b] = hex
    .slice(1)
    .match(/.{2}/g)!
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (lighter + 0.05) / (darker + 0.05)
}

test('the olive tile has its own token, so it differs from the green tile in the dark', async () => {
  // Green is the accent fill and desert-olive the success fill, and the dark theme gives both
  // the same colour, so the picker's two swatches and the two tiles could not be told apart.
  const olive = linkTileColor('olive')
  assert.equal(olive.swatch, 'bg-tile-olive')
  assert.match(olive.border, /^border-tile-olive\b/)
  assert.match(olive.bg, /^bg-tile-olive\b/)
  assert.equal(olive.marker, 'text-tile-olive', 'the tile icon takes the olive tile colour too')
  assert.equal(linkTileColor('green').swatch, 'bg-desert-green', 'green is the accent fill')
  assert.equal(linkTileColor('green').marker, 'text-desert-green', 'green icons are accent ink')

  const tile = await tokenColors('--color-tile-olive')
  const accent = await tokenColors('--color-accent')
  for (const mode of ['light', 'dark'] as const) {
    assert.ok(
      contrast(tile[mode], accent[mode]) >= 1.3,
      `${mode}: olive ${tile[mode]} must stand apart from green ${accent[mode]}`
    )
    assert.ok(
      contrast('#ffffff', tile[mode]) >= 4.5,
      `${mode}: white on olive ${tile[mode]} must read at 4.5:1`
    )
  }
})

/** `fg` at `alpha` over `bg`, as a /10 tint composites. */
function mix(fg: string, bg: string, alpha: number) {
  const channels = (hex: string) =>
    hex
      .slice(1)
      .match(/.{2}/g)!
      .map((channel) => Number.parseInt(channel, 16))
  const [f, b] = [channels(fg), channels(bg)]
  return `#${f
    .map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`
}

test('the olive tile icon reads on its tint and differs from the green icon', async () => {
  // The icon is the marker class (home.tsx). text-desert-olive is success-fg in the dark,
  // the same pale olive as Green's accent-ink icon (1.02:1), so the tiles still matched.
  const tile = await tokenColors('--color-tile-olive')
  const greenIcon = await tokenColors('--color-accent-ink')
  for (const page of ['--color-canvas', '--color-surface']) {
    const under = await tokenColors(page)
    for (const mode of ['light', 'dark'] as const) {
      const tint = mix(tile[mode], under[mode], 0.1)
      assert.ok(
        contrast(tile[mode], tint) >= 3,
        `${mode}: the olive icon ${tile[mode]} must read at 3:1 on its tint ${tint} (${page})`
      )
    }
  }
  assert.ok(
    contrast(tile.dark, greenIcon.dark) >= 2,
    `dark: the olive icon ${tile.dark} must stand apart from the green icon ${greenIcon.dark}`
  )
})

test('no two link tile swatches share a class', () => {
  const swatches = LINK_TILE_COLORS.map((option) => option.swatch)
  assert.equal(new Set(swatches).size, swatches.length)
})
