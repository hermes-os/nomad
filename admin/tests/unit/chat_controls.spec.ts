import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import ts from 'typescript'
import { createServer, type Plugin, type ViteDevServer } from 'vite'

/**
 * The chat window and the AI Assistant settings page: names, colours, focus and target sizes in
 * the markup, rendered for real where the component renders without a running app (Vite's SSR
 * loader compiles the TSX, as in components_ui.spec.ts), and read from the source where it does
 * not.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')

const STUBS: Record<string, string> = {
  '@inertiajs/react': [
    "export const usePage = () => ({ url: '/chat', props: { aiAssistantName: 'Assistant' } })",
    'export const Head = () => null',
    "export const Link = 'a'",
  ].join('\n'),
  // The full-page chat's own markup is under test, not the chat it holds. Vite's alias runs
  // first, so this one is matched by its resolved path.
  'chat': 'export default () => null',
}

const stubFor = (id: string) =>
  id in STUBS ? id : /\/inertia\/components\/chat(?:\/index(?:\.tsx)?)?$/.test(id) ? 'chat' : null

const stubs: Plugin = {
  name: 'chat-controls-stubs',
  enforce: 'pre',
  resolveId: (id) => {
    const stub = stubFor(id)
    return stub ? `\0stub:${stub}` : undefined
  },
  load: (id) => (id.startsWith('\0stub:') ? STUBS[id.slice('\0stub:'.length)] : undefined),
}

const MODULES = {
  ChatInterface: '/inertia/components/chat/ChatInterface.tsx',
  ChatMessageBubble: '/inertia/components/chat/ChatMessageBubble.tsx',
  ChatPage: '/inertia/pages/chat.tsx',
  InfoTooltip: '/inertia/components/InfoTooltip.tsx',
  NotificationContext: '/inertia/context/NotificationContext.ts',
}

const m = {} as Record<keyof typeof MODULES, any>
let vite: ViteDevServer

const h = React.createElement
const render = (element: React.ReactElement) => ReactDOMServer.renderToStaticMarkup(element)

/** The first opening tag of `name` in the markup. */
function openingTag(html: string, name: string): string {
  const found = new RegExp(`<${name}\\b[^>]*>`).exec(html)
  if (!found) throw new Error(`no <${name}> in ${html}`)
  return found[0]
}

const classOf = (tag: string) => /class="([^"]*)"/.exec(tag)?.[1] ?? ''

