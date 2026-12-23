import { test } from '@japa/runner'
import { readdirSync, readFileSync } from 'node:fs'

import Markdoc, { type Node } from '@markdoc/markdoc'

/**
 * Checks on the bundled guides in admin/docs and the GitHub issue templates: that their lists
 * render as numbered, that they name Settings pages the app still has, and that the FAQ's
 * hardware answer gives the same storage figures as the README.
 */

const docsDir = new URL('../../docs/', import.meta.url)
const docs = readdirSync(docsDir)
  .filter((name) => name.endsWith('.md'))
  .map((name) => ({ name, content: readFileSync(new URL(name, docsDir), 'utf8') }))

function orderedLists(content: string): Node[] {
  const lists: Node[] = []
  for (const node of Markdoc.parse(content).walk()) {
    if (node.type === 'list' && node.attributes.ordered) lists.push(node)
  }
  return lists
}

test.group('Docs | numbered lists', () => {
  for (const { name, content } of docs) {
    test(`docs/${name}: every numbered list starts at 1`, ({ assert }) => {
      // A list that starts later was cut in two by something placed between its steps, such as
      // an image, and its last steps render as a separate list.
      const split = orderedLists(content)
        .filter((list) => (list.attributes.start ?? 1) !== 1)
        .map((list) => `line ${list.lines[0] + 1} starts at ${list.attributes.start}`)
      assert.deepEqual(split, [])
    })

    test(`docs/${name}: steps are numbered in order in the source`, ({ assert }) => {
      // Markdown renumbers a list as it renders it, so a repeated "3." only shows in the
      // source, which is also what the AI Assistant reads from the Knowledge Base.
      const lines = content.split('\n')
      const misnumbered: string[] = []
      for (const list of orderedLists(content)) {
        const start = list.attributes.start ?? 1
        list.children.forEach((item, index) => {
          const line = item.lines[0]
          const marker = /^\s*(\d+)[.)]/.exec(lines[line] ?? '')
          if (marker && Number(marker[1]) !== start + index) {
            misnumbered.push(`line ${line + 1} is ${marker[1]}, expected ${start + index}`)
          }
        })
      }
      assert.deepEqual(misnumbered, [])
    })
  }
})

/**
 * The "Settings → X" targets in a text that name no Settings page. A target matches a page when
 * it is the page's name or the name followed by more words ("System to see ..."), so a retired or
 * misspelled name such as "Update" or "Systems" does not pass for "Updates" or "System".
 */
function unknownSettingsPages(content: string, pages: string[]): string[] {
  return [...content.matchAll(/Settings\s*(?:→|>|›|&gt;)\s*\**([A-Z][\w &]*)/g)]
    .map((match) => match[1].trim())
    .filter((target) => !pages.some((page) => target === page || target.startsWith(page + ' ')))
}

test.group('Docs | Settings page names', () => {
  // The pages Settings lists, as SettingsLayout names them. The AI Assistant's entry carries the
  // name the user gave it; "AI Assistant" is the default.
  const layout = readFileSync(
    new URL('../../inertia/layouts/SettingsLayout.tsx', import.meta.url),
    'utf8'
  )
  const pages = [...layout.matchAll(/name: '([^']+)'/g)].map((match) => match[1])
  pages.push('AI Assistant')

  const templatesDir = new URL('../../../.github/ISSUE_TEMPLATE/', import.meta.url)
  const templates = readdirSync(templatesDir).map((name) => ({
    name: `.github/ISSUE_TEMPLATE/${name}`,
    content: readFileSync(new URL(name, templatesDir), 'utf8'),
  }))
  const sources = [
    ...docs
      .filter(({ name }) => name !== 'release-notes.md')
      .map(({ name, content }) => ({ name: `docs/${name}`, content })),
    ...templates,
  ]

  test('SettingsLayout still lists the pages this check reads', ({ assert }) => {
    assert.includeMembers(pages, ['Content Explorer', 'Updates', 'System', 'About Nomad'])
  })

  test('a name that only starts with a page name is not that page', ({ assert }) => {
    const text = [
      'Open **Settings → Systems**, then Settings > Updatesx, then Settings › Update.',
      'Settings → System to see the disks, and Settings → Content Explorer or Content Manager.',
      'Settings → **Updates**.',
    ].join('\n')
    assert.deepEqual(unknownSettingsPages(text, pages), ['Systems', 'Updatesx', 'Update'])
  })

  for (const { name, content } of sources) {
    test(`${name} names only Settings pages the app has`, ({ assert }) => {
      assert.deepEqual(unknownSettingsPages(content, pages), [])
    })
  }
})

