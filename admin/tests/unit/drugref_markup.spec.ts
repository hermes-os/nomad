/**
 * Drug Reference and condition pages: field edges and focus rings, the state their toggles
 * and disclosures expose to assistive technology, and role tokens instead of raw palette
 * colours that ignore the dark theme. Source-level checks, like pages_markup.spec.ts.
 */
import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'

const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8')

/** A `{…}` attribute value with up to three levels of braces, as in a nested template string. */
const BRACES = String.raw`\{[^{}]*(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}[^{}]*)*\}`

/** Every opening tag of `name` in a TSX source, attributes included. */
function tags(source: string, name: string): string[] {
  return [
    ...source.matchAll(new RegExp(`<${name}\\b(?:[^>"'{}]|"[^"]*"|'[^']*'|${BRACES})*>`, 'g')),
  ].map(([tag]) => tag)
}

const FILES = [
  'inertia/pages/drug-reference/index.tsx',
  'inertia/pages/drug-reference/interactions.tsx',
  'inertia/pages/drug-reference/show.tsx',
  'inertia/pages/conditions/show.tsx',
  'inertia/components/drug-reference/DrugDisclaimerModal.tsx',
  'inertia/components/drug-reference/DrugResultRow.tsx',
  'inertia/components/drug-reference/IngestStatus.tsx',
  'inertia/components/drug-reference/IngredientGroup.tsx',
  'inertia/components/drug-reference/InteractionColumn.tsx',
  'inertia/components/drug-reference/LabelBlocks.tsx',
  'inertia/components/conditions/RemedySafetyNote.tsx',
  'inertia/components/conditions/SafetyBanner.tsx',
]

test.group('drug reference markup', () => {
  test('fields have a 3:1 edge and the shared focus ring', async ({ assert }) => {
    for (const file of [
      'inertia/pages/drug-reference/index.tsx',
      'inertia/pages/drug-reference/interactions.tsx',
    ]) {
      const source = await read(file)
      const fields = [...tags(source, 'input'), ...tags(source, 'select')]
      assert.isAbove(fields.length, 0, file)
      for (const field of fields) {
        assert.include(field, 'border-line-strong', `${file}: ${field}`)
        assert.include(field, 'focus-visible:focus-ring', `${file}: ${field}`)
        assert.notMatch(
          field,
          /focus:outline-none|focus:ring|\btransition\b(?!-)/,
          `${file}: ${field}`
        )
      }
      assert.notInclude(source, 'border-desert-stone-lighter', file)
    }
  })

  test('every search field has an accessible name, not only a placeholder', async ({ assert }) => {
    for (const file of [
      'inertia/pages/drug-reference/index.tsx',
      'inertia/pages/drug-reference/interactions.tsx',
    ]) {
      for (const input of tags(await read(file), 'input')) {
        assert.match(input, /aria-label="[^"]+"/, `${file}: ${input}`)
      }
    }
  })

  test('the comparison chips ring their remove button on the chip', async ({ assert }) => {
    const source = await read('inertia/pages/drug-reference/interactions.tsx')
    const chips = tags(source, 'span').filter((tag) => tag.includes('rounded-full'))
    assert.lengthOf(chips, 2, 'the loaded and the loading chip')
    for (const chip of chips) assert.include(chip, 'has-[button:focus-visible]:focus-ring')
    const removes = tags(source, 'button').filter((tag) => tag.includes('removeId('))
    assert.lengthOf(removes, 2)
    for (const button of removes) assert.include(button, 'outline-none')
  })

  test('toggles say whether they are on and disclosures whether they are open', async ({
    assert,
  }) => {
    const index = await read('inertia/pages/drug-reference/index.tsx')
    // FilterPill and the situation chips.
    assert.lengthOf(index.match(/aria-pressed=\{active\}/g) ?? [], 2)
    for (const [state, panel] of [
      ['filtersOpen', 'drug-filter-drawer'],
      ['browseOpen', 'situation-browser'],
    ]) {
      assert.include(index, `aria-expanded={${state}}`)
      assert.include(index, `aria-controls="${panel}"`)
      assert.include(index, `id="${panel}"`)
    }
    const group = await read('inertia/components/drug-reference/IngredientGroup.tsx')
    assert.include(group, 'aria-expanded={open}')
    assert.include(group, 'aria-controls={panelId}')
    assert.include(group, 'id={panelId}')
  })

  test('every button and link carries the shared focus ring', async ({ assert }) => {
    for (const file of [
      'inertia/pages/drug-reference/index.tsx',
      'inertia/pages/drug-reference/show.tsx',
      'inertia/pages/conditions/show.tsx',
      'inertia/components/drug-reference/DrugResultRow.tsx',
      'inertia/components/drug-reference/IngredientGroup.tsx',
    ]) {
      const source = await read(file)
      // A tag the pattern cannot parse would be skipped silently, so count them first.
      for (const name of ['button', 'Link']) {
        const opened = source.match(new RegExp(`<${name}\\b`, 'g')) ?? []
        assert.lengthOf(tags(source, name), opened.length, `${file}: every <${name}> must parse`)
      }
      for (const tag of [...tags(source, 'button'), ...tags(source, 'Link')]) {
        if (!tag.includes('className')) continue
        // A class string held in a variable (tabClass) is checked where it is defined.
        if (/className=\{[a-zA-Z]+\}/.test(tag)) continue
        assert.include(tag, 'focus-visible:focus-ring', `${file}: ${tag}`)
      }
    }
  })

  test('hover fills turn the text white with the colour tokens, not transition-colors', async ({
    assert,
  }) => {
    for (const file of FILES) {
      const source = await read(file)
      assert.notInclude(source, 'transition-colors', file)
    }
    const show = await read('inertia/pages/drug-reference/show.tsx')
    assert.include(show, 'text-accent-ink hover:bg-accent hover:text-on-accent')
  })

  test('the pages use role tokens, not raw palette colours that ignore the theme', async ({
    assert,
  }) => {
    const raw =
      /\b(?:text|bg|border|divide|ring)-(?:amber|red|gray|green|yellow|orange|slate|zinc|neutral)-\d{2,3}\b/
    const aliases =
      /\b(?:text|bg|border|divide|ring)-(?:desert-|text-(?:primary|secondary|muted)\b|border-(?:default|subtle)\b|surface-(?:primary|secondary|elevated)\b)/
    for (const file of FILES) {
      const source = await read(file)
      assert.notMatch(source, raw, file)
      // InteractionColumn's remove button keeps the classes components_ui.spec.ts pins.
      const rest = source.replace('text-desert-stone hover:text-desert-stone-dark', '')
      assert.notMatch(rest, aliases, file)
    }
  })

  test('the disclaimer gate is a StyledModal that only its button closes', async ({ assert }) => {
    const modal = await read('inertia/components/drug-reference/DrugDisclaimerModal.tsx')
    assert.include(modal, "import StyledModal from '~/components/StyledModal'")
    assert.notInclude(modal, '@headlessui/react')
    assert.include(modal, 'onClose={() => {}}')
    assert.notMatch(modal, /onCancel=/)
    assert.include(modal, 'onConfirm={acknowledge}')
  })
})
