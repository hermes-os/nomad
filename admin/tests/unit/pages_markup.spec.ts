import * as assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'
import ts from 'typescript'

/**
 * Page fixes that live in markup, where a merge from upstream could quietly bring the old code
 * back.
 */

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8')

/** Every file under `dir` with one of `extensions`, as [path under dir, source]. */
async function sourcesIn(dir: string, extensions = ['.tsx']): Promise<Array<[string, string]>> {
  const files = await readdir(new URL(dir, import.meta.url), { recursive: true })
  const matching = files.filter((name) => extensions.some((extension) => name.endsWith(extension)))
  return Promise.all(
    matching.map(async (name): Promise<[string, string]> => [name, await read(dir + name)])
  )
}

/** Every page of the client, as [path under inertia/pages, source]. */
const pageSources = () => sourcesIn('../../inertia/pages/')

/** The pages, the layouts and the hooks, as [path under inertia, source]. */
async function clientSources(): Promise<Array<[string, string]>> {
  const found: Array<[string, string]> = []
  for (const dir of ['pages/', 'layouts/', 'hooks/', 'app/']) {
    for (const [name, source] of await sourcesIn(`../../inertia/${dir}`, ['.tsx', '.ts'])) {
      found.push([dir + name, source])
    }
  }
  return found
}

/** Every node of a parsed TSX file. */
function* nodesOf(file: string, source: string): Generator<[ts.Node, ts.SourceFile]> {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const stack: ts.Node[] = [parsed]
  while (stack.length) {
    const node = stack.pop()!
    yield [node, parsed]
    stack.push(...node.getChildren(parsed))
  }
}

const lineOf = (file: string, parsed: ts.SourceFile, node: ts.Node) =>
  `${file}:${parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line + 1}`

