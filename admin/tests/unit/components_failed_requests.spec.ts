import { test } from '@japa/runner'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import ts from 'typescript'
import { createServer, type Plugin, type ViteDevServer } from 'vite'

/**
 * Most helpers in inertia/lib/api.ts are wrapped in catchInternal: a failed request shows the
 * generic error toast and resolves to undefined instead of throwing. updateSetting and a few
 * others throw only a refusal, with the server's reason, and report any other failure the same
 * way. So a component must check such a result before it says the request worked, and catch a
 * refusal. These are the rules pages_failed_requests.spec.ts holds the pages to, for the
 * components, followed by the chat's Knowledge Base controls rendered for real.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')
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

function isCallTo(name: string) {
  return (node: ts.Node): node is ts.CallExpression =>
    ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name
}

const isFunction = (node?: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression =>
  !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node))

/** The api.ts helpers that resolve to undefined when the request fails, and those that throw. */
async function apiHelpers() {
  const file = parse('api.ts', await read('inertia/lib/api.ts'))
  const swallowing = new Set<string>()
  const throwing = new Set<string>()
  for (const method of findAll(file, ts.isMethodDeclaration)) {
    const body = method.body
    if (!body) continue
    const name = method.name.getText()
    const calls = (callee: string) => findAll(body, isCallTo(callee)).length > 0
    if (calls('catchInternal') || calls('reportInternalError')) swallowing.add(name)
    // A throw inside catchInternal's callback is caught there; only the method's own throws count.
    const own = findAll(body, ts.isThrowStatement).filter((statement) => {
      for (let node: ts.Node = statement.parent; node !== method; node = node.parent) {
        if (ts.isFunctionLike(node)) return false
      }
      return true
    })
    // A helper with no try and no catchInternal, reportInternalError or serverFailure lets
    // axios's rejection through, as setupWorldBasemap does.
    const catches =
      calls('catchInternal') ||
      calls('reportInternalError') ||
      calls('serverFailure') ||
      findAll(body, ts.isTryStatement).length > 0
    if (own.length || !catches) throwing.add(name)
  }
  return { swallowing, throwing }
}

/** `api.<helper>(...)`, awaited or not: the helper's name. */
function apiHelper(node?: ts.Node): string | null {
  if (node && ts.isAwaitExpression(node)) node = node.expression
  if (
    node &&
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.expression.getText() === 'api'
  ) {
    return node.expression.name.text
  }
  return null
}

/** The helper whose result a mutation function hands on unchecked. */
function returnedHelper(fn: ts.ArrowFunction | ts.FunctionExpression): string | null {
  if (!ts.isBlock(fn.body)) return apiHelper(fn.body)
  const returned = fn.body.statements.filter(ts.isReturnStatement)
  return returned.map((statement) => apiHelper(statement.expression)).find(Boolean) ?? null
}

/** `addNotification({ type: 'success', ... })` */
function isSuccessMessage(node: ts.Node): node is ts.CallExpression {
  if (!isCallTo('addNotification')(node)) return false
  const options = node.arguments[0]
  return (
    !!options &&
    ts.isObjectLiteralExpression(options) &&
    options.properties.some(
      (property) =>
        ts.isPropertyAssignment(property) &&
        property.name.getText() === 'type' &&
        ts.isStringLiteral(property.initializer) &&
        property.initializer.text === 'success'
    )
  )
}

const mentions = (node: ts.Node, name: string) =>
  findAll(node, ts.isIdentifier).some((identifier) => identifier.text === name)

const returns = (statement: ts.Statement) =>
  ts.isReturnStatement(statement) ||
  (ts.isBlock(statement) && statement.statements.some(ts.isReturnStatement))

