import * as assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'

import {
  APP_NAME,
  PRIMARY_LINKS,
  formatDocumentTitle,
  inSection,
  isNewPage,
  pageTitleFromDocument,
} from '../../inertia/layouts/shell.js'

/**
 * The app shell: one app bar around every page. The pure parts (titles, the current section,
 * what counts as a new page) are tested directly; the source checks pin fixes that live in
 * markup, where a merge from upstream could quietly bring the old code back.
 */

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8')

test('tab titles name the page, and Nomad once', () => {
  assert.equal(formatDocumentTitle('Supply Depot'), 'Supply Depot - Nomad')
  // The home page sets no title of its own: its tab is just the product.
  assert.equal(formatDocumentTitle(''), 'Nomad')
  assert.equal(formatDocumentTitle('   '), 'Nomad')
  assert.equal(formatDocumentTitle('Nomad'), 'Nomad')
  // Upstream pages that already end in the product name are not branded twice.
  assert.equal(formatDocumentTitle('Advanced Settings | Nomad'), 'Advanced Settings - Nomad')
  assert.equal(formatDocumentTitle('Content Explorer | nomad '), 'Content Explorer - Nomad')
  assert.equal(formatDocumentTitle('Maps - Nomad'), 'Maps - Nomad')
  // A title that names the product already (a doc's own heading) is not branded again.
  assert.equal(formatDocumentTitle('Welcome to Nomad'), 'Welcome to Nomad')
  assert.equal(formatDocumentTitle('What Can You Do With Nomad?'), 'What Can You Do With Nomad?')
  assert.equal(formatDocumentTitle('Nomad Settings'), 'Nomad Settings')
  // Only the whole word counts.
  assert.equal(formatDocumentTitle('Nomadic packing'), 'Nomadic packing - Nomad')
  // The product name is matched as literal text, not as a pattern.
  assert.equal(formatDocumentTitle('Maps | Field.Kit (2)', 'Field.Kit (2)'), 'Maps - Field.Kit (2)')
  assert.equal(
    formatDocumentTitle('Maps | FieldxKit (2)', 'Field.Kit (2)'),
    'Maps | FieldxKit (2) - Field.Kit (2)'
  )
})

test('the page title is read back from the tab title', () => {
  assert.equal(pageTitleFromDocument('Supply Depot - Nomad'), 'Supply Depot')
  assert.equal(pageTitleFromDocument('Nomad'), '')
  assert.equal(pageTitleFromDocument('  Nomad '), '')
  // Only the suffix the template adds is removed.
  assert.equal(pageTitleFromDocument('Nomad Settings - Nomad'), 'Nomad Settings')
  assert.equal(pageTitleFromDocument('Pick-up - Nomad'), 'Pick-up')
  for (const title of ['Supply Depot', '', 'Advanced Settings | Nomad', 'Welcome to Nomad']) {
    const page = pageTitleFromDocument(formatDocumentTitle(title))
    assert.equal(formatDocumentTitle(page), formatDocumentTitle(title), title)
  }
})

test('focus moves and the page is announced only when the path changes', () => {
  assert.equal(isNewPage('http://box.lan/home', 'http://box.lan/supply-depot'), true)
  assert.equal(isNewPage('/settings/system', '/settings/apps'), true)
  // Filters, sorting and pagination in the query string, and in-page anchors, stay put.
  assert.equal(isNewPage('/settings/zim', '/settings/zim?page=2'), false)
  assert.equal(isNewPage('/docs/faq', '/docs/faq#updates'), false)
  assert.equal(isNewPage('http://box.lan/home?x=1', 'http://box.lan/home'), false)
})