test('no page sends people to the removed Apps page', async () => {
  // /settings/apps only redirects to the Supply Depot now; a link to it named a page that is gone.
  for (const [file, source] of await pageSources()) {
    assert.doesNotMatch(source, /['"]\/settings\/apps['"]/, file)
  }
})

test('scrolls a page starts itself follow the reduced-motion preference', async () => {
  // An explicit 'smooth' overrides the CSS that turns smooth scrolling off for reduced motion.
  for (const [file, source] of await pageSources()) {
    assert.doesNotMatch(source, /behavior:\s*['"]smooth['"]/, file)
  }
})

test('the map fills the space under the app bar', async () => {
  // Upstream sized the map page to the viewport (h-screen, 100vh) and drew its toolbar over the
  // map, so the bottom of the map fell under the fold and the toolbar covered the map's top.
  const page = await read('../../inertia/pages/maps.tsx')
  assert.match(page, /<div className="flex h-full w-full flex-col">/)
  assert.doesNotMatch(page, /\bh-screen\b/)
  assert.doesNotMatch(page, /\babsolute\b/)
  // The app bar links home; the page does not need its own way back.
  assert.doesNotMatch(page, /Back to Home/)
  assert.doesNotMatch(await read('../../inertia/components/maps/MapComponent.tsx'), /100vh/)
  // The shell gives the page a height and no longer overrides the page's own sizes.
  assert.doesNotMatch(await read('../../inertia/layouts/AppShell.tsx'), /h-full!/)
})

test('the map coordinates field shows its edge and its focus', async () => {
  // border-border-default is about 1.3:1 against the toolbar, and focus only recoloured that
  // border; the field now has the 3:1 control border and the ring the toolbar's buttons use.
  const page = await read('../../inertia/pages/maps.tsx')
  const field = /<input\b[\s\S]*?className="([^"]*)"/.exec(page)?.[1] ?? assert.fail('no field')
  const classes = field.split(' ')
  assert.ok(classes.includes('border-line-strong'), field)
  assert.ok(classes.includes('focus-visible:focus-ring'), field)
  assert.ok(!classes.some((name) => /outline-none|border-border-default/.test(name)), field)
})

test('nothing in a page or layout that draws the focus ring fades it in', async () => {
  // transition, transition-colors and transition-all include outline-color, so the ring fades in
  // from currentColor; transition-[color,background-color] and the like leave it out. A class
  // list is checked whole, a className that spans several lines included.
  const fades = /(?:^|[\s"'`])transition(?:-colors|-all)?(?=[\s"'`]|$)/
  const found = new Set<string>()
  for (const [file, source] of await clientSources()) {
    for (const [node, parsed] of nodesOf(file, source)) {
      const isClassList =
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateExpression(node) ||
        (ts.isJsxAttribute(node) && node.name.getText(parsed) === 'className')
      const text = isClassList ? node.getText(parsed) : ''
      if (text.includes('focus-ring') && fades.test(text)) found.add(lineOf(file, parsed, node))
    }
  }
  assert.deepEqual([...found], [])
})

test('pages keep working where the browser blocks site data', async () => {
  // Reading or writing localStorage throws where site data is blocked. Outside a try, that broke
  // the page instead of only forgetting a choice. The try must be in the same function.
  const unguarded: string[] = []
  for (const [file, source] of await clientSources()) {
    for (const [node, parsed] of nodesOf(file, source)) {
      if (!ts.isIdentifier(node) || !/^(local|session)Storage$/.test(node.text)) continue
      if (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) {
        if (node.parent.expression.getText(parsed) !== 'window') continue
      }
      let guarded = false
      for (let current: ts.Node = node; current.parent && !ts.isFunctionLike(current); ) {
        const parent: ts.Node = current.parent
        if (ts.isTryStatement(parent) && parent.tryBlock === current) guarded = true
        current = parent
      }
      if (!guarded) unguarded.push(lineOf(file, parsed, node))
    }
  }
  assert.deepEqual(unguarded, [])
})

test('a section that renders nothing while idle leaves no gap behind', async () => {
  // ActiveDownloads renders nothing until a download starts, and its heading brings its own
  // margin; a wrapper that only adds a margin stays behind as empty space.
  for (const [file, source] of await pageSources()) {
    assert.doesNotMatch(
      source,
      /<div className="[^"]*\bm[tby]?-\d+[^"]*">\s*<ActiveDownloads\b[^>]*\/>\s*<\/div>/,
      file
    )
  }
})

test('the remote library matches a downloading book by the name it is saved under', async () => {
  // The server saves a book under file_name and a download's path ends in it. The last segment of
  // the link is another name when the link is percent-encoded or presigned, so a book that was
  // already downloading stayed on offer.
  const page = await read('../../inertia/pages/settings/zim/remote-explorer.tsx')
  assert.doesNotMatch(page, /download_url\.split\(/)
  assert.match(page, /new Set\(downloads\?\.map\(\(d\) => extractFileName\(d\.filepath\)\)/)
  assert.match(page, /!downloadingNames\.has\(item\.file_name\)/)
})

test('trying the remote library again asks only for the page that failed', async () => {
  // refetch() on an infinite query loads every page the list already has, from the first, and
  // only then the one that failed: after a long scroll, many slow requests to a catalogue that
  // has just failed. When a later page failed, Try again asks for that page alone.
  const page = await read('../../inertia/pages/settings/zim/remote-explorer.tsx')
  assert.match(page, /onClick: \(\) => \(isFetchNextPageError \? fetchNextPage\(\) : refetch\(\)\)/)
})

test('Maps Manager asks for the global map build once', async () => {
  // The lookup needs the internet. Offline it fails on every visit, and each retry was one more
  // failed request; the page only hides the global map cards.
  const page = await read('../../inertia/pages/settings/maps.tsx')
  assert.match(page, /queryFn: \(\) => api\.getGlobalMapInfo\(\),[^}]*\bretry: false,/)
})

test('choosing a Manage item closes the menu and keeps keyboard focus', async () => {
  const page = await read('../../inertia/pages/supply-depot.tsx')
  // The menu closed only on a click outside it, so it stayed open behind the dialog an item
  // opened. Any click inside it closes it now, and focus goes back to the Manage button.
  const close =
    /onClick=\{\(e\) => \{\s*onOpenDropdown\(null\)\s*e\.currentTarget\.parentElement\?\.querySelector\('button'\)\?\.focus\(\)\s*\}\}/
  assert.match(page, close)
  const menu = page.slice(page.search(close), page.indexOf('function DropdownItem'))
  const item = page.slice(page.indexOf('function DropdownItem'))
  // Nothing in the menu stops a click on its way to it.
  assert.doesNotMatch(menu + item, /stopPropagation/)
  // Items show keyboard focus, drawn inside them because the menu clips its rounded corners.
  const itemClasses = /const MENU_ITEM =\s*'([^']*)'/.exec(page)?.[1] ?? assert.fail('no MENU_ITEM')
  assert.ok(itemClasses.includes('focus-visible:focus-ring focus-visible:-outline-offset-2'))
  assert.equal(item.match(/\$\{MENU_ITEM\}/g)?.length, 1)
  assert.equal(menu.match(/\$\{MENU_ITEM\}/g)?.length, 2, 'the Docs and migration links')
})

test('the legal page credits every typeface the interface bundles', async () => {
  // The fonts ship inside the app's own bundle, so their licence travels with it.
  const tokens = await read('../../inertia/css/tokens.css')
  const legal = await read('../../inertia/pages/settings/legal.tsx')
  const packages = [...tokens.matchAll(/@import '(@fontsource(?:-variable)?\/[\w-]+)/g)].map(
    ([, name]) => name
  )
  assert.ok(packages.length >= 2, 'the sans and the mono')
  for (const name of new Set(packages)) {
    const metadata = JSON.parse(await read(`../../node_modules/${name}/metadata.json`))
    assert.ok(legal.includes(metadata.family), `${metadata.family} is credited`)
    assert.equal(metadata.license.type, 'OFL-1.1')
  }
  assert.match(legal, /\(SIL Open Font License 1\.1\)/)
})

test("Content Explorer's selects can shrink to a 320px screen", async () => {
  // A select is as wide as its longest option. The language list's longest entry widened the
  // page past 320px until the selects were allowed to shrink.
  const page = await read('../../inertia/pages/settings/zim/remote-explorer.tsx')
  const selects = [...page.matchAll(/<select\b[\s\S]*?className="([^"]*)"/g)].map(
    ([, classes]) => classes
  )
  assert.equal(selects.length, 2, 'the Source and Language selects')
  for (const classes of selects) assert.ok(classes.split(' ').includes('min-w-0'), classes)
})

test('error and status text uses the danger token, not raw red', async () => {
  // text-red-500 and text-red-600 are below 4.5:1 on the theme's surfaces in both themes (the
  // chat's "No models installed" measured 3.9:1 light and 3.0:1 dark). Text takes
  // text-danger-fg, which the contrast matrix checks; a hover colour on an icon button may stay.
  const bareRed = /(?:^|\s)text-red-[56]00(?:\s|$)/
  for (const [file, source] of await sourcesIn('../../inertia/')) {
    for (const [, tag, classes] of source.matchAll(
      /<(p|div|span|label|li)\b[^>]*?className="([^"]*)"/g
    )) {
      assert.doesNotMatch(classes, bareRed, `${file}: <${tag} className="${classes}">`)
    }
  }
})