/** Whether `node` runs only after `name`, the request's result, has been checked. */
function runsAfterChecking(node: ts.Node, name: string, scope: ts.Node): boolean {
  for (let current = node; current !== scope; current = current.parent) {
    const parent = current.parent
    // if (data) addNotification(...)
    const insideCheck = ts.isIfStatement(parent) && parent.thenStatement === current
    if (insideCheck && mentions(parent.expression, name)) return true
    // if (!data) return
    if (ts.isBlock(parent)) {
      const earlier = parent.statements.slice(0, parent.statements.indexOf(current as ts.Statement))
      const checked = earlier.some(
        (statement) =>
          ts.isIfStatement(statement) &&
          mentions(statement.expression, name) &&
          returns(statement.thenStatement)
      )
      if (checked) return true
    }
  }
  return false
}

/**
 * Whether a rejection of `call` is handled: a try around it, a .catch, a mutation's onError, a
 * query, or saveSettingsInOrder, which turns a refusal into its 'refused' result.
 */
function rejectionHandled(call: ts.CallExpression): boolean {
  let node: ts.Node = call
  while (ts.isAwaitExpression(node.parent) || ts.isParenthesizedExpression(node.parent)) {
    node = node.parent
  }
  // api.x(...).catch(...)
  const chained = node.parent
  if (ts.isPropertyAccessExpression(chained) && chained.name.text === 'catch') return true
  for (let current: ts.Node = node; current.parent; current = current.parent) {
    const parent = current.parent
    if (ts.isTryStatement(parent) && parent.tryBlock === current && parent.catchClause) return true
    if (ts.isFunctionLike(current)) {
      if (isCallTo('saveSettingsInOrder')(parent)) return true
      // mutationFn: () => api.x(...): React Query catches the rejection and hands it to onError.
      const option = ts.isPropertyAssignment(parent) ? parent.name.getText() : ''
      if (option !== 'mutationFn' && option !== 'queryFn') return false
      const options = parent.parent
      return (
        option === 'queryFn' ||
        (ts.isObjectLiteralExpression(options) &&
          options.properties.some((property) => property.name?.getText() === 'onError'))
      )
    }
  }
  return false
}

/** Every component module, as [path under inertia/components, parsed source]. */
async function components(): Promise<Array<[string, ts.SourceFile]>> {
  const dir = 'inertia/components/'
  const files = await readdir(new URL(dir, appRoot), { recursive: true })
  const parsed = files
    .filter((name) => /\.tsx?$/.test(name))
    .map(async (name) => [name, parse(name, await read(dir + name))] as [string, ts.SourceFile])
  return Promise.all(parsed)
}

const where = (file: string, source: ts.SourceFile, node: ts.Node) =>
  `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`