test.group('Docs | FAQ storage figures', () => {
  const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8')
  const faq = docs.find(({ name }) => name === 'faq.md')!.content
  const hardware = faq.split('### What hardware do I need?')[1].split('\n### ')[0]

  // The README's minimum and AI specs: "Storage: At least 5 GB free disk space" and so on.
  const readmeFigures = [...readme.matchAll(/^- Storage: At least (\d+) ?GB/gm)].map((m) => m[1])

  test('the README still gives a minimum and an AI storage figure', ({ assert }) => {
    assert.lengthOf(readmeFigures, 2)
  })

  test("the FAQ's hardware answer gives the README's storage figures", ({ assert }) => {
    for (const figure of readmeFigures) {
      assert.match(hardware, new RegExp(`\\b${figure} ?GB\\b`), `missing ${figure}GB`)
    }
  })

  test("the FAQ's hardware answer calls no other figure a minimum", ({ assert }) => {
    const minimums = [...hardware.matchAll(/(\d+) ?[GT]B minimum|minimum (?:of )?(\d+) ?[GT]B/gi)]
      .map((match) => match[1] ?? match[2])
      .filter((figure) => figure !== readmeFigures[0])
    assert.deepEqual(minimums, [])
  })
})

test.group('Docs | Knowledge Base', () => {
  test('no guide asks the user to upload Nomad documentation', ({ assert }) => {
    // RagService.discoverNomadDocs adds the bundled docs when the AI Assistant is installed.
    const asks = docs
      .filter(({ name }) => name !== 'release-notes.md')
      .filter(({ content }) =>
        /uploaded Nomad documentation|upload(?:ing)? Nomad('s)? doc/i.test(content)
      )
      .map(({ name }) => name)
    assert.deepEqual(asks, [])
  })
})

test.group('Docs | Easy Setup step names', () => {
  // The wizard's step names, from STEP_LABELS in the Easy Setup page.
  const wizard = readFileSync(
    new URL('../../inertia/pages/easy-setup/index.tsx', import.meta.url),
    'utf8'
  )
  const labelsBlock = /const STEP_LABELS[^{]*\{([^}]*)\}/.exec(wizard)?.[1] ?? ''
  const labels = new Map(
    [...labelsBlock.matchAll(/(\d+): '([^']+)'/g)].map((match) => [match[1], match[2]])
  )

  test('the Easy Setup page still names its first step', ({ assert }) => {
    assert.equal(labels.get('1'), 'Apps')
  })

  test('screenshot captions name each Easy Setup step as the wizard does', ({ assert }) => {
    // Screen readers read these captions, so a retired step name misleads as much as a link.
    const wrong = docs
      .filter(({ name }) => name !== 'release-notes.md')
      .flatMap(({ name, content }) =>
        [...content.matchAll(/!\[Easy Setup Wizard — Step (\d+): ([^\]]+)\]/g)]
          .filter((match) => labels.get(match[1]) !== match[2].trim())
          .map((match) => `${name}: Step ${match[1]}: ${match[2]}`)
      )
    assert.deepEqual(wrong, [])
  })
})

test.group('Docs | automatic updates', () => {
  const guides = docs.filter(({ name }) => name !== 'release-notes.md')
  const paragraphs = guides.flatMap(({ name, content }) =>
    content.split(/\n\s*\n/).map((text) => ({ name, text }))
  )

  test('every mention of the per-app auto-update switch limits it to catalog apps', ({
    assert,
  }) => {
    // The Manage menu hides the switch for custom apps (`!service.is_custom`), so a guide that
    // offers it to every app promises a control a custom app does not have.
    const unqualified = paragraphs
      .filter(({ text }) => /per-app (?:toggle|switch)/i.test(text))
      .filter(({ text }) => !/catalog apps|custom apps/i.test(text))
      .map(({ name, text }) => `${name}: ${text.slice(0, 60)}`)
    assert.deepEqual(unqualified, [])
  })

  test('the content data cap is described as optional', ({ assert }) => {
    // ContentAutoUpdateService reads an unset cap as 0, which means no cap.
    const capped = paragraphs
      .filter(({ text }) => /data cap/i.test(text))
      .filter(({ text }) => !/optional|none by default|unlimited/i.test(text))
      .map(({ name, text }) => `${name}: ${text.slice(0, 60)}`)
    assert.deepEqual(capped, [])
  })

  test("the FAQ's failed-update steps say each thing once", ({ assert }) => {
    const faq = guides.find(({ name }) => name === 'faq.md')!.content
    const section = faq.split('### What happens if an update fails?')[1].split('\n### ')[0]
    const retries = section.split('\n').filter((line) => /^\d+\.\s.*\bagain\b/i.test(line))
    assert.isAtMost(retries.length, 1, retries.join(' | '))
  })
})

test.group('Docs | custom apps', () => {
  test('the guide does not promise a custom app a Docs item', async ({ assert }) => {
    // getSupplyDepotDocLink returns null for any app without a section, which is every custom
    // app, and the Manage menu then leaves out Docs.
    const { getSupplyDepotDocLink } = await import('../../constants/supply_depot_docs.js')
    assert.isNull(getSupplyDepotDocLink('my-custom-app'))

    const guide = docs.find(({ name }) => name === 'supply-depot-apps.md')!.content
    const section = guide.split('## Bringing your own app')[1].split('\n## ')[0]
    const sameMenu = section
      .split(/\n\s*\n/)
      .filter((text) => /same \*\*Manage\*\* menu/.test(text))
      .filter((text) => !/without Docs|no Docs/.test(text))
    assert.deepEqual(sameMenu, [])
  })
})