/** Tailwind's own palette (red-50, gray-800, white/70): fixed colours that ignore the theme. */
const RAW_PALETTE =
  /\b(?:text|bg|border|ring|outline)-(?:red|green|amber|yellow|orange|gray|slate|zinc|stone|neutral|emerald|lime|blue|white|black)(?:-\d{2,3}|\/\d+)?(?=["'\s`])/

const parse = (name: string, source: string) =>
  ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

function findAll<T extends ts.Node>(root: ts.Node, match: (node: ts.Node) => node is T): T[] {
  const found: T[] = []
  const visit = (node: ts.Node) => {
    if (match(node)) found.push(node)
    ts.forEachChild(node, visit)
  }
  visit(root)
  return found
}

/** Calls in `root` whose callee reads `text`, such as `restore` or `updateSettingMutation.mutate`. */
const callsTo = (root: ts.Node, text: string) =>
  findAll(root, ts.isCallExpression).filter((call) => call.expression.getText() === text)

const startVite = () =>
  createServer({
    configFile: false,
    root: fileURLToPath(appRoot),
    cacheDir: join(tmpdir(), 'nomad-chat-controls-vite'),
    logLevel: 'error',
    appType: 'custom',
    plugins: [stubs],
    resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
    esbuild: { jsx: 'automatic' },
    ssr: { noExternal: ['@inertiajs/react'] },
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  })

test.group('Chat: names, colours, focus and targets', (group) => {
  group.setup(async () => {
    vite = await startVite()
    for (const [name, path] of Object.entries(MODULES)) {
      m[name as keyof typeof MODULES] = await vite.ssrLoadModule(path)
    }
    return () => vite.close()
  })

  test('the full-page chat has an h1', ({ assert }) => {
    const html = render(h(m.ChatPage.default, { settings: { chatSuggestionsEnabled: false } }))
    assert.include(html, '<h1 class="sr-only">Assistant</h1>')
  })

  test('the message box is named, not only described by its placeholder', ({ assert }) => {
    const notifications = {
      notifications: [],
      addNotification() {},
      removeNotification() {},
      removeAllNotifications() {},
    }
    const html = render(
      h(
        m.NotificationContext.NotificationContext.Provider,
        { value: notifications },
        h(m.ChatInterface.default, {
          messages: [],
          onSendMessage() {},
          visionCapability: 'unsupported',
          isLoading: false,
        })
      )
    )
    assert.include(openingTag(html, 'textarea'), 'aria-label="Message to Assistant"')
  })

  test('an info button is a 24px target that takes the room of 20px', ({ assert }) => {
    const trigger = classOf(
      openingTag(render(h(m.InfoTooltip.default, { text: 'Help.' })), 'button')
    )
    // 16px icon + 4px padding each side = 24px; -2px margin each side lays it out at 20px.
    assert.include(trigger.split(' '), 'p-1')
    assert.include(trigger.split(' '), '-m-0.5')
    assert.notInclude(trigger.split(' '), 'p-0.5')
  })

  test('a message bubble uses the theme roles, not fixed palette colours', ({ assert }) => {
    const base = { id: '1', timestamp: new Date(0), content: 'Hi' }
    const user = render(h(m.ChatMessageBubble.default, { message: { ...base, role: 'user' } }))
    const thinking = render(
      h(m.ChatMessageBubble.default, {
        message: { ...base, role: 'assistant', isThinking: true, thinking: 'Hmm' },
      })
    )
    const answer = render(
      h(m.ChatMessageBubble.default, {
        message: {
          ...base,
          role: 'assistant',
          content: 'See `x`, [a link](https://example.com) and\n\n```js\ncode\n```\n\n> quoted',
          thinking: 'Done thinking',
          thinkingDuration: 2,
          truncated: true,
          sources: [{ title: 'Doc', date: '2024' }],
        },
        onContinue() {},
      })
    )
    for (const [what, html] of Object.entries({ user, thinking, answer })) {
      assert.notMatch(html, RAW_PALETTE, what)
      assert.notMatch(
        html,
        /\bdesert-|\btext-text-|\bborder-border-|\bsurface-(?:primary|secondary)\b/,
        what
      )
    }
    assert.include(classOf(openingTag(user, 'div')), 'bg-accent text-on-accent')
    // 70% white on the dark theme's accent is 4.1:1; 80% clears 4.5:1.
    assert.include(user, 'text-on-accent/80')
    assert.include(classOf(openingTag(answer, 'div')), 'bg-surface-2 text-ink')
    assert.include(classOf(openingTag(answer, 'code')), 'bg-code-surface text-code-ink')
    assert.include(classOf(openingTag(answer, 'a')), 'text-link')
    assert.include(classOf(openingTag(answer, 'a')), 'focus-visible:focus-ring')
    assert.include(classOf(openingTag(answer, 'button')), 'focus-visible:focus-ring')
    assert.include(thinking, 'bg-warning-bg')
  })

  test('the chat header uses status roles and the phone backdrop shows focus', async ({
    assert,
  }) => {
    const source = await read('inertia/components/chat/index.tsx')
    // A scrim stays black in both themes.
    assert.notMatch(source.replace(/\bbg-black\/\d+\b/g, ''), RAW_PALETTE)
    assert.include(source, "'text-danger-fg bg-danger-bg border border-danger-border'")
    assert.include(source, "'text-success-fg bg-success-bg border border-success-border'")
    const backdrop =
      /<button\b(?:=>|[^>])*aria-label="Close conversation sidebar"(?:=>|[^>])*>/.exec(source)?.[0]
    assert.exists(backdrop)
    // Inset, so the ring is not cut off at the edges of the screen it covers.
    assert.include(backdrop!, 'focus-visible:outline-2')
    assert.include(backdrop!, 'focus-visible:-outline-offset-4')
    assert.include(backdrop!, 'focus-visible:outline-focus-ring')
  })

  test('a conversation in the sidebar shows focus and says which one is open', async ({
    assert,
  }) => {
    const source = await read('inertia/components/chat/ChatSidebar.tsx')
    const session = /<button\b(?:=>|[^>])*key=\{session\.id\}(?:=>|[^>])*>/.exec(source)?.[0]
    assert.exists(session)
    assert.include(session!, 'focus-visible:focus-ring')
    assert.include(session!, 'type="button"')
    assert.match(session!, /aria-current=\{activeSessionId === session\.id \? 'true' : undefined\}/)
  })

  test('chat controls do not fade their focus ring in', async ({ assert }) => {
    for (const file of ['ChatInterface.tsx', 'ChatSidebar.tsx', 'ChatMessageBubble.tsx']) {
      assert.notMatch(await read(`inertia/components/chat/${file}`), /\btransition-colors\b/, file)
    }
  })
})

test.group('AI Assistant settings: a failed save shows the saved value', () => {
  const modelsPage = async () =>
    parse('models.tsx', await read('inertia/pages/settings/models.tsx'))

  test('every switch and select saves through saveSetting', async ({ assert }) => {
    // Setting the state and then mutating left the control on the new value when the save
    // failed or was refused, while the server kept the old one.
    const file = await modelsPage()
    const controls = findAll(file, ts.isJsxSelfClosingElement).filter((element) =>
      ['Switch', 'Select'].includes(element.tagName.getText())
    )
    assert.isAbove(controls.length, 8)
    for (const control of controls) {
      const name = control.attributes.properties
        .find((p) => ts.isJsxAttribute(p) && p.name.getText() === 'label')
        ?.getText()
      const onChange = control.attributes.properties.find(
        (p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === 'onChange'
      )
      assert.exists(onChange, name)
      assert.lengthOf(callsTo(onChange!, 'updateSettingMutation.mutate'), 0, name)
      assert.lengthOf(callsTo(onChange!, 'saveSetting'), 1, name)
    }
  })

  test('saveSetting hands the mutation both outcomes of the save', async ({ assert }) => {
    const file = await modelsPage()
    const saveSetting = findAll(file, ts.isFunctionDeclaration).find(
      (fn) => fn.name?.text === 'saveSetting'
    )
    assert.exists(saveSetting)
    const [mutate] = callsTo(saveSetting!, 'updateSettingMutation.mutate')
    assert.exists(mutate)
    assert.lengthOf(callsTo(mutate, 'saves.start'), 1)
  })

  test('the mutation restores on a refusal and on a failed request', async ({ assert }) => {
    const file = await modelsPage()
    const options = findAll(file, ts.isCallExpression)
      .filter((call) => call.expression.getText() === 'useMutation')
      .map((call) => call.arguments[0])
      .find(
        (arg): arg is ts.ObjectLiteralExpression =>
          ts.isObjectLiteralExpression(arg) && arg.getText().includes('api.updateSetting(')
      )
    assert.exists(options)
    const handler = (name: string) => {
      const found = options!.properties.find(
        (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === name
      )?.initializer
      assert.isTrue(!!found && ts.isArrowFunction(found), name)
      return found as ts.ArrowFunction
    }
    // A refusal throws: onError.
    assert.lengthOf(callsTo(handler('onError'), 'restore'), 1)
    // Any other failure resolves to undefined after api.ts's error toast: onSuccess with no data.
    const noData = findAll(handler('onSuccess'), ts.isIfStatement).find(
      (statement) => statement.expression.getText() === '!data'
    )
    assert.exists(noData)
    assert.lengthOf(callsTo(noData!.thenStatement, 'restore'), 1)
    // A save the server took is the value a later failure goes back to.
    assert.lengthOf(callsTo(handler('onSuccess'), 'confirm'), 1)
    assert.lengthOf(callsTo(noData!.thenStatement, 'confirm'), 0)
  })

  test('deleting a model confirms with the danger button', async ({ assert }) => {
    const source = await read('inertia/pages/settings/models.tsx')
    const modal = /<StyledModal\s+title="Delete Model\?"[\s\S]*?<\/StyledModal>/.exec(source)?.[0]
    assert.exists(modal)
    assert.include(modal!, 'confirmVariant="danger"')
  })
})

test.group('AI Assistant settings: quick saves end on the server value', (group) => {
  let settingSaves: () => {
    start<T>(
      key: string,
      value: T,
      shown: T,
      show: (value: T) => void
    ): { confirm: () => void; restore: () => void }
  }
  let server: ViteDevServer
  group.setup(async () => {
    server = await startVite()
    const models = await server.ssrLoadModule('/inertia/pages/settings/models.tsx')
    settingSaves = models.settingSaves
    return () => server.close()
  })

  /** A switch that starts off and is toggled on, then off, before either save answers. */
  function twoQuickToggles() {
    const saves = settingSaves()
    let shown = false
    const show = (value: boolean) => (shown = value)
    const first = saves.start('chat.suggestionsEnabled', true, shown, show)
    const second = saves.start('chat.suggestionsEnabled', false, shown, show)
    return { saves, show, first, second, shown: () => shown }
  }

  test('both saves fail: the switch shows what the server holds', ({ assert }) => {
    const { first, second, shown } = twoQuickToggles()
    assert.isFalse(shown())
    first.restore()
    assert.isFalse(shown())
    // Restoring to the value shown when the second save was sent put the switch back on.
    second.restore()
    assert.isFalse(shown())
  })

  test('the first save lands, the second fails: the switch shows the first', ({ assert }) => {
    const { first, second, shown } = twoQuickToggles()
    first.confirm()
    second.restore()
    assert.isTrue(shown())
  })

  test('the second save fails before the first lands', ({ assert }) => {
    const { first, second, shown } = twoQuickToggles()
    second.restore()
    assert.isFalse(shown())
    first.confirm()
    assert.isTrue(shown())
  })

  test('an older save does not undo a newer one', ({ assert }) => {
    const { first, second, shown } = twoQuickToggles()
    second.confirm()
    first.restore()
    assert.isFalse(shown())
    const again = twoQuickToggles()
    again.second.confirm()
    again.first.confirm()
    assert.isFalse(again.shown())
  })

  test('a failed click after a failed pair still matches the server', ({ assert }) => {
    const { saves, show, first, second, shown } = twoQuickToggles()
    first.restore()
    second.restore()
    const third = saves.start('chat.suggestionsEnabled', true, shown(), show)
    assert.isTrue(shown())
    third.restore()
    assert.isFalse(shown())
  })

  test('settings are kept apart', ({ assert }) => {
    const saves = settingSaves()
    let rag = true
    let flash = false
    const a = saves.start('rag.enabled', false, rag, (v) => (rag = v))
    const b = saves.start('ai.ollamaFlashAttention', true, flash, (v) => (flash = v))
    a.restore()
    b.confirm()
    assert.isTrue(rag)
    assert.isTrue(flash)
  })
})