test.group('Components: success only after a request that worked', (group) => {
  // Each test parses every component with the TypeScript compiler, which can take longer than
  // Japa's default 2 s on a busy machine.
  group.each.timeout(30_000)

  test('a mutation checks the result of a request that cannot throw before it reports success', async ({
    assert,
  }) => {
    const { swallowing } = await apiHelpers()
    const unchecked: string[] = []
    for (const [file, source] of await components()) {
      for (const call of findAll(source, isCallTo('useMutation'))) {
        const options = call.arguments[0]
        if (!options || !ts.isObjectLiteralExpression(options)) continue
        const option = (name: string) =>
          options.properties.find(
            (property): property is ts.PropertyAssignment =>
              ts.isPropertyAssignment(property) && property.name.getText() === name
          )?.initializer
        const mutationFn = option('mutationFn')
        const helper = isFunction(mutationFn) ? returnedHelper(mutationFn) : null
        const onSuccess = option('onSuccess')
        if (!helper || !swallowing.has(helper) || !isFunction(onSuccess)) continue

        const data = onSuccess.parameters[0]?.name.getText()
        for (const message of findAll(onSuccess.body, isSuccessMessage)) {
          if (!data || !runsAfterChecking(message, data, onSuccess)) {
            unchecked.push(`${where(file, source, message)} (api.${helper})`)
          }
        }
      }
    }
    assert.deepEqual(unchecked, [], 'success reported without checking the result')
  })

  test('a handler does not report success after a request whose result it ignores', async ({
    assert,
  }) => {
    const { swallowing } = await apiHelpers()
    const unchecked: string[] = []
    for (const [file, source] of await components()) {
      for (const statement of findAll(source, ts.isExpressionStatement)) {
        // await api.installCreatorPack(...), its result (undefined on failure) dropped
        const helper = ts.isAwaitExpression(statement.expression) && apiHelper(statement.expression)
        if (!helper || !swallowing.has(helper) || !ts.isBlock(statement.parent)) continue
        const siblings = statement.parent.statements
        const later = siblings.slice(siblings.indexOf(statement) + 1)
        for (const message of later.flatMap((node) => findAll(node, isSuccessMessage))) {
          unchecked.push(`${where(file, source, message)} (api.${helper})`)
        }
      }
    }
    assert.deepEqual(unchecked, [], 'success reported after a request whose result is ignored')
  })

  test('a component handles the refusal a request helper throws', async ({ assert }) => {
    // Called bare, as the chat once remembered its model, a 4xx became an unhandled rejection.
    const { throwing } = await apiHelpers()
    assert.isTrue(throwing.has('updateSetting'))
    const unhandled: string[] = []
    for (const [file, source] of await components()) {
      for (const call of findAll(source, ts.isCallExpression)) {
        const helper = apiHelper(call)
        if (helper && throwing.has(helper) && !rejectionHandled(call)) {
          unhandled.push(`${where(file, source, call)} (api.${helper})`)
        }
      }
    }
    assert.deepEqual(unhandled, [], 'a refusal nobody catches')
  })
})

/*
 * The chat's Knowledge Base controls, rendered for real as in components_auto_update.spec.ts.
 * The API client answers per test; StyledButton and Switch hand the test their handlers, and
 * the chat's sidebar and transcript render nothing. Static rendering runs no effects, so the
 * handlers act on the state of the first render.
 */

type Answer = (name: string, args: unknown[]) => unknown
type Captured = { answer: Answer; calls: string[]; buttons: any[]; switches: any[] }

const shared = globalThis as typeof globalThis & { __failedRequestsSpec: Captured }
shared.__failedRequestsSpec = { answer: () => undefined, calls: [], buttons: [], switches: [] }

/** Replacement modules, by the file they replace or the package they stand for. */
const STUBS: Record<string, string> = {
  '/inertia/lib/api.ts': [
    'const spec = () => globalThis.__failedRequestsSpec',
    'export default new Proxy({}, {',
    '  get: (_, name) => async (...args) => {',
    '    spec().calls.push(name)',
    '    return spec().answer(name, args)',
    '  },',
    '})',
  ].join('\n'),
  '/inertia/components/StyledButton.tsx':
    'export default function StyledButton(props) { globalThis.__failedRequestsSpec.buttons.push(props); return null }',
  '/inertia/components/inputs/Switch.tsx':
    'export default function Switch(props) { globalThis.__failedRequestsSpec.switches.push(props); return null }',
  '/inertia/components/chat/ChatSidebar.tsx':
    'export default function ChatSidebar() { return null }',
  '/inertia/components/chat/ChatInterface.tsx':
    'export default function ChatInterface() { return null }',
  '/inertia/components/file-uploader/index.tsx':
    'export default function FileUploader() { return null }',
  '@inertiajs/react':
    "export const usePage = () => ({ props: { aiAssistantName: 'Assistant' } })\nexport const router = {}",
  // Headless UI renders a dialog into a portal, which static rendering skips; these render the
  // Knowledge Base window's dialog parts in place.
  '@headlessui/react': [
    "import { createElement, Fragment } from 'react'",
    'const inPlace = (props) => createElement(Fragment, null, props.children)',
    'export const Dialog = inPlace',
    'export const DialogPanel = inPlace',
    'export const DialogTitle = inPlace',
    'export const DialogBackdrop = () => null',
    'export const Portal = inPlace',
  ].join('\n'),
}

