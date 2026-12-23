import { test } from '@japa/runner'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import ReactDOMServer from 'react-dom/server'
import { createServer, type Plugin, type ViteDevServer } from 'vite'

import {
  refusalToast,
  saveSettingsInOrder,
} from '../../inertia/components/updates/save_settings.js'

/**
 * The automatic update sections of Settings > Update. api.updateSetting throws the server's
 * reason when it refuses a value and resolves undefined for any other failure, after its own
 * error toast. A schedule save stops at the first failure, and no success toast follows one.
 *
 * The sections are rendered for real, as in components_ui.spec.ts, with three modules replaced:
 * the API client (answers set per test), and Switch and StyledButton, which hand the test their
 * handlers. Static rendering runs no effects, so the fields keep their initial values.
 */

type Answer = (key: string, value: unknown) => Promise<unknown>
type Captured = { answer: Answer; calls: string[]; switches: any[]; buttons: any[] }

const shared = globalThis as typeof globalThis & { __autoUpdateSpec: Captured }
shared.__autoUpdateSpec = { answer: async () => undefined, calls: [], switches: [], buttons: [] }

/** Replacement modules, by the file they replace. */
const STUBS: Record<string, string> = {
  '/inertia/lib/api.ts': [
    'const spec = () => globalThis.__autoUpdateSpec',
    'export default {',
    '  updateSetting(key, value) { spec().calls.push(key); return spec().answer(key, value) },',
    '  getAutoUpdateStatus: async () => undefined,',
    '  getContentAutoUpdateStatus: async () => undefined,',
    '  getAppAutoUpdateStatus: async () => undefined,',
    '}',
  ].join('\n'),
  '/inertia/components/inputs/Switch.tsx':
    'export default function Switch(props) { globalThis.__autoUpdateSpec.switches.push(props); return null }',
  '/inertia/components/StyledButton.tsx':
    'export default function StyledButton(props) { globalThis.__autoUpdateSpec.buttons.push(props); return null }',
}

// Matched after resolution, so `~/` imports and relative ones both get the stub.
const stubs: Plugin = {
  name: 'components-auto-update-stubs',
  enforce: 'pre',
  async resolveId(id, importer, options) {
    if (id.startsWith('\0')) return
    const resolved = await this.resolve(id, importer, { ...options, skipSelf: true })
    const file = resolved?.id.split('?')[0] ?? ''
    const stub = Object.keys(STUBS).find((path) => file.endsWith(path))
    return stub ? `\0stub:${stub}` : undefined
  },
  load: (id) => (id.startsWith('\0stub:') ? STUBS[id.slice('\0stub:'.length)] : undefined),
}

const appRoot = new URL('../../', import.meta.url)
const MODULES = {
  Core: '/inertia/components/updates/CoreAutoUpdateSection.tsx',
  Content: '/inertia/components/updates/ContentAutoUpdateSection.tsx',
  App: '/inertia/components/updates/AppAutoUpdateSection.tsx',
  NotificationContext: '/inertia/context/NotificationContext.ts',
}
const m = {} as Record<keyof typeof MODULES, any>
let vite: ViteDevServer
const clients: QueryClient[] = []

const h = React.createElement
const refused = (reason: string) => () => Promise.reject(new Error(reason))
const stored = async () => ({ success: true, message: 'Setting updated successfully' })

const schedule = { enabled: true, windowStart: '02:00', windowEnd: '05:00', cooloffHours: 72 }
const SECTIONS = {
  Core: {
    queryKey: ['auto-update-status'],
    status: {
      ...schedule,
      currentVersion: '1.0.0',
      withinWindow: false,
      eligibleTarget: null,
      lastAttemptAt: null,
      lastResult: null,
      lastError: null,
      consecutiveFailures: 0,
      autoDisabledReason: null,
    },
  },
  Content: {
    queryKey: ['content-auto-update-status'],
    status: {
      ...schedule,
      maxBytesPerWindow: 0,
      withinWindow: false,
      windowBytesUsed: 0,
      lastAttemptAt: null,
      lastResult: null,
      lastError: null,
      autoDisabledReason: null,
      resources: [],
    },
  },
  App: {
    queryKey: ['app-auto-update-status'],
    status: { ...schedule, withinWindow: false, lastAttemptAt: null, lastResult: null, apps: [] },
  },
}

