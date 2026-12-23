import * as assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'
import ts from 'typescript'

/**
 * Most helpers in inertia/lib/api.ts are wrapped in catchInternal: a failed request shows the
 * generic error toast and then resolves to undefined instead of throwing. A few, such as
 * updateSetting, throw only a refusal and report other failures the same way through
 * reportInternalError. So a page must check such a helper's result before it says the request
 * worked, or a failure ends in a success message as well (a mutation counts undefined as
 * success, and its onError never runs). A helper that throws, or lets axios's rejection through,
 * leaves the failure to the caller's onError or catch. components_failed_requests.spec.ts covers
 * the components.
 */

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8')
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

/** Names of the api.ts helpers that resolve to undefined when the request fails. */
async function helpersThatSwallowFailures(): Promise<Set<string>> {
  const file = parse('api.ts', await read('../../inertia/lib/api.ts'))
  const names = new Set<string>()
  for (const method of findAll(file, ts.isMethodDeclaration)) {
    const body = method.body
    if (!body) continue
    const calls = (name: string) => findAll(body, isCallTo(name)).length > 0
    if (calls('catchInternal') || calls('reportInternalError')) names.add(method.name.getText())
  }
  return names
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

/** Every page of the client, as [path under inertia/pages, parsed source]. */
async function pages(): Promise<Array<[string, ts.SourceFile]>> {
  const dir = '../../inertia/pages/'
  const files = await readdir(new URL(dir, import.meta.url), { recursive: true })
  const parsed = files
    .filter((name) => name.endsWith('.tsx'))
    .map(async (name) => [name, parse(name, await read(dir + name))] as [string, ts.SourceFile])
  return Promise.all(parsed)
}

const where = (file: string, source: ts.SourceFile, node: ts.Node) =>
  `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`

test('a mutation checks the result of a request that cannot throw before it reports success', async () => {
  const swallowing = await helpersThatSwallowFailures()
  assert.ok(
    swallowing.has('updateSetting') && swallowing.has('deleteCustomApp'),
    'the scan finds helpers that report a failure themselves'
  )
  const unchecked: string[] = []
  for (const [file, source] of await pages()) {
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

test('a handler does not report success after a request whose result it ignores', async () => {
  const swallowing = await helpersThatSwallowFailures()
  const unchecked: string[] = []
  for (const [file, source] of await pages()) {
    for (const statement of findAll(source, ts.isExpressionStatement)) {
      // await api.downloadRemoteZimFile(...), its result (undefined on failure) dropped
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

/**
 * Names of the api.ts helpers that can reject instead of resolving to undefined: those that
 * throw a refusal themselves, and those that leave axios's rejection alone, with no try and no
 * call to catchInternal, reportInternalError or serverFailure.
 */
async function helpersThatThrow(): Promise<Set<string>> {
  const file = parse('api.ts', await read('../../inertia/lib/api.ts'))
  const names = new Set<string>()
  for (const method of findAll(file, ts.isMethodDeclaration)) {
    const body = method.body
    if (!body) continue
    // A throw inside catchInternal's callback is caught there; only the method's own throws count.
    const own = findAll(body, ts.isThrowStatement).filter((statement) => {
      for (let node: ts.Node = statement.parent; node !== method; node = node.parent) {
        if (ts.isFunctionLike(node)) return false
      }
      return true
    })
    const calls = (name: string) => findAll(body, isCallTo(name)).length > 0
    const catches =
      calls('catchInternal') ||
      calls('reportInternalError') ||
      calls('serverFailure') ||
      findAll(body, ts.isTryStatement).length > 0
    if (own.length || !catches) names.add(method.name.getText())
  }
  return names
}

/** Whether a rejection of `call` is handled: a try around it, a .catch, or a query's onError. */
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
    // saveSettingsInOrder(settings, (key, value) => api.updateSetting(key, value)) catches a
    // rejection of its callback and returns it as a refusal.
    if (isFunction(current) && isCallTo('saveSettingsInOrder')(parent)) {
      return parent.arguments.includes(current)
    }
    if (ts.isFunctionLike(current)) {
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

test('a page handles the refusal a request helper throws', async () => {
  // updateSetting and the like throw the server's reason for a refusal. Awaited bare in a click
  // handler, a 4xx became an unhandled rejection and the user saw nothing.
  // setupWorldBasemap and the like throw nothing themselves: axios rejects and nothing catches it.
  const throwing = await helpersThatThrow()
  assert.ok(throwing.has('updateSetting'))
  assert.ok(throwing.has('setupWorldBasemap') && throwing.has('listRemoteZimFiles'))
  assert.ok(!throwing.has('deleteCustomApp'), 'a helper wrapped in catchInternal resolves')
  const unhandled: string[] = []
  for (const [file, source] of await pages()) {
    for (const call of findAll(source, ts.isCallExpression)) {
      const helper = apiHelper(call)
      if (helper && throwing.has(helper) && !rejectionHandled(call)) {
        unhandled.push(`${where(file, source, call)} (api.${helper})`)
      }
    }
  }
  assert.deepEqual(unhandled, [], 'a refusal nobody catches')
})
