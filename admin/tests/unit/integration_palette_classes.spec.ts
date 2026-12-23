import { test } from '@japa/runner'
import { readdir, readFile } from 'node:fs/promises'

/**
 * The interface colours come from the role tokens in tokens.css, which have a light and a dark
 * value. A raw Tailwind palette step (text-red-500, bg-lime-500/20) has one colour for both
 * themes, so it is bright on the dark surface or too faint on the light one.
 */

const PALETTE =
  /\b(?:text|bg|border|ring|outline|divide|from|to|via|fill|stroke|placeholder|decoration)-(?:red|green|amber|yellow|orange|gray|slate|zinc|stone|neutral|emerald|lime|blue|indigo|purple|pink|sky|teal|cyan|rose|violet|fuchsia)-\d{2,3}(?:\/\d+)?\b/g

test.group('Interface colours | role tokens', () => {
  test('no component, page or interface helper uses a raw Tailwind palette colour', async ({
    assert,
  }) => {
    const root = new URL('../../inertia/', import.meta.url)
    const entries = await readdir(root, { recursive: true })
    const files = entries.filter((name) => name.endsWith('.tsx') || name.endsWith('.ts'))
    assert.isAbove(files.length, 50, 'the interface sources are found')
    const found: string[] = []
    for (const name of files) {
      const source = await readFile(new URL(name, root), 'utf8')
      for (const match of source.matchAll(PALETTE)) found.push(`${name}: ${match[0]}`)
    }
    assert.deepEqual(found, [])
  })
})
