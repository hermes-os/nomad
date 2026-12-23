import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  SETUP_REQUEST_FAILED,
  sendSetupRequests,
  type SetupRequest,
} from '../../inertia/pages/easy-setup/setup_results.js'

const answering = (key: string, value: unknown): SetupRequest => ({
  key,
  item: key,
  run: async () => value,
})

const rejecting = (key: string, reason: unknown): SetupRequest => ({
  key,
  item: key,
  run: () => Promise.reject(reason),
})

test('queued jobs and successful installs are not failures and are remembered as accepted', async () => {
  const accepted = new Set<string>()
  const failures = await sendSetupRequests(
    [
      answering('install:kiwix', { success: true, message: 'Installing' }),
      answering('map:california', { message: 'Queued', slug: 'california', resources: null }),
      answering('pack:field-guide', { message: 'Queued' }),
    ],
    accepted
  )

  assert.deepEqual(failures, [])
  assert.deepEqual([...accepted], ['install:kiwix', 'map:california', 'pack:field-guide'])
})

test('a refused install reports the server message', async () => {
  const failures = await sendSetupRequests(
    [
      {
        key: 'install:kiwix',
        item: 'Install Kiwix',
        run: async () => ({ success: false, message: 'Port 8080 is already in use' }),
      },
    ],
    new Set()
  )

  assert.deepEqual(failures, [
    { key: 'install:kiwix', item: 'Install Kiwix', message: 'Port 8080 is already in use' },
  ])
})

test('a swallowed error, a rejection, a throw and a bare success:false all fail with a usable message', async () => {
  const accepted = new Set<string>()
  const failures = await sendSetupRequests(
    [
      answering('model:llama3', undefined),
      rejecting('tier:medical:essential', new Error('Network Error')),
      rejecting('wikipedia:all', 'boom'),
      answering('install:ollama', { success: false }),
      {
        key: 'pack:broken',
        item: 'pack:broken',
        run: () => {
          throw new Error('thrown before any promise')
        },
      },
    ],
    accepted
  )

  assert.deepEqual(
    failures.map(({ key, message }) => ({ key, message })),
    [
      { key: 'model:llama3', message: SETUP_REQUEST_FAILED },
      { key: 'tier:medical:essential', message: 'Network Error' },
      { key: 'wikipedia:all', message: SETUP_REQUEST_FAILED },
      { key: 'install:ollama', message: SETUP_REQUEST_FAILED },
      { key: 'pack:broken', message: 'thrown before any promise' },
    ]
  )
  assert.equal(accepted.size, 0)
})

test('one failure does not hide the others and order is preserved', async () => {
  const failures = await sendSetupRequests(
    [
      answering('first', undefined),
      answering('ok', { message: 'Queued' }),
      answering('last', { success: false, message: 'nope' }),
    ],
    new Set()
  )

  assert.deepEqual(
    failures.map((failure) => failure.key),
    ['first', 'last']
  )
})

test('a second press re-sends only the requests that failed the first time', async () => {
  const sent: string[] = []
  let modelAccepted = false
  const requests: SetupRequest[] = [
    {
      key: 'install:kiwix',
      item: 'Install Kiwix',
      run: async () => {
        sent.push('install:kiwix')
        return { success: true, message: 'Installing' }
      },
    },
    {
      key: 'model:llama3',
      item: 'AI model: llama3',
      run: async () => {
        sent.push('model:llama3')
        return modelAccepted ? { success: true, message: 'Queued' } : undefined
      },
    },
  ]
  const accepted = new Set<string>()

  const first = await sendSetupRequests(requests, accepted)
  assert.deepEqual(
    first.map((failure) => failure.key),
    ['model:llama3']
  )

  modelAccepted = true
  sent.length = 0
  const second = await sendSetupRequests(requests, accepted)

  assert.deepEqual(sent, ['model:llama3'])
  assert.deepEqual(second, [])
  assert.deepEqual([...accepted].sort(), ['install:kiwix', 'model:llama3'])
})
