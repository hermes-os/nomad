import { test } from '@japa/runner'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type Plugin, type ViteDevServer } from 'vite'

/**
 * useMapMarkers deleted a pin from the map whatever the server answered, so a pin the server
 * kept looked deleted until the next reload brought it back. The hook runs on a minimal stand-in
 * for React's hooks (state slots, effects run once), with the API client answering per test.
 */

type Spec = {
  answer: (name: string, args: unknown[]) => unknown
  calls: string[]
  slots: unknown[]
  cursor: number
  effects: Array<() => void>
}
const shared = globalThis as typeof globalThis & { __depotMarkersSpec: Spec }

const STUBS: Record<string, string> = {
  '/inertia/lib/api.ts': [
    'const spec = () => globalThis.__depotMarkersSpec',
    'export default new Proxy({}, {',
    '  get: (_, name) => async (...args) => {',
    '    spec().calls.push(name)',
    '    return spec().answer(name, args)',
    '  },',
    '})',
  ].join('\n'),
  'react': [
    'const spec = () => globalThis.__depotMarkersSpec',
    'export function useState(initial) {',
    '  const s = spec()',
    '  const slot = s.cursor++',
    '  if (!(slot in s.slots)) s.slots[slot] = initial',
    '  const set = (next) => { s.slots[slot] = typeof next === "function" ? next(s.slots[slot]) : next }',
    '  return [s.slots[slot], set]',
    '}',
    'export function useEffect(effect) { spec().effects.push(effect) }',
    'export function useCallback(callback) { return callback }',
  ].join('\n'),
}

const stubs: Plugin = {
  name: 'depot-map-markers-stubs',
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

const pin = (id: number) => ({
  id,
  name: `Pin ${id}`,
  longitude: 10,
  latitude: 20,
  color: 'orange',
  created_at: '2026-01-01T00:00:00Z',
})

let vite: ViteDevServer
let useMapMarkers: () => any

/** Mounts the hook with two pins loaded; render() reads its current state. */
async function mount(answer: Spec['answer']) {
  const spec: Spec = { answer, calls: [], slots: [], cursor: 0, effects: [] }
  shared.__depotMarkersSpec = spec
  const render = () => {
    spec.cursor = 0
    return useMapMarkers()
  }
  render()
  spec.effects.splice(0).forEach((effect) => effect())
  await new Promise((resolve) => setTimeout(resolve, 0))
  return { spec, render }
}

test.group('Map pins: delete', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(new URL('../../', import.meta.url)),
      cacheDir: join(tmpdir(), 'nomad-depot-map-markers-vite'),
      logLevel: 'error',
      appType: 'custom',
      plugins: [stubs],
      // Kept out of Vite's externals, so the stand-in replaces the package.
      ssr: { noExternal: ['react'] },
      resolve: { alias: { '~/': fileURLToPath(new URL('../../inertia/', import.meta.url)) } },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    const hook = await vite.ssrLoadModule('/inertia/hooks/useMapMarkers.ts')
    useMapMarkers = hook.useMapMarkers
    return () => vite.close()
  })

  test('a pin the server did not delete stays on the map', async ({ assert }) => {
    const { spec, render } = await mount((name) =>
      name === 'listMapMarkers' ? [pin(1), pin(2)] : undefined
    )
    assert.lengthOf(render().markers, 2)

    assert.isFalse(await render().deleteMarker(1))
    assert.deepEqual(spec.calls, ['listMapMarkers', 'deleteMapMarker'])
    assert.deepEqual(
      render().markers.map((marker: { id: number }) => marker.id),
      [1, 2]
    )
  })

  test('a deleted pin leaves the map', async ({ assert }) => {
    const { render } = await mount((name) =>
      name === 'listMapMarkers' ? [pin(1), pin(2)] : name === 'deleteMapMarker' ? true : undefined
    )
    assert.isTrue(await render().deleteMarker(1))
    assert.deepEqual(
      render().markers.map((marker: { id: number }) => marker.id),
      [2]
    )
  })
})