/**
 * Renders a section with its status loaded and `answer` behind api.updateSetting. Returns the
 * toasts it shows, the settings it saves, and its toggle and Save Schedule handlers.
 */
function mount(name: keyof typeof SECTIONS, answer: Answer) {
  const { queryKey, status } = SECTIONS[name]
  const client = new QueryClient()
  clients.push(client)
  client.setQueryData(queryKey, status)
  const toasts: Array<{ type: string; message: string }> = []
  const notifications = {
    notifications: [],
    addNotification: (toast: { type: string; message: string }) => toasts.push(toast),
    removeNotification() {},
    removeAllNotifications() {},
  }
  const captured: Captured = { answer, calls: [], switches: [], buttons: [] }
  shared.__autoUpdateSpec = captured
  ReactDOMServer.renderToStaticMarkup(
    h(
      m.NotificationContext.NotificationContext.Provider,
      { value: notifications },
      h(QueryClientProvider, { client }, h(m[name].default))
    )
  )
  const save = captured.buttons.find((props) => props.children === 'Save Schedule')?.onClick
  return {
    toasts,
    calls: captured.calls,
    save: async () => save(),
    /** Flips the section's switch and waits for the mutation and its callbacks to finish. */
    toggle: async (value: boolean) => {
      captured.switches[0].onChange(value)
      for (let tick = 0; tick < 50 && (client.isMutating() > 0 || tick < 2); tick++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    },
  }
}

test.group('Automatic updates: saving a group of settings', () => {
  test('saves every setting in order', async ({ assert }) => {
    const calls: string[] = []
    const result = await saveSettingsInOrder(
      [
        ['a', 1],
        ['b', 2],
      ],
      async (key) => {
        calls.push(key)
        return { success: true }
      }
    )
    assert.deepEqual(result, { status: 'saved' })
    assert.deepEqual(calls, ['a', 'b'])
  })

  test('stops at a refused value and keeps the reason', async ({ assert }) => {
    const calls: string[] = []
    const result = await saveSettingsInOrder(
      [
        ['a', 1],
        ['b', 2],
        ['c', 3],
      ],
      async (key) => {
        calls.push(key)
        if (key === 'b') throw new Error(' Cool-off must be a whole number of hours. ')
        return { success: true }
      }
    )
    assert.deepEqual(result, {
      status: 'refused',
      reason: 'Cool-off must be a whole number of hours.',
    })
    assert.deepEqual(calls, ['a', 'b'])
  })

  test('stops at a failure api.ts has already reported', async ({ assert }) => {
    const calls: string[] = []
    const result = await saveSettingsInOrder(
      [
        ['a', 1],
        ['b', 2],
      ],
      async (key) => {
        calls.push(key)
        return undefined
      }
    )
    assert.deepEqual(result, { status: 'failed' })
    assert.deepEqual(calls, ['a'])
  })

  test('a refusal toast names what failed, then the reason when there is one', ({ assert }) => {
    assert.equal(
      refusalToast('Failed to save auto-update schedule.', 'Time window values must be HH:MM.'),
      'Failed to save auto-update schedule. Time window values must be HH:MM.'
    )
    assert.equal(
      refusalToast('Failed to save auto-update schedule.', ''),
      'Failed to save auto-update schedule.'
    )
  })
})

test.group('Automatic updates: the Settings > Update sections', (group) => {
  group.setup(async () => {
    vite = await createServer({
      configFile: false,
      root: fileURLToPath(appRoot),
      cacheDir: join(tmpdir(), 'nomad-components-auto-update-vite'),
      logLevel: 'error',
      appType: 'custom',
      plugins: [stubs],
      resolve: { alias: { '~/': fileURLToPath(new URL('inertia/', appRoot)) } },
      esbuild: { jsx: 'automatic' },
      server: { middlewareMode: true, hmr: false, watch: null, ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    for (const [name, path] of Object.entries(MODULES)) {
      m[name as keyof typeof MODULES] = await vite.ssrLoadModule(path)
    }
    return () => vite.close()
  })
  group.each.teardown(() => clients.splice(0).forEach((client) => client.clear()))

  test('a schedule is saved only when every setting is stored', async ({ assert }) => {
    for (const [name, saved, keys] of [
      ['Core', 'Auto-update schedule saved.', 3],
      ['Content', 'Content update schedule saved.', 4],
    ] as const) {
      const section = mount(name, stored)
      await section.save()
      assert.lengthOf(section.calls, keys, name)
      assert.deepEqual(section.toasts, [{ type: 'success', message: saved }], name)
    }
  })

  test("a refused value stops the save and the toast gives the server's reason", async ({
    assert,
  }) => {
    for (const [name, failure] of [
      ['Core', 'Failed to save auto-update schedule.'],
      ['Content', 'Failed to save content update schedule.'],
    ] as const) {
      const reason = 'Time window values must be in 24-hour HH:MM format (e.g. "20:00").'
      const section = mount(name, (key) =>
        key.endsWith('.windowEnd') ? refused(reason)() : stored()
      )
      await section.save()
      assert.deepEqual(
        section.calls.map((key) => key.split('.')[1]),
        ['windowStart', 'windowEnd']
      )
      assert.deepEqual(section.toasts, [{ type: 'error', message: `${failure} ${reason}` }], name)
    }
  })

  test('a failed request stops the save without a second toast', async ({ assert }) => {
    for (const name of ['Core', 'Content'] as const) {
      const section = mount(name, async () => undefined)
      await section.save()
      // api.ts has shown the error; "schedule saved" must not follow it.
      assert.lengthOf(section.calls, 1, name)
      assert.deepEqual(section.toasts, [], name)
    }
  })

  test('a toggle confirms only a change the server stored', async ({ assert }) => {
    for (const [name, enabledToast] of [
      ['Core', 'Automatic updates enabled.'],
      ['Content', 'Automatic content updates enabled.'],
      ['App', 'App automatic updates enabled.'],
    ] as const) {
      const ok = mount(name, stored)
      await ok.toggle(true)
      assert.deepEqual(ok.toasts, [{ type: 'success', message: enabledToast }], name)

      const failed = mount(name, async () => undefined)
      await failed.toggle(true)
      assert.lengthOf(failed.calls, 1, name)
      assert.deepEqual(failed.toasts, [], name)

      const refusedToggle = mount(name, refused('Not allowed.'))
      await refusedToggle.toggle(false)
      assert.lengthOf(refusedToggle.toasts, 1, name)
      assert.equal(refusedToggle.toasts[0].type, 'error', name)
      assert.match(refusedToggle.toasts[0].message, /^Failed to update .+ Not allowed\.$/, name)
    }
  })

  test('a disabled schedule draws every field in the disabled tokens, not opacity', ({
    assert,
  }) => {
    // Core: two times and the cool-off select. Content adds the size limit.
    const fieldCounts = { Core: 3, Content: 4 }
    for (const name of ['Core', 'Content'] as const) {
      const { queryKey, status } = SECTIONS[name]
      const client = new QueryClient()
      clients.push(client)
      client.setQueryData(queryKey, { ...status, enabled: false })
      shared.__autoUpdateSpec = { answer: stored, calls: [], switches: [], buttons: [] }
      const html = ReactDOMServer.renderToStaticMarkup(
        h(
          m.NotificationContext.NotificationContext.Provider,
          {
            value: {
              notifications: [],
              addNotification() {},
              removeNotification() {},
              removeAllNotifications() {},
            },
          },
          h(QueryClientProvider, { client }, h(m[name].default))
        )
      )
      const fields = html.match(/<(?:input|select)\b[^>]*>/g) ?? []
      assert.lengthOf(fields, fieldCounts[name], name)
      for (const field of fields) {
        assert.match(field, /\sdisabled=""/, `${name}: ${field}`)
        assert.include(field, 'disabled:bg-disabled-bg', `${name}: ${field}`)
        assert.include(field, 'disabled:text-disabled-ink', `${name}: ${field}`)
        assert.notMatch(field, /disabled:opacity-/, `${name}: ${field}`)
      }
    }
  })
})
