import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'

/**
 * Small markup fixes from the last QA pass, checked in their source so a merge from upstream
 * cannot quietly bring the old markup back.
 */

const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8')

/** Every opening <button> tag in TSX source; `=>` lets arrow functions sit in the tag. */
const buttonTags = (source: string) => source.match(/<button\b(?:=>|[^>])*>/g) ?? []

test.group('Final markup fixes', () => {
  test('a long app name truncates instead of pushing the card status out', async ({ assert }) => {
    // Without min-w-0 the name's group kept its full width, so at 390px the status label sat
    // past the edge of the page and the page scrolled sideways.
    const page = await read('inertia/pages/supply-depot.tsx')
    const header = page.indexOf('{/* Top row: icon + status badge */}')
    // The row, then the group of icon and name that is its first child.
    const [row, group] = [...page.slice(header).matchAll(/<div className="([^"]*)">/g)]
      .slice(0, 2)
      .map((found) => found[1].split(' '))
    assert.include(row, 'justify-between')
    assert.include(group, 'flex')
    assert.include(group, 'min-w-0')
  })

  test('an alert title is not a heading', async ({ assert }) => {
    // As an h3 after the page's h1 it broke the heading order on every page with an alert.
    const alert = await read('inertia/components/Alert.tsx')
    assert.notMatch(alert, /<h[1-6]\b/)
    assert.match(alert, /<p className=\{classNames\('text-base font-semibold leading-tight'/)
  })

  test('the map canvas shows the focus ring when the keyboard reaches it', async ({ assert }) => {
    const css = await read('inertia/components/maps/map_controls.css')
    assert.match(
      css,
      /\.maplibregl-map \.maplibregl-canvas:focus-visible \{\s*outline: 2px solid var\(--color-focus-ring\);\s*outline-offset: -2px;/
    )
  })

  test('the drug remove buttons are at least 24px touch targets', async ({ assert }) => {
    // The chip's x was 7x12px and the column's 11x18px.
    const page = await read('inertia/pages/drug-reference/interactions.tsx')
    const chips = buttonTags(page).filter((tag) => tag.includes('aria-label={`Remove'))
    assert.lengthOf(chips, 2)
    for (const tag of chips) {
      // p-1.5 on each side of the 12px glyph, and -m-1.5 so the chip keeps its size.
      assert.include(tag.split(/[\s"]/), '-m-1.5', tag)
      assert.include(tag.split(/[\s"]/), 'p-1.5', tag)
    }
    const column = await read('inertia/components/drug-reference/InteractionColumn.tsx')
    const remove = buttonTags(column).find((tag) => tag.includes('from comparison'))
    const classes = remove?.split(/[\s"]/) ?? []
    assert.include(classes, 'size-6')
    assert.include(classes, 'text-ink-3')
    assert.notInclude(classes, 'text-desert-stone')
  })
})