// Local files are matched after resolution, so `~/` imports and relative ones both get the stub;
// the package is matched by name and kept out of Vite's externals.
const stubs: Plugin = {
  name: 'components-failed-requests-stubs',
  enforce: 'pre',
  async resolveId(id, importer, options) {
    if (id.startsWith('\0')) return
    if (id in STUBS) return `\0stub:${id}`
    const resolved = await this.resolve(id, importer, { ...options, skipSelf: true })
    const file = resolved?.id.split('?')[0] ?? ''
    const stub = Object.keys(STUBS).find((path) => path.startsWith('/') && file.endsWith(path))
    return stub ? `\0stub:${stub}` : undefined
  },
  load: (id) => (id.startsWith('\0stub:') ? STUBS[id.slice('\0stub:'.length)] : undefined),
}

const MODULES = {
  Banner: '/inertia/components/chat/KbPolicyPromptBanner.tsx',
  Chat: '/inertia/components/chat/index.tsx',
  KnowledgeBase: '/inertia/components/chat/KnowledgeBaseModal.tsx',
  ModalContext: '/inertia/context/ModalContext.ts',
  NotificationContext: '/inertia/context/NotificationContext.ts',
}
const m = {} as Record<keyof typeof MODULES, any>
let vite: ViteDevServer
const clients: QueryClient[] = []
const h = React.createElement

/**
 * Renders `component` with `seed` in its query cache and `answer` behind every api.ts helper.
 * Returns the toasts it shows, the helpers it calls, the cache, and a way to wait until its
 * mutations and their callbacks have finished.
 */
