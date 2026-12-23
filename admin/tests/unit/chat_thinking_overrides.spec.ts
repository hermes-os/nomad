import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  modelNamesKey,
  readThinkingOverrides,
  thinkingStorageKey,
} from '../../inertia/components/chat/thinking_overrides.js'

const storageOf = (entries: Record<string, string>) => () => ({
  getItem: (key: string) => (key in entries ? entries[key] : null),
})

test('only models with a stored toggle get an override', () => {
  const storage = storageOf({
    [thinkingStorageKey('llama3')]: 'true',
    [thinkingStorageKey('qwen')]: 'false',
  })

  assert.deepEqual(
    readThinkingOverrides([{ name: 'llama3' }, { name: 'qwen' }, { name: 'phi' }], storage),
    { llama3: true, qwen: false }
  )
})

test('no models, no storage, or a storage that throws all yield no overrides', () => {
  assert.deepEqual(readThinkingOverrides([], storageOf({ x: 'true' })), {})
  assert.deepEqual(
    readThinkingOverrides([{ name: 'llama3' }], () => undefined),
    {}
  )
  assert.deepEqual(
    readThinkingOverrides([{ name: 'llama3' }], () => ({
      getItem: () => {
        throw new Error('SecurityError')
      },
    })),
    {}
  )
})

test('a storage getter that throws yields no overrides', () => {
  // Chrome with site data blocked throws from the `localStorage` getter itself.
  const blocked = () => {
    throw new DOMException("Failed to read the 'localStorage' property", 'SecurityError')
  }

  assert.deepEqual(readThinkingOverrides([{ name: 'llama3' }], blocked), {})
})

test('the model-names key is stable across equal lists and empty for no models', () => {
  assert.equal(
    modelNamesKey([{ name: 'a' }, { name: 'b' }]),
    modelNamesKey([{ name: 'a' }, { name: 'b' }])
  )
  assert.notEqual(modelNamesKey([{ name: 'a' }]), modelNamesKey([{ name: 'a' }, { name: 'b' }]))
  assert.equal(modelNamesKey([]), '')
})