test('a bar link is current anywhere in its section', () => {
  assert.equal(inSection('/settings', ['/settings']), true)
  assert.equal(inSection('/settings/zim/remote-explorer', ['/settings']), true)
  assert.equal(inSection('/docs/faq', ['/docs']), true)
  // A shared prefix is not the same section.
  assert.equal(inSection('/settingsfoo', ['/settings']), false)
  assert.equal(inSection('/easy-setup-complete', ['/easy-setup']), false)
  assert.equal(inSection('/home', ['/supply-depot']), false)
  // Every bar link lands inside its own section, so it shows as current on its own page.
  for (const link of PRIMARY_LINKS)
    assert.equal(inSection(link.href, link.sections), true, link.name)
  // About renders in the Settings layout with the Settings sidebar, so the bar agrees.
  const current = (path: string) =>
    PRIMARY_LINKS.filter((link) => inSection(path, link.sections)).map((link) => link.name)
  assert.deepEqual(current('/about'), ['Settings'])
  assert.deepEqual(current('/settings/legal'), ['Settings'])
  assert.deepEqual(current('/home'), [])
  assert.equal(APP_NAME, 'Nomad')
})

/** Every .tsx file of the client, as [path relative to this file, source]. */
async function clientSources(): Promise<Array<[string, string]>> {
  const sources: Array<[string, string]> = []
  for (const dir of [
    '../../inertia/layouts/',
    '../../inertia/components/',
    '../../inertia/pages/',
  ]) {
    const files = await readdir(new URL(dir, import.meta.url), { recursive: true })
    for (const file of files.filter((name) => name.endsWith('.tsx'))) {
      sources.push([dir + file, await read(dir + file)])
    }
  }
  return sources
}

test('the chat modal is loaded only when the chat is opened', async () => {
  // ChatModal pulls in the whole chat tree (CodeMirror, Uppy, the markdown renderer). A static
  // import from a layout put it in every page's bundle.
  for (const [file, source] of await clientSources()) {
    assert.doesNotMatch(source, /^import\s[^;]*from\s+['"][^'"]*chat\/ChatModal['"]/m, file)
  }
  const shell = await read('../../inertia/layouts/AppShell.tsx')
  assert.match(shell, /lazy\(loadChatModal\)/)
  assert.match(shell, /import\('~\/components\/chat\/ChatModal'\)/)
})

test('the chat button needs the assistant to be installed, not just the status object', async () => {
  // useServiceInstalledStatus returns an object, which is always truthy: `status && <ChatButton>`
  // showed the button on boxes without the AI assistant. Every caller takes isInstalled out.
  let calls = 0
  for (const [file, source] of await clientSources()) {
    for (const [call] of source.matchAll(/^.*useServiceInstalledStatus\(.*$/gm)) {
      calls++
      assert.match(call, /const \{ isInstalled(: \w+)? \} = useServiceInstalledStatus\(/, file)
    }
  }
  assert.ok(calls >= 2)
})

test('pages keep inside the screen and the bar does not hide content', async () => {
  // A flex item is as wide as its longest line unless it may shrink: one long command in a
  // docs code block widened the whole page on a phone.
  assert.match(await read('../../inertia/pages/docs/show.tsx'), /\bw-full min-w-0\b/)
  const shell = await read('../../inertia/layouts/AppShell.tsx')
  // The old layout pinned "Back to Home" and the settings menu button over the page.
  assert.doesNotMatch(shell, /\babsolute\b/)
  // The sticky bar covers the top of the page, so the document keeps room under it when it
  // scrolls a skip-link target, a Tab stop or an anchor into view; without it they landed
  // under the bar.
  assert.match(shell, /<header className="sticky top-0 [^"]*\[:root:has\(&\)\]:scroll-pt-16[ "]/)
  // One offset only: a heading margin on top of the padding left deep links far below the bar.
  assert.doesNotMatch(await read('../../inertia/pages/docs/show.tsx'), /scroll-mt-/)
  assert.match(
    shell,
    /aria-label=\{nav \? `Open \$\{nav\.title\.toLowerCase\(\)\} menu` : 'Open menu'\}/
  )
})

test('link tile actions can be reached without a mouse', async () => {
  // Edit and Remove appeared on hover only: invisible to keyboard and touch users.
  const home = await read('../../inertia/pages/home.tsx')
  const actions = home.match(/className="[^"]*group-hover:opacity-100[^"]*"/g) ?? []
  assert.equal(actions.length, 1)
  assert.match(actions[0], /group-focus-within:opacity-100/)
  assert.match(actions[0], /pointer-coarse:opacity-100/)
})