function mount(component: unknown, seed: Array<[unknown[], unknown]>, answer: Answer) {
  const client = new QueryClient()
  clients.push(client)
  for (const [key, data] of seed) client.setQueryData(key, data)
  const toasts: Array<{ type: string; message: string }> = []
  const notifications = {
    notifications: [],
    addNotification: (toast: { type: string; message: string }) => toasts.push(toast),
    removeNotification() {},
    removeAllNotifications() {},
  }
  const modals = {
    openModal() {},
    closeModal() {},
    closeAllModals() {},
    _getCurrentModals: () => ({}),
  }
  const captured: Captured = { answer, calls: [], buttons: [], switches: [] }
  shared.__failedRequestsSpec = captured
  ReactDOMServer.renderToStaticMarkup(
    h(
      m.NotificationContext.NotificationContext.Provider,
      { value: notifications },
      h(
        m.ModalContext.ModalContext.Provider,
        { value: modals },
        h(QueryClientProvider, { client }, h(component as React.FC))
      )
    )
  )
  return {
    toasts,
    calls: captured.calls,
    client,
    button: (label: string) =>
      captured.buttons.find((props) => props.children === label) ?? notRendered(label),
    switch: (id: string) => captured.switches.find((props) => props.id === id) ?? notRendered(id),
    settle: async () => {
      for (let tick = 0; tick < 50 && (client.isMutating() > 0 || tick < 2); tick++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    },
  }
}

function notRendered(what: string): never {
  throw new Error(`not rendered: ${what}`)
}

const stored = { success: true, message: 'Setting updated successfully' }
const prompting: Array<[unknown[], unknown]> = [
  [['kbPolicyPromptState'], { shouldPrompt: true, hasContent: true, totalFiles: 3 }],
]

test.group('Components: the chat after a failed request', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-components-failed-requests-vite'),
      logLevel: 'error',
      appType: 'custom',
      plugins: [stubs],
      resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
      esbuild: { jsx: 'automatic' },
      ssr: { noExternal: ['@inertiajs/react', '@headlessui/react'] },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    for (const [name, path] of Object.entries(MODULES)) {
      m[name as keyof typeof MODULES] = await vite.ssrLoadModule(path)
    }
    return () => vite.close()
  })
  group.each.teardown(() => clients.splice(0).forEach((client) => client.clear()))

  test('Index existing content says indexing starts only once both requests worked', async ({
    assert,
  }) => {
    const started = 'Assistant will index your existing content.'
    const cases: Array<[string, Answer, string[], Array<[string, string]>]> = [
      // The policy was not saved: api.ts has shown the error, and nothing is synced.
      ['policy failed', () => undefined, ['updateSetting'], []],
      // Saved, but the sync failed.
      [
        'sync failed',
        (name) => (name === 'updateSetting' ? stored : undefined),
        ['updateSetting', 'syncRAGStorage'],
        [],
      ],
      // The sync ran and reported its own failure.
      [
        'sync refused',
        (name) =>
          name === 'updateSetting'
            ? stored
            : { success: false, message: 'Error scanning and syncing knowledge base' },
        ['updateSetting', 'syncRAGStorage'],
        [['error', 'Error scanning and syncing knowledge base']],
      ],
      [
        'both worked',
        (name) => (name === 'updateSetting' ? stored : { success: true, message: 'Synced' }),
        ['updateSetting', 'syncRAGStorage'],
        [['success', started]],
      ],
    ]
    for (const [name, answer, calls, toasts] of cases) {
      const banner = mount(m.Banner.default, prompting, answer)
      banner.button('Index existing content').onClick()
      await banner.settle()
      assert.deepEqual(banner.calls, calls, name)
      assert.deepEqual(
        banner.toasts.map((toast) => [toast.type, toast.message.split(' You can')[0]]),
        toasts,
        name
      )
    }
  })

  test('Maybe later confirms only a choice the server stored', async ({ assert }) => {
    const failed = mount(m.Banner.default, prompting, () => undefined)
    failed.button('Maybe later').onClick()
    await failed.settle()
    assert.deepEqual(failed.calls, ['updateSetting'])
    assert.deepEqual(failed.toasts, [])

    const saved = mount(m.Banner.default, prompting, () => stored)
    saved.button('Maybe later').onClick()
    await saved.settle()
    assert.deepEqual(
      saved.toasts.map((toast) => toast.type),
      ['success']
    )
  })

  test('a refused Knowledge Base switch flips back and says why', async ({ assert }) => {
    const key = ['system-setting', 'rag.enabled']
    const reason = 'Value must be a boolean.'
    const chat = mount(
      (props: object) => h(m.Chat.default, { ...props, enabled: true }),
      [[key, { key: 'rag.enabled', value: true }]],
      (name) => (name === 'updateSetting' ? Promise.reject(new Error(reason)) : undefined)
    )
    chat.switch('chat-rag-toggle').onChange(false)
    await chat.settle()
    assert.deepEqual(chat.client.getQueryData(key), { key: 'rag.enabled', value: true })
    assert.deepEqual(chat.toasts, [
      { type: 'error', message: `Could not change the Knowledge Base setting. ${reason}` },
    ])
  })

  test('Start Qdrant says why a start failed instead of waiting for it', async ({ assert }) => {
    const KnowledgeBase = () =>
      h(m.KnowledgeBase.default as React.FC<{ onClose: () => void }>, { onClose() {} })
    const offline: Array<[unknown[], unknown]> = [[['qdrantHealth'], { online: false }]]
    const refusal = 'Service nomad_qdrant not found'
    // affectService answers 200 with { success: false } for a start the server refused, and
    // undefined, with no toast of its own, for any other failure.
    const cases: Array<[string, unknown, string[]]> = [
      ['refused', { success: false, message: refusal }, [refusal]],
      ['failed', undefined, ['Failed to start Qdrant.']],
      ['started', { success: true, message: 'Service nomad_qdrant started successfully' }, []],
    ]
    for (const [name, answer, toasts] of cases) {
      const modal = mount(KnowledgeBase, offline, (helper) =>
        helper === 'affectService' ? answer : undefined
      )
      modal.button('Start Qdrant').onClick()
      await modal.settle()
      assert.include(modal.calls, 'affectService', name)
      assert.deepEqual(
        modal.toasts.map((toast) => toast.message),
        toasts,
        name
      )
    }
  })
})
